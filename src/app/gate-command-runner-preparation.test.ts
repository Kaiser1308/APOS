import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import type { CommandCheck } from '../domain/contracts.js';
import { GateCommandRunner } from './gate-command-runner.js';

it('never treats identical preparation failures as an existing check failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-preparation-check-'));
  try {
    const check: CommandCheck = {
      id: 'CHK-1',
      kind: 'command',
      command: 'test',
      expect: 'no-new-failures',
      failurePattern: '(dependency)',
      runs: 1,
      timeoutMs: 1000,
      env: {},
    };
    let executions = 0;
    const runner = new GateCommandRunner(
      {
        shell: 'test',
        run: () => {
          executions++;
          return { exitCode: 0, timedOut: false, output: '' };
        },
      },
      {
        checkout: () => ({
          path: dir,
          dispose() {},
          preparationFailure: { exitCode: 1, timedOut: false, output: 'dependency failed' },
        }),
      },
    );
    const base = runner.runMany(check, dir, 'base', 'base', dir);
    const result = runner.evaluate(check, dir, 'delivery', base, dir);
    expect(result.status).toBe('unverifiable');
    expect(result.reason).toContain('dependency failed');
    expect(executions).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
