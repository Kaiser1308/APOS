import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BUILD_INFO = 'build-info.json';

/** The commit `root` is checked out at, only when `root` itself is a Git checkout (an unpacked tarball inside another repo is not). */
function commitOf(root) {
  if (!existsSync(join(root, '.git'))) return null;
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * What `tsc` leaves out of a build. The bin's executable bit: `npm link` sets it only when it creates the link, so a
 * rebuild behind an existing link would leave `apos` unrunnable (Permission denied); Windows has no such bit. And the
 * build identity (`build-info.json`: the commit built and when), which `apos --version` prints and which lets a build
 * notice that its checkout has moved on.
 */
export function finishBuild(dist, root = resolve(dist, '..')) {
  const bin = join(dist, 'cli.js');
  if (!existsSync(bin)) throw new Error(`${bin} is missing: run tsc first`);
  if (process.platform !== 'win32') chmodSync(bin, 0o755);
  const info = { commit: commitOf(root), builtAt: new Date().toISOString() };
  writeFileSync(join(dist, BUILD_INFO), `${JSON.stringify(info, null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  finishBuild(resolve(import.meta.dirname, '..', 'dist'));
