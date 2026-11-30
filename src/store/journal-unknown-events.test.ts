import { afterEach, expect, it, vi } from 'vitest';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { ProjectJournal } from './journal.js';
import { EventLog } from './event-log.js';
import { SqliteStore } from './sqlite.js';
import { newEvent } from '../app/events.js';
import type { GoalEventType } from '../domain/transitions.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanProjects();
});

/** An event a newer APOS would write: this build has no reducer case for it. */
const future = (goalId: string) => ({
  ...newEvent(goalId, 'human-notified', { note: 'from a newer build' }),
  type: 'review-held-future' as GoalEventType,
});

it('refuses to write to, or read, a Goal once another process added an event type this build does not know', async () => {
  const p = await lockedProject();
  // Another process (a newer build) appends while this journal is open: the write path rebuilds under the lock.
  new EventLog(p.home).append(future(p.goalId));
  const reason = `${p.goalId} has events this APOS build does not know (review-held-future): a newer APOS wrote them. Upgrade APOS to read or change this Goal`;
  expect(() => p.journal.append(newEvent(p.goalId, 'human-notified', { note: 'old build' }))).toThrow(reason);
  expect(() => p.journal.getGoal(p.goalId)).toThrow(reason);
  expect(new EventLog(p.home).read(p.goalId).at(-1)?.type).toBe('review-held-future');
  p.close();
  const reopened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(() => reopened.journal.getGoal(p.goalId)).toThrow(reason);
    expect(() => reopened.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'x' }))).toThrow(reason);
  } finally {
    reopened.close();
  }
}, 120_000);

it('keeps writing when every event in the log is known, including a retried event already recorded', async () => {
  const p = await lockedProject();
  const event = newEvent(p.goalId, 'human-notified', { note: 'known' });
  p.journal.append(event);
  p.journal.append(event);
  expect(p.journal.events(p.goalId).filter(item => item.id === event.id)).toHaveLength(1);
}, 120_000);

it('does not treat legacy event types from old logs as unknown', async () => {
  const p = await lockedProject();
  new EventLog(p.home).append({ ...newEvent(p.goalId, 'human-notified', {}), type: 'lead-started' as GoalEventType });
  // The existing legacy rule answers, not the unknown-event refusal: legacy names are known history.
  expect(() => p.journal.append(newEvent(p.goalId, 'human-notified', { note: 'after legacy' }))).toThrow(
    /is a legacy Goal recorded by an older APOS/,
  );
  expect(p.state().status).toBe('legacy');
}, 120_000);

/** An inconsistent log of known events (not a newer build's: those are set aside per Goal) still fails the open. */
function inconsistent(p: Awaited<ReturnType<typeof lockedProject>>) {
  p.close();
  // The Goal is executing, so a merge authorization cannot replay.
  new EventLog(p.home).append(newEvent(p.goalId, 'merge-authorized', { goalId: p.goalId }));
}

it('closes the index when the rebuild of an inconsistent log fails', async () => {
  const p = await lockedProject();
  inconsistent(p);
  // A failed open must release the index it opened: Windows cannot delete a home whose SQLite file is still open.
  const close = vi.spyOn(SqliteStore.prototype, 'close');
  expect(() => ProjectJournal.open(p.dir, p.home, newEvent)).toThrow(/Verified Goal without a prior authorization/);
  expect(close).toHaveBeenCalledTimes(1);
}, 120_000);

it('keeps the rebuild error when closing the index after a failed open also throws, and still closes it', async () => {
  const p = await lockedProject();
  inconsistent(p);
  const original = SqliteStore.prototype.close;
  const cleanup = new Error('fixture: close failed');
  // Really close (Windows must be able to delete the home), then fail as a broken cleanup would.
  const close = vi.spyOn(SqliteStore.prototype, 'close').mockImplementationOnce(function (this: SqliteStore) {
    original.call(this);
    throw cleanup;
  });
  let thrown: unknown;
  try {
    ProjectJournal.open(p.dir, p.home, newEvent);
  } catch (error) {
    thrown = error;
  }
  expect(close).toHaveBeenCalledTimes(1);
  expect(thrown).toBeInstanceOf(Error);
  expect((thrown as Error).message).toMatch(/Verified Goal without a prior authorization/);
  expect((thrown as Error & { suppressed?: unknown }).suppressed).toBe(cleanup);
}, 120_000);
