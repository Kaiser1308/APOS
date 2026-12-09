import { createHash, type Hash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Every entry under `dir`, in a fixed order: relative path, type, mode, and content or normalized link target. */
function walk(root: string, dir: string, hash: Hash): void {
  for (const name of readdirSync(dir).sort()) {
    const entry = join(dir, name);
    const path = relative(root, entry).split(sep).join('/');
    const info = lstatSync(entry);
    if (info.isSymbolicLink()) {
      // A link copied into a workspace points into that workspace (absolute on Windows junctions), so record it
      // relative to the tree; a target outside the tree keeps its literal value.
      const target = readlinkSync(entry);
      const absolute = resolve(dirname(entry), target);
      const within = relative(root, absolute);
      const inside = !isAbsolute(within) && within !== '..' && !within.startsWith(`..${sep}`);
      hash.update(JSON.stringify([path, 'link', inside ? `tree:${within.split(sep).join('/')}` : `raw:${target}`]));
    } else if (info.isDirectory()) {
      hash.update(JSON.stringify([path, 'dir', info.mode]));
      walk(root, entry, hash);
    } else if (info.isFile()) {
      const content = createHash('sha256').update(readFileSync(entry)).digest('hex');
      hash.update(JSON.stringify([path, 'file', info.mode, content]));
    } else throw new Error(`Unsupported dependency entry: ${entry}`);
    hash.update('\n');
  }
}

/**
 * Content identity of a dependency tree: every file's bytes and mode, every directory, every link target. No size or
 * mtime shortcut and no excluded directory: a cache such as `.vite` is an input like any other file.
 */
export function treeFingerprint(root: string): string {
  const hash = createHash('sha256');
  walk(root, root, hash);
  return hash.digest('hex');
}

/** The version `npm` reports through the same PATH and environment a tool command receives, or undefined. */
export function npmVersion(cwd: string): string | undefined {
  const result = spawnSync('npm', ['--version'], {
    cwd,
    env: process.env,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 60_000,
    windowsHide: true,
  });
  const version = result.stdout?.trim();
  return result.status === 0 && version ? version : undefined;
}

/**
 * Identity of a node_modules tree copied from the main checkout, taken before any tool runs in it: the tree itself,
 * the main checkout's package-lock.json as read when it was copied, the preparation method and the node and npm
 * versions. Undefined when any part cannot be read, so the run stays independent.
 */
export function copiedDependencies(workspace: string, modules: string, lockSha256: string): string | undefined {
  try {
    const npm = npmVersion(workspace);
    if (npm === undefined) return undefined;
    const inputs = ['copy-from-main-checkout', lockSha256, process.version, npm, treeFingerprint(modules)];
    return createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
  } catch {
    return undefined;
  }
}
