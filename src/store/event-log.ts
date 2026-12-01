import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  lstatSync,
  realpathSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  truncateSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { GoalEvent } from '../domain/transitions.js';
import { InvariantError, UserError } from '../domain/errors.js';

const homeName = (path: string) =>
  basename(path)
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_');
const homeHash = (path: string) => createHash('sha256').update(path).digest('hex').slice(0, 12);
const defaultRoot = () => process.env.APOS_HOME ?? join(homedir(), '.apos');

/** Pre-v2 controller homes (named from the path as given and its real path) that still exist for the repo. */
export function legacyControllerHomes(repoPath: string, root: string = defaultRoot()): string[] {
  const input = resolve(repoPath);
  const repo = realpathSync.native(input);
  return [...new Set([input, repo])]
    .map(path => join(root, 'projects', `${homeName(path)}-${homeHash(path.toLowerCase())}`))
    .filter(path => present(path));
}

/** The controller home APOS used from #103 until v3: still read by older builds, so its presence is checked. */
export function previousControllerHome(repoPath: string, root: string = defaultRoot()): string {
  const repo = realpathSync.native(resolve(repoPath));
  return join(root, 'projects', `v2-${homeName(repo)}-${homeHash(repo)}`);
}

const present = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
};

/**
 * For a journal already open on a `v3-` home: why it must stop, if a `v2-` home for the same project has (re)appeared
 * since it opened (an older build recreates it on any command). Checked before each locked read and write; an older
 * build takes its lock inside `v2-`, so the two homes never exclude each other and this is detection, not a fence.
 */
export function homeConflict(home: string, repoPath?: string): string | undefined {
  const name = basename(home);
  if (!name.startsWith('v3-')) return undefined;
  const previous = join(dirname(home), `v2-${name.slice(3)}`);
  // Pre-v2 homes are named from the repo path (case-folded), so they are only checked when the reader knows it.
  const others = [previous, ...(repoPath ? legacyControllerHomes(repoPath, dirname(dirname(home))) : [])].filter(path =>
    present(path),
  );
  if (!others.length) return undefined;
  return `Controller state exists in both ${others.join(' and ')} and ${home}: an older APOS may have recorded state after the move. Stop every APOS process for this project, inspect them, and keep one; APOS does not merge or delete them. See README "Mixed APOS versions".`;
}

/**
 * Per-project controller directory, outside the managed repo so owners working in the repo or its
 * worktrees do not edit or commit controller state. Override the root with APOS_HOME.
 *
 * The `v3-` name fences off builds that read the `v2-` home and ignore events they do not know: once moved by
 * `apos home migrate`, they no longer find the Goals. Any `v2-` home that exists (not yet moved, or recreated by an
 * older build afterwards) stops this build until an operator has looked at it; nothing is merged or deleted here.
 */
export function controllerHome(repoPath: string, root: string = defaultRoot()): string {
  const input = resolve(repoPath);
  const repo = realpathSync.native(input);
  const home = join(root, 'projects', `v3-${homeName(repo)}-${homeHash(repo)}`);
  for (const legacy of legacyControllerHomes(repoPath, root)) {
    throw new UserError(
      `Possible legacy controller state: ${legacy}. Stop all APOS processes, inspect and back up the state, and verify its owner before manually restoring it to ${home}. See README controller state recovery.`,
    );
  }
  const previous = previousControllerHome(repo, root);
  if (present(previous) && present(home))
    throw new UserError(
      `Controller state exists in both ${previous} and ${home}: an older APOS may have recorded state after the move. Stop every APOS process for this project, inspect both, and keep one; APOS does not merge or delete them. See README "Mixed APOS versions".`,
    );
  if (present(previous))
    throw new UserError(
      `This project's controller state is still in an older controller home: ${previous}. Stop every APOS process for this project on every machine (older versions, the UI and inbox --wait included), back up that folder, then run \`apos home migrate --processes-stopped\`. See README "Mixed APOS versions".`,
    );
  return home;
}

type Line<E = GoalEvent> = { event: E; prev: string; hash: string };
const GENESIS = '0'.repeat(64);
const chain = (prev: string, event: unknown) =>
  createHash('sha256').update(prev).update(JSON.stringify(event)).digest('hex');

/** Parses and verifies complete JSONL lines; any corrupt line or break in the chain is reported as tampering. */
export function verifyChain<E = GoalEvent>(goalId: string, complete: string[]): Line<E>[] {
  const lines: Line<E>[] = [];
  let prev = GENESIS;
  for (const [index, text] of complete.entries()) {
    let line: Line<E>;
    try {
      line = JSON.parse(text) as Line<E>;
    } catch {
      throw new Error(`APOS event log ${goalId} is corrupt at line ${index + 1}`);
    }
    if (line.prev !== prev || line.hash !== chain(prev, line.event))
      throw new Error(`APOS event log ${goalId} was modified at line ${index + 1}`);
    lines.push(line);
    prev = line.hash;
  }
  return lines;
}

