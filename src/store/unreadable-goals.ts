import { UserError } from '../domain/errors.js';
import type { GoalEvent } from '../domain/transitions.js';
import { someGoalsUnreadable, unknownEventTypes, unreadableReason } from '../domain/unknown-events.js';

/**
 * Goals whose log holds events a newer APOS wrote, as of the journal's last rebuild. Such a Goal is neither shown nor
 * changed (its replayed state could be stale), the shared SQLite index is left as it is for other builds, and the ids
 * in its log stay reserved so no other Goal can take them.
 */
export class UnreadableGoals {
  private readonly reasons = new Map<string, string>();
  private readonly ids = new Map<string, string>();

  /** Starts a rebuild: ids are collected again from the logs. */
  reset(): void {
    this.ids.clear();
  }

  /** Records whether the Goal's log is readable by this build; true when it is not (its shared index rows stay as they are). */
  scan(goalId: string, events: readonly GoalEvent[]): boolean {
    const unknown = unknownEventTypes(events);
    if (!unknown.length) {
      this.reasons.delete(goalId);
      return false;
    }
    this.reasons.set(goalId, unreadableReason(goalId, unknown));
    for (const item of events) this.ids.set(item.id, goalId);
    return true;
  }

  has(goalId: string): boolean {
    return this.reasons.has(goalId);
  }

  /** Throws when the Goal cannot be read or changed, or when the event id belongs to such a Goal. */
  refuse(goalId: string, eventId?: string): void {
    const reason = this.reasons.get(goalId);
    if (reason) throw new UserError(reason);
    const owner = eventId && this.ids.get(eventId);
    if (owner) throw new UserError(`Event ${eventId} is already recorded for ${owner}`);
  }

  /** Throws while any Goal is unreadable: for commands that need every Goal. */
  refuseAny(): void {
    if (this.reasons.size) throw new UserError(someGoalsUnreadable([...this.reasons.keys()]));
  }

  list(): { goalId: string; reason: string }[] {
    return [...this.reasons].map(([goalId, reason]) => ({ goalId, reason }));
  }
}
