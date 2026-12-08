import { expect, it } from 'vitest';
import { Command } from 'commander';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initProject } from '../app/init-project.js';
import { newEvent } from '../app/events.js';
import { spec, sourceText } from '../domain/fixtures.test-support.js';
import { parseProjectSetup } from '../domain/project-setup.js';
import { yamlCodec } from '../domain/setup-codec.js';
import { ProjectJournal } from '../store/journal.js';
import { createContext } from './context.js';
import { approvalRisk, approvalSetupVersion, latestLegacySetupVersion } from './goal-approval.js';

it('asks for an explicit setup version once the newest approved setup is a risk setup', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-risk-selection-'));
  const home = mkdtempSync(join(tmpdir(), 'apos-risk-home-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    await initProject(dir);
    const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
    const { journal, close } = ProjectJournal.open(dir, home, newEvent);
    try {
      const program = new Command().option('--repo <path>', 'repo', dir);
      program.parse([], { from: 'user' });
      const ctx = createContext(program, { home });
      expect(latestLegacySetupVersion(ctx, journal)).toBeUndefined();
      const approve = (version: number, value: unknown) => {
        const text = yamlCodec.stringify(value);
        writeFileSync(join(dir, '.apos/project.yaml'), text);
        git('add', '-A');
        git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', `setup ${version}`);
        const commit = git('rev-parse', 'HEAD');
        const parsed = parseProjectSetup(text, yamlCodec);
        if (parsed.version === 1) throw new Error('setup required');
        journal.appendProjectEvent({
          id: `p${version}`,
          type: 'setup-probed',
          at: '2026-01-01',
          data: { sha256: parsed.sha256, commit, ok: true, results: [] },
        });
        journal.appendProjectEvent({
          id: `a${version}`,
          type: 'setup-approved',
          at: '2026-01-01',
          data: { version, sha256: parsed.sha256, commit, confirmation: { by: 'human' } },
        });
      };
      approve(1, { schemaVersion: 2, parts: { app: { root: '.', layers: {} } } });
      journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
      // A project with only legacy setups keeps the old default.
      expect(approvalSetupVersion(ctx, journal, spec.id, 'latest', [])).toBe(1);
      approve(2, {
        schemaVersion: 3,
        parts: {
          app: {
            root: '.',
            layers: { L1: [{ id: 'test', command: 'test', format: 'junit', report: 'result.xml' }] },
            tests: { paths: ['test/**'] },
          },
        },
        riskPolicy: { lightPaths: [], minimums: {}, tags: {}, rules: [], signals: {} },
      });
      expect(latestLegacySetupVersion(ctx, journal)).toBe(1);
      // Once the newest approved setup is a risk setup, the default would silently pin an older policy or none.
      expect(() => approvalSetupVersion(ctx, journal, spec.id, 'latest', [])).toThrow(
        /newest approved setup v2 is a risk setup: choose --setup-version 2 to use the risk policy, or --setup-version 1/,
      );
      expect(approvalSetupVersion(ctx, journal, spec.id, '1', [])).toBe(1);
      const bug = { ...spec, id: 'GOAL-BUG', kind: 'bugfix' as const };
      journal.appendWithSource(newEvent(bug.id, 'goal-drafted', bug), sourceText);
      expect(() => approvalSetupVersion(ctx, journal, bug.id, 'latest', [])).toThrow(/choose --setup-version 2/);
      const upkeep = { ...spec, id: 'GOAL-UPKEEP', kind: 'maintenance' as const, acceptance: [], checks: [] };
      journal.appendWithSource(newEvent(upkeep.id, 'goal-drafted', upkeep), sourceText);
      // A maintenance Goal cannot carry a risk policy and has no --setup-version: it keeps the legacy default.
      expect(approvalSetupVersion(ctx, journal, upkeep.id, 'latest', [])).toBe(1);
      expect(approvalSetupVersion(ctx, journal, spec.id, '2', [])).toBe(2);
      expect(approvalRisk(ctx, journal, spec.id, 2)).toEqual({
        level: 'normal',
        reason: 'No risk proposal; normal is the default',
      });
    } finally {
      close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});
