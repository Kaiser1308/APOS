import { describe, expect, it } from 'vitest';
import { ShellExecutor } from './shell-executor.js';

describe('ShellExecutor', () => {
  it('retains stdout and stderr emitted before a timed out process', () => {
    const result = new ShellExecutor().run(
      `"${process.execPath}" -e "console.log('partial stdout'); console.error('partial stderr'); setInterval(() => {}, 1000)"`,
      process.cwd(),
      {},
      1000,
    );
    expect(result.timedOut).toBe(true);
    expect(result.exitCode).toBeNull();
    expect(result.output).toContain('partial stdout');
    expect(result.output).toContain('partial stderr');
  }, 15_000);
});
