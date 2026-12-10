import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import type { DependencyPreparation } from '../domain/project-setup.js';
import type { CommandExecutor, ExecResult } from './shell-executor.js';

/** Check installed links without following them: no check may access a dependency outside its checkout. */
function validateLinks(root: string, dir = root): void {
  for (const name of readdirSync(dir)) {
    if (name === '.git') continue;
    const entry = join(dir, name);
    const info = lstatSync(entry);
    if (info.isSymbolicLink()) {
      const target = realpathSync(entry);
      const rel = relative(root, target);
      if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`))
        throw new Error(`dependency link points outside the workspace: ${entry}`);
    } else if (info.isDirectory()) validateLinks(root, entry);
  }
}

export function preparePnpm(
  path: string,
  preparation: DependencyPreparation,
  executor: CommandExecutor,
  timeoutMs: number,
) {
  const fail = (reason: string, timedOut = false) => {
    const output = `[apos] dependency preparation failed: ${reason}; pnpm preparation requires artifacts that do not need install scripts; use explicit check-managed installation otherwise`;
    const failure: ExecResult = { exitCode: timedOut ? null : 1, timedOut, output };
    return { note: output, external: true, failure };
  };
  try {
    validateLinks(realpathSync(path));
  } catch (error) {
    return fail(`cannot isolate workspace links: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!existsSync(join(path, 'pnpm-lock.yaml'))) return fail('missing frozen pnpm-lock.yaml');
  const env = {
    COREPACK_ENABLE_NETWORK: '0',
    COREPACK_ENABLE_AUTO_PIN: '0',
    npm_config_manage_package_manager_versions: 'false',
  };
  const version = executor.run('pnpm --version', path, env, timeoutMs);
  if (version.exitCode !== 0 || version.timedOut)
    return fail(
      `pnpm version lookup failed${version.timedOut ? ' (timed out)' : ''}: ${version.output.trim()}`,
      version.timedOut,
    );
  if (version.output.trim() !== preparation.version)
    return fail(`pnpm version mismatch: expected ${preparation.version}, found ${version.output.trim()}`);
  const result = executor.run('pnpm install --frozen-lockfile --ignore-scripts', path, env, timeoutMs);
  if (result.exitCode !== 0 || result.timedOut)
    return fail(
      `pnpm install --frozen-lockfile --ignore-scripts ${result.timedOut ? 'timed out' : `exited ${result.exitCode}`}: ${result.output.trim()}`,
      result.timedOut,
    );
  try {
    validateLinks(realpathSync(path));
  } catch (error) {
    return fail(`cannot isolate workspace links: ${error instanceof Error ? error.message : String(error)}`);
  }
  return {
    note: `# dependencies: pnpm ${preparation.version} install --frozen-lockfile --ignore-scripts\n${result.output}`,
    external: true,
  };
}
