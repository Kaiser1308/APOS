import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { spec } from '../domain/fixtures.test-support.js';
import type { GoalState } from '../domain/transitions.js';
import type { ProjectSetup } from '../domain/project-setup.js';
import { LayerGate } from './layer-gate.js';
import { ToolRunner } from './layer-runner.js';
import { GitCommitInspector } from './integration.js';

describe('metric filenames at the shell boundary', () => {
  it('rejects unsafe names without running shell syntax', () => {
    const dir = mkdtempSync(join(tmpdir(), 'apos-filenames-'));
    const originalMarker = process.env.APOS_FILENAME_TEST_MARKER;
    try {
      const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
      git('init');
      git('config', 'user.email', 'fixture@example.test');
      git('config', 'user.name', 'Fixture');
      writeFileSync(
        join(dir, 'tool.cjs'),
        'require("fs").writeFileSync(process.argv[2], JSON.stringify({score: process.argv[3] === "đổi tên.ts" ? 100 : 0}));',
      );
      git('add', 'tool.cjs');
      git('commit', '-m', 'fixture');
      const base = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
      const marker = join(dir, 'marker');
      process.env.APOS_FILENAME_TEST_MARKER = marker;
      const name = `file${String.fromCharCode(36, 40)}touch ${String.fromCharCode(36)}APOS_FILENAME_TEST_MARKER)`;
      writeFileSync(join(dir, name), 'fixture');
      writeFileSync(join(dir, 'đổi tên.ts'), 'fixture');
      git('add', '.');
      git('commit', '-m', 'filenames');
      const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
      const changed = new GitCommitInspector().files(dir, commit, base);
      expect(changed).toContain(name);
      expect(changed).toContain('đổi tên.ts');
      const setup: ProjectSetup = {
        schemaVersion: 2,
        parts: {
          app: {
            root: '.',
            needsHuman: [],
            forbid: [],
            layers: {
              L5: [
                {
                  id: 'bench',
                  format: 'metric',
                  command: 'node tool.cjs {report} "{changed}"',
                  metric: 'score',
                  threshold: { op: '>=', value: 80 },
                  runs: 1,
                },
              ],
            },
          },
        },
        floor: { close: ['L5'] },
      };
      const state = { spec: { ...spec, acceptance: [] } } as GoalState;
      const gate = new LayerGate({
        runner: new ToolRunner(dir, { artifactRoot: join(dir, 'artifacts with spaces') }),
        loadSetup: () => setup,
      });
      const result = gate.run(state, { stage: 'close', scope: 'G', head: commit, base, changed: [name] });
      expect(existsSync(marker)).toBe(false);
      expect(result.checks[0]?.status).toBe('unverifiable');
      for (const unsafe of ['comma,name.ts', 'quote"name.ts', 'line\nbreak.ts']) {
        const refused = gate.run(state, { stage: 'close', scope: 'G', head: commit, base: commit, changed: [unsafe] });
        expect(refused.checks[0]?.status).toBe('unverifiable');
      }
      const accepted = gate.run(state, {
        stage: 'close',
        scope: 'G',
        head: commit,
        base: commit,
        changed: ['đổi tên.ts'],
      });
      expect(accepted.checks[0]).toMatchObject({ status: 'pass', metric: { name: 'score', value: 100 } });
      const unsupportedPathGate = new LayerGate({
        runner: new ToolRunner(dir, { artifactRoot: join(dir, "artifact's") }),
        loadSetup: () => setup,
      });
      const unsupportedPath = unsupportedPathGate.run(state, {
        stage: 'close',
        scope: 'G',
        head: commit,
        base,
        changed: ['đổi tên.ts'],
      });
      expect(unsupportedPath.checks[0]?.status).toBe('unverifiable');
    } finally {
      if (originalMarker === undefined) delete process.env.APOS_FILENAME_TEST_MARKER;
      else process.env.APOS_FILENAME_TEST_MARKER = originalMarker;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
