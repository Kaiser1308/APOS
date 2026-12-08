import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { withLock } from './project-history.js';

/** Names, sizes and times of the Goal logs: the logs only grow, so any append by anyone changes it. */
function fingerprint(home: string): string {
  const dir = join(home, 'events');
  if (!existsSync(dir)) return '';
  return readdirSync(dir)
    .sort()
    .map(name => {
      const stat = statSync(join(dir, name));
      return `${name}:${stat.size}:${stat.mtimeMs}`;
    })
    .join('|');
}

/**
 * The journal's own use of the project lock. A section already inside the lock runs directly (the file lock is not
 * re-entrant, so taking it again would wait on itself). Only a completed index rebuild records the logs it read, so a
 * read can tell cheaply whether anything was appended since (by another journal, another process or this one).
 */
export class JournalLock {
  private depth = 0;
  private seen: string | undefined;

  constructor(private readonly home: string) {}

  run<T>(action: () => T): T {
    if (this.depth) return action();
    return withLock(this.home, () => {
      this.depth++;
      try {
        return action();
      } finally {
        this.depth--;
      }
    });
  }

  /**
   * Runs a rebuild of the Goal index and, only once it has completed, remembers the logs as they were when it started
   * reading them: an append during the rebuild, or a failed rebuild, makes the next read rebuild again.
   */
  synced(rebuild: () => void): void {
    const before = fingerprint(this.home);
    rebuild();
    this.seen = before;
  }

  /**
   * A consistent read: under the lock, rebuild first when the logs changed since the last completed rebuild, then
   * extract. No APOS writer (they all take this lock) can change the logs or the shared index in between. Inside a
   * locked section the caller already holds the lock and its view, so nothing is rebuilt there.
   */
  read<T>(rebuild: () => void, extract: () => T): T {
    const outermost = this.depth === 0;
    return this.run(() => {
      if (outermost && fingerprint(this.home) !== this.seen) rebuild();
      return extract();
    });
  }
}
