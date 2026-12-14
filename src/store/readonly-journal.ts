import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { applyEvent, type GoalEvent, type GoalState } from '../domain/transitions.js';
import { homeConflict, verifyChain } from './event-log.js';
import { relocatedRef } from './artifact-ref.js';
import { gateLogRuns } from '../domain/gate-logs.js';
import { unknownEventTypes, unreadableReason } from '../domain/unknown-events.js';
import { readProjectEvents } from './project-log.js';
import type { ProjectEvent } from '../domain/setup-history.js';
import type { GoalRepository } from '../ports/goal-repository.js';

const GOAL_FILE = /^GOAL-[A-Z0-9-]+\.jsonl$/;

export type GateLogResult =
  | { state: 'ok'; path: string; bytes: Buffer }
  | { state: 'missing' | 'mismatch' | 'outside'; path: string }
  | { state: 'unknown' }
  | { state: 'conflict' | 'unreadable'; reason: string };

/**
 * Reads the controller's event logs without touching them: no directory is created, no torn final line
 * is truncated, no lock is taken and no SQLite index is rebuilt. The controller may be appending while
 * this reads, so a final line without its newline is a write in progress and is ignored.
 *
 * Each Goal is loaded on its own. A Goal whose hash chain is broken (or whose events no longer apply)
 * is reported in `failures` and left out of `listGoals`; the other Goals are unaffected.
 */
export class ReadOnlyJournal implements GoalRepository {
  private readonly loaded = new Map<string, { events: GoalEvent[]; state?: GoalState }>();
  readonly failures = new Map<string, string>();
  /** Set when controller state also exists in an older home: every view built from this reader is incomplete. */
  readonly conflict: string | undefined;

  /** `repoPath`, when known, also lets the reader notice a pre-v2 home recreated next to this one. */
  constructor(
    readonly home: string,
    repoPath?: string,
  ) {
    const dir = join(home, 'events');
    // A v2 home next to this v3 one (an older build ran after the move): no Goal is shown as current from either,
    // and the project-level `conflict` says so even when this home holds no Goal at all.
    this.conflict = homeConflict(home, repoPath);
    const conflict = this.conflict;
    const names = existsSync(dir)
      ? readdirSync(dir)
          .filter(name => GOAL_FILE.test(name))
          .sort()
      : [];
    for (const name of names) {
      const goalId = name.slice(0, -'.jsonl'.length);
      if (conflict) {
        this.failures.set(goalId, conflict);
        continue;
      }
      try {
        const raw = readFileSync(join(dir, name), 'utf8');
        const complete = raw.split('\n').slice(0, -1);
        const events = verifyChain(goalId, complete).map(line => line.event);
        const unknown = unknownEventTypes(events);
        if (unknown.length) {
          this.failures.set(goalId, unreadableReason(goalId, unknown));
          continue;
        }
        const state = events.reduce<GoalState | undefined>((current, event) => applyEvent(current, event), undefined);
        this.loaded.set(goalId, { events, state });
      } catch (error) {
        this.failures.set(goalId, error instanceof Error ? error.message.split('\n')[0] : String(error));
      }
    }
  }

  /** Every Goal that has a log file, including those that failed to load. */
  goalIds(): string[] {
    return [...new Set([...this.loaded.keys(), ...this.failures.keys()])].sort();
  }
  getGoal(id: string): GoalState | undefined {
    return this.loaded.get(id)?.state;
  }
  listGoals(): GoalState[] {
    return [...this.loaded.values()].flatMap(item => item.state ?? []);
  }
  events(id: string): GoalEvent[] {
    return this.loaded.get(id)?.events ?? [];
  }
  /**
   * A gate log of the Goal, found by the digest a gate event (see `gateLogRuns`) recorded in its hash-chained history (also runs a
   * retry superseded), never by a path from the caller. The file is read once from where it is now (see
   * `gateLogPath`), must be lexically inside this project's artifact folder for the Goal, and must still match the digest. Symlinks
   * are followed, so this containment check is not a filesystem sandbox.
   */
  gateLog(goalId: string, logSha256: string): GateLogResult {
    if (this.conflict) return { state: 'conflict', reason: this.conflict };
    if (this.failures.has(goalId)) return { state: 'unreadable', reason: this.failures.get(goalId)! };
    // Every place a gate recorded this digest (a commit gated twice yields the same log twice): the first valid copy
    // wins; only when none is valid is the problem reported, a changed copy before a missing one.
    const paths = [
      ...new Set(
        this.events(goalId)
          .flatMap(gateLogRuns)
          .filter(item => item.logSha256 === logSha256)
          .map(item => this.gateLogPath(item.logRef)),
      ),
    ];
    if (!paths.length) return { state: 'unknown' };
    const folder = resolve(join(this.artifactRoot(), goalId));
    const problems: { state: 'missing' | 'mismatch' | 'outside'; path: string }[] = [];
    let unreadable: string | undefined;
    for (const path of paths) {
      const inside = relative(folder, resolve(path));
      if (!inside || inside.startsWith('..') || isAbsolute(inside)) {
        problems.push({ state: 'outside', path });
        continue;
      }
      let bytes: Buffer;
      try {
        bytes = readFileSync(path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') problems.push({ state: 'missing', path });
        else unreadable ??= `Cannot read gate log ${path}: ${error instanceof Error ? error.message : String(error)}`;
        continue;
      }
      if (createHash('sha256').update(bytes).digest('hex') === logSha256) return { state: 'ok', path, bytes };
      problems.push({ state: 'mismatch', path });
    }
    if (unreadable) return { state: 'unreadable', reason: unreadable };
    return (['mismatch', 'missing', 'outside'] as const)
      .map(state => problems.find(item => item.state === state))
      .find(item => item !== undefined)!;
  }

  /** Where a recorded gate log is now (see `relocatedRef`: a log recorded in the v2 home is read from v3). */
  gateLogPath(ref: string): string {
    return relocatedRef(ref, this.home);
  }
  /** The project-level stream, or [] when absent or broken (a broken chain must not take the UI down). */
  projectEvents(): ProjectEvent[] {
    try {
      return readProjectEvents(this.home);
    } catch {
      return [];
    }
  }
  append(): never {
    throw new Error('The UI journal is read-only');
  }
  artifactRoot(): string {
    return process.env.APOS_ARTIFACTS ?? join(this.home, 'artifacts');
  }
  sourcePath(goalId: string, version: number): string {
    return join(this.home, 'sources', goalId, `v${version}.md`);
  }
}
