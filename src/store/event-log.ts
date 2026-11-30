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

/**
 * Per-project controller directory, outside the managed repo so owners working in the repo or its
 * worktrees do not edit or commit controller state. Override the root with APOS_HOME.
 */
export function controllerHome(
  repoPath: string,
  root: string = process.env.APOS_HOME ?? join(homedir(), '.apos'),
): string {
  const input = resolve(repoPath);
  const repo = realpathSync.native(input);
  const name = (path: string) =>
    basename(path)
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '_');
  const hash = (path: string) => createHash('sha256').update(path).digest('hex').slice(0, 12);
  const home = join(root, 'projects', `v2-${name(repo)}-${hash(repo)}`);
  for (const path of new Set([input, repo])) {
    const legacy = join(root, 'projects', `${name(path)}-${hash(path.toLowerCase())}`);
    try {
      lstatSync(legacy);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw error;
    }
    throw new UserError(
      `Possible legacy controller state: ${legacy}. Stop all APOS processes, inspect and back up the state, and verify its owner before manually restoring it to ${home}. See README controller state recovery.`,
    );
  }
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
