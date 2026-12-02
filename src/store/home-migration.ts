import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  rmdirSync,
  statSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { UserError } from '../domain/errors.js';
import { legacyControllerHomes, previousControllerHome } from './event-log.js';
import { acquireLock, releaseLock } from './project-history.js';

const currentFor = (previous: string) => join(dirname(previous), `v3-${previous.slice(dirname(previous).length + 4)}`);
const logsIn = (home: string): string[] =>
  exists(join(home, 'events'))
    ? readdirSync(join(home, 'events'))
        .filter(name => /^GOAL-[A-Z0-9-]+\.jsonl$/.test(name))
        .sort()
    : [];
/** Only a missing path is absent: any other error (EACCES, EIO …) means the state cannot be verified, and is thrown. */
const exists = (path: string) => {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw new UserError(`Cannot verify ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
};

export type HomeStatus = {
  /**
   * `fresh`: no controller state at all (a new project, or state lost: only a backup can tell). `legacy`: a pre-v2 home
   * exists, which `controllerHome` refuses and this command does not move.
   */
  state: 'fresh' | 'current' | 'needs-migration' | 'conflict' | 'legacy';
  current: string;
  previous: string;
  /** Goal logs found in the previous home (empty when an older build only recreated the folder). */
  previousLogs: string[];
  legacy: string[];
};

/** Read-only: which controller homes exist for the repo. */
export function homeStatus(repoPath: string, root?: string): HomeStatus {
  const previous = previousControllerHome(repoPath, root);
  const current = currentFor(previous);
  const legacy = legacyControllerHomes(repoPath, root);
  const state = legacy.length
    ? 'legacy'
    : !exists(previous)
      ? exists(current)
        ? 'current'
        : 'fresh'
      : exists(current)
        ? 'conflict'
        : 'needs-migration';
  return { state, current, previous, previousLogs: exists(previous) ? logsIn(previous) : [], legacy };
}

export type MigrationDeps = {
  lockTimeoutMs?: number;
  /** Device of a path; a home on another device than its parent (a mount point) cannot be renamed atomically. */
  device?: (path: string) => number;
  rename?: (from: string, to: string) => void;
  /** Claims the target name by creating it exclusively (POSIX); fails if anything already holds the name. */
  claim?: (path: string) => void;
  /** Test hook: runs between the claim and the check that the claim is still ours. */
  afterClaim?: (path: string) => void;
  /** Makes the rename durable by syncing the parent directory (skipped on Windows, which cannot open a directory). */
  syncDirectory?: (dir: string) => void;
  release?: (lockParent: string, token: string) => void;
};

const syncDirectoryOf = (dir: string) => {
  if (process.platform === 'win32') return;
  const fd = openSync(dir, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
};

/**
 * Moves the v2 controller home to the v3 name in one rename, holding the v2 project lock, so no APOS process can be
 * inside a locked step while it moves. Refuses rather than replace a folder it did not create in this call, follow a
 * link or cross a device; a failure before
 * the rename moves nothing, a failed sync after it is reported as a warning with the move done. Processes that already opened the journal can still read the old state until they exit, and an older
 * build run afterwards recreates a v2 home, which `controllerHome` then refuses.
 */
export function migrateControllerHome(
  repoPath: string,
  root?: string,
  deps: MigrationDeps = {},
): { from: string; to: string; warning?: string } {
  const device = deps.device ?? ((path: string) => statSync(path).dev);
  const rename = deps.rename ?? renameSync;
  const from = previousControllerHome(repoPath, root);
  const to = currentFor(from);
  const legacy = legacyControllerHomes(repoPath, root);
  if (legacy.length)
    throw new UserError(
      `Pre-v2 controller state exists (${legacy.join(', ')}): restore or retire it by hand first (README controller state recovery); this command only moves a v2 home`,
    );
  if (!exists(from)) throw new UserError(`No older controller home to migrate: ${from}`);
  const info = lstatSync(from);
  if (info.isSymbolicLink()) throw new UserError(`${from} is a symbolic link: move its target yourself`);
  if (!info.isDirectory()) throw new UserError(`${from} is not a directory`);
  if (exists(to))
    throw new UserError(`${to} already exists: inspect both homes; APOS does not merge or overwrite them`);
  if (device(from) !== device(dirname(from)))
    throw new UserError(`${from} is on a different device than ${dirname(from)}: a rename would not be atomic`);
  const token = acquireLock(from, deps.lockTimeoutMs);
  const posix = process.platform !== 'win32';
  let claimed: { dev: number; ino: number } | undefined;
  const ours = () => {
    const now = lstatSync(to);
    return claimed !== undefined && now.isDirectory() && now.dev === claimed.dev && now.ino === claimed.ino;
  };
  try {
    if (exists(to))
      throw new UserError(`${to} already exists: inspect both homes; APOS does not merge or overwrite them`);
    // POSIX rename replaces an empty target folder, so the name is first claimed by creating it exclusively: a folder
    // someone else created fails the claim, and anything written into ours fails the rename (ENOTEMPTY). Windows
    // does not replace an existing folder on rename, so the target is left missing there.
    if (posix) {
      (deps.claim ?? ((path: string) => mkdirSync(path)))(to);
      const made = lstatSync(to);
      claimed = { dev: made.dev, ino: made.ino };
      deps.afterClaim?.(to);
      // A process that ignores the lock could have swapped our empty claim for its own folder: never move onto that.
      if (!ours()) {
        claimed = undefined;
        throw new UserError(
          `${to} was replaced by another process after APOS claimed it: inspect it; nothing was moved`,
        );
      }
    }
    rename(from, to);
  } catch (error) {
    if (claimed) {
      try {
        if (ours()) rmdirSync(to); // only our own claim, and only while it is still empty
      } catch {
        // Not empty (someone wrote into it) or already gone: left as it is for the operator.
      }
    }
    releaseLock(from, token);
    throw error;
  }
  // The rename has happened: anything that fails from here is reported with the move done, never undone blindly.
  const problems: string[] = [];
  const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
  try {
    (deps.release ?? releaseLock)(to, token);
  } catch (error) {
    problems.push(
      `releasing the lock ${join(to, '.apos.lock')} failed (${reasonOf(error)}); it is reclaimed once its owner process (this one) has exited, or remove it by hand after checking that the pid in its owner.json is not running`,
    );
  }
  try {
    (deps.syncDirectory ?? syncDirectoryOf)(dirname(to));
  } catch (error) {
    problems.push(
      `syncing ${dirname(to)} failed (${reasonOf(error)}), so the move may not survive a crash or power loss; after a restart run \`apos home check\`: keep the home it reports (backing up first), and if it reports \`fresh\` restore the home from your backup before running any other APOS command`,
    );
  }
  if (!problems.length) return { from, to };
  return { from, to, warning: `Moved ${from} to ${to}, but ${problems.join('; and ')}. Do not move it back.` };
}
