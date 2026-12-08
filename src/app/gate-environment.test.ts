import { afterEach, describe, expect, it, vi } from 'vitest';
import { evaluateCommandCheck, summarizeGate } from '../domain/gate.js';
import type { CommandCheck } from '../domain/contracts.js';
import { ShellExecutor } from './shell-executor.js';

afterEach(() => vi.unstubAllEnvs());

describe('gate check environment', () => {
  it('inherits the launcher environment and lets the check override a value', () => {
    vi.stubEnv('APOS_TEST_INHERITED', 'inherited');
    vi.stubEnv('APOS_TEST_OVERRIDE', 'launcher');
    const result = new ShellExecutor().run(
      `node -e "process.exit(process.env.APOS_TEST_INHERITED === 'inherited' && process.env.APOS_TEST_OVERRIDE === 'check' ? 0 : 1)"`,
      process.cwd(),
      { APOS_TEST_OVERRIDE: 'check' },
      10_000,
    );
    expect(result.exitCode).toBe(0);
    expect(result.timedOut).toBe(false);
  });

  it('keeps a real failing command red even when its output mentions a network error', () => {
    const result = new ShellExecutor().run(
      `node -e "console.error('network error'); process.exit(1)"`,
      process.cwd(),
      {},
      10_000,
    );
    const check: CommandCheck = {
      id: 'CHK-1',
      kind: 'command',
      command: 'node check.js',
      expect: 'pass',
      runs: 1,
      timeoutMs: 10_000,
      env: {},
    };
    const evaluated = evaluateCommandCheck(
      check,
      [],
      [
        {
          commit: 'abc',
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          logRef: '',
          logSha256: '',
          failures: [],
        },
      ],
    );
    expect(evaluated.status).toBe('fail');
    expect(summarizeGate([evaluated])).toBe('red');
  });
});
