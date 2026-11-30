import { afterEach, expect, it } from 'vitest';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { ProjectJournal } from './journal.js';
import { EventLog } from './event-log.js';
import { newEvent } from '../app/events.js';
import type { GoalEventType } from '../domain/transitions.js';

afterEach(cleanProjects);

/** An event a newer APOS would write: this build has no reducer case for it. */
const future = (goalId: string) => ({
  ...newEvent(goalId, 'human-notified', { note: 'from a newer build' }),
  type: 'review-held-future' as GoalEventType,
});

it('refuses to write to a Goal whose log holds an event type this build does not know, and still reads it', async () => {
  const p = await lockedProject();
  const before = p.state();
  const count = p.journal.events(p.goalId).length;
  // Another process (a newer build) appends while this journal is open: the write path rebuilds under the lock.
  new EventLog(p.home).append(future(p.goalId));
  expect(() => p.journal.append(newEvent(p.goalId, 'human-notified', { note: 'old build' }))).toThrow(
    `${p.goalId} has events this APOS build does not know (review-held-future): a newer APOS wrote them. Upgrade APOS before changing this Goal; reading it still works`,
  );
  expect(p.journal.events(p.goalId)).toHaveLength(count + 1);
  expect(p.journal.events(p.goalId).at(-1)?.type).toBe('review-held-future');
  expect(p.state()).toEqual(before);
  p.close();
  const reopened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(reopened.journal.getGoal(p.goalId)).toEqual(before);
    expect(() => reopened.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'x' }))).toThrow(
      /does not know \(review-held-future\)/,
    );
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
