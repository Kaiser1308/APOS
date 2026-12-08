import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

export type ExecResult = { exitCode: number | null; timedOut: boolean; output: string };
export interface CommandExecutor {
  readonly shell: string;
  /**
   * Private identity of the effective subprocess inputs. Omit for opaque executors. Declaring it does not make a run
   * shareable: only a result that ShellExecutor.run itself returned for exactly that invocation is (see spawnAttested).
   */
  executionContext?(env: Record<string, string>): string | undefined;
  run(command: string, cwd: string, env: Record<string, string>, timeoutMs: number): ExecResult;
}

const TIMEOUT_MARK = '[apos] check timed out; process tree killed';
/**
 * Runs the command in a child node process that owns the timeout. Killing only the shell would leave
 * grandchildren alive holding the workspace (seen on Windows), so the launcher kills the whole tree.
 */
const LAUNCHER = `
const { spawn, spawnSync } = require('child_process');
const command = process.argv[1], ms = Number(process.argv[2]), win = process.platform === 'win32';
const child = spawn(command, { shell: true, stdio: 'inherit', detached: !win, windowsHide: true });
let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  if (win) spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' });
  else { try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); } }
}, ms);
child.on('exit', code => {
  clearTimeout(timer);
  if (timedOut) { process.stderr.write(${JSON.stringify(`\n${TIMEOUT_MARK}\n`)}); process.exit(124); }
  process.exit(code === null ? 1 : code);
});
`;

/** Identity of the runtime, shell and every environment variable a subprocess receives. */
function contextOf(effective: NodeJS.ProcessEnv): string {
  const inputs = JSON.stringify([
    process.execPath,
    process.version,
    process.platform,
    process.arch,
    process.platform === 'win32' ? (effective.ComSpec ?? 'cmd.exe') : '/bin/sh',
    Object.keys(effective)
      .sort()
      .map(key => [key, effective[key]]),
  ]);
  return createHash('sha256').update(inputs).digest('hex');
}

const spawnIdentity = (command: string, cwd: string, context: string) =>
  createHash('sha256')
    .update(JSON.stringify([context, command, cwd]))
    .digest('hex');

/**
 * What ShellExecutor.run itself spawned, keyed by the result object it returned. Module-private, so neither a
 * subclass nor another executor can claim a spawn it did not make through ShellExecutor.run.
 */
const spawned = new WeakMap<ExecResult, string>();

/**
 * True only when `result` is the very object ShellExecutor.run returned for spawning exactly `command` in `cwd` with
 * the effective environment whose execution context is `context`. A subclass that changes any input, spawns some
 * other way or returns another object is not attested.
 */
export function spawnAttested(result: ExecResult, command: string, cwd: string, context: string): boolean {
  return spawned.get(result) === spawnIdentity(command, cwd, context);
}

/** Runs through the platform's default shell; the shell is recorded so base and delivery provably match. */
export class ShellExecutor implements CommandExecutor {
  readonly shell = process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : '/bin/sh';
  executionContext(env: Record<string, string>): string {
    return contextOf({ ...process.env, ...env });
  }
  run(command: string, cwd: string, env: Record<string, string>, timeoutMs: number): ExecResult {
    const effective = { ...process.env, ...env };
    const spawnedAs = spawnIdentity(command, cwd, contextOf(effective));
    const result = spawnSync(process.execPath, ['-e', LAUNCHER, command, String(timeoutMs)], {
      cwd,
      env: effective,
      encoding: 'utf8',
      timeout: timeoutMs + 30_000,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
    });
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    const timedOut =
      (result.status === 124 && output.includes(TIMEOUT_MARK)) ||
      (result.error as NodeJS.ErrnoException | undefined)?.code === 'ETIMEDOUT';
    const exec = {
      exitCode: timedOut ? null : result.status,
      timedOut,
      output: `${output}${result.error && !timedOut ? `\n[apos] ${result.error.message}` : ''}`,
    };
    spawned.set(exec, spawnedAs);
    return exec;
  }
}