/**
 * One append-only, fsync'd, hash-chained JSONL file. A torn final line (crash mid-write) is dropped on
 * read; any other break in the chain is reported as tampering.
 */
export class ChainFile<E> {
  constructor(
    private readonly path: string,
    private readonly name: string,
  ) {}

  private lines(repair = true): Line<E>[] {
    if (!existsSync(this.path)) return [];
    const raw = readFileSync(this.path, 'utf8');
    const parts = raw.split('\n');
    const complete = parts.slice(0, -1);
    const torn = raw.endsWith('\n') ? '' : parts.at(-1)!;
    if (torn && repair) truncateSync(this.path, Buffer.byteLength(raw) - Buffer.byteLength(torn));
    return verifyChain<E>(this.name, complete);
  }

  exists(): boolean {
    return existsSync(this.path);
  }

  read(): E[] {
    return this.lines().map(line => line.event);
  }

  /** Like `read`, but never writes: a torn final line is ignored, not truncated. */
  peek(): E[] {
    return this.lines(false).map(line => line.event);
  }

  append(event: E): void {
    this.appendMany([event]);
  }

  /** The caller serializes writers; a partial final line remains detectable after a crash. */
  appendMany(events: E[]): void {
    if (!events.length) return;
    let prev = this.lines().at(-1)?.hash ?? GENESIS;
    const lines: string[] = [];
    for (const event of events) {
      const hash = chain(prev, event);
      lines.push(JSON.stringify({ event, prev, hash } satisfies Line<E>));
      prev = hash;
    }
    const data = Buffer.from(`${lines.join('\n')}\n`);
    const fd = openSync(this.path, 'a');
    try {
      for (let offset = 0; offset < data.length;) {
        const written = writeSync(fd, data, offset, data.length - offset);
        if (!written) throw new InvariantError('Unable to append event log');
        offset += written;
      }
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }

  /**
   * Replaces the whole file with `events`, chained from the start: written to a temporary file next to it, fsynced,
   * then renamed into place (and the directory fsynced where the platform allows). Readers see the old file or the
   * complete new one; a crash before the rename leaves only the temporary file, which no reader picks up.
   */
  writeWhole(events: E[]): void {
    let prev = GENESIS;
    const lines: string[] = [];
    for (const event of events) {
      const hash = chain(prev, event);
      lines.push(JSON.stringify({ event, prev, hash } satisfies Line<E>));
      prev = hash;
    }
    const data = Buffer.from(lines.length ? `${lines.join('\n')}\n` : '');
    const temp = `${this.path}.tmp-${randomUUID()}`;
    const fd = openSync(temp, 'wx');
    try {
      try {
        for (let offset = 0; offset < data.length;) {
          const written = writeSync(fd, data, offset, data.length - offset);
          if (!written) throw new InvariantError('Unable to write event log');
          offset += written;
        }
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(temp, this.path);
    } catch (error) {
      if (existsSync(temp)) unlinkSync(temp);
      throw error;
    }
    // Windows does not let Node open a directory for fsync; the rename itself is still atomic there.
    if (process.platform !== 'win32') {
      const dir = openSync(dirname(this.path), 'r');
      try {
        fsyncSync(dir);
      } finally {
        closeSync(dir);
      }
    }
  }
}

/** One chained log per Goal under `events/`. */
export class EventLog {
  constructor(readonly dir: string) {
    mkdirSync(join(dir, 'events'), { recursive: true });
  }

  private file(goalId: string): ChainFile<GoalEvent> {
    if (!/^GOAL-[A-Z0-9-]+$/.test(goalId)) throw new Error('Invalid Goal identity');
    return new ChainFile(join(this.dir, 'events', `${goalId}.jsonl`), goalId);
  }

  goals(): string[] {
    return readdirSync(join(this.dir, 'events'))
      .filter(name => /^GOAL-[A-Z0-9-]+\.jsonl$/.test(name))
      .map(name => name.slice(0, -'.jsonl'.length))
      .sort();
  }

  read(goalId: string): GoalEvent[] {
    return this.file(goalId).read();
  }

  /** Whether the Goal has a log file at all, even an empty one: an existing file of unknown origin is never replaced. */
  exists(goalId: string): boolean {
    return this.file(goalId).exists();
  }

  append(event: GoalEvent): void {
    this.file(event.goalId).append(event);
  }

  /** Replaces one Goal's log as a whole (see `ChainFile.writeWhole`). */
  writeWhole(goalId: string, events: GoalEvent[]): void {
    this.file(goalId).writeWhole(events);
  }
}
