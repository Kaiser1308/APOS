import { afterEach, expect, it, vi } from 'vitest';
import { cleanProjects, lockedProject } from './test-lock.test-support.js';
import { MergeService } from './merge.js';
import { EventLog } from '../store/event-log.js';
import { newEvent } from './events.js';
import type { GoalEventType } from '../domain/transitions.js';
import type { GoalRepository } from '../ports/goal-repository.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanProjects();
});

const future = (goalId: string) => ({
  ...newEvent(goalId, 'human-notified', { note: 'from a newer build' }),
  type: 'review-held-future' as GoalEventType,
});

const logged = (p: { home: string; goalId: string }) => new EventLog(p.home).read(p.goalId).map(event => event.type);

/** A verified Goal authorized to merge into `main`, with `main` checked out at the lock commit. */
async function authorized() {
  const p = await lockedProject();
  p.git('checkout', '-qb', 'worker');
  const delivery = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  expect((await p.submit(delivery)).result).toBe('green');
  p.git('checkout', '-q', 'main');
  p.git('merge', '--ff-only', p.lockCommit);
  const merges = new MergeService(p.journal);
  merges.authorize(p.goalId, 'main', 'human');
  const contains = () => {
    try {
      p.git('merge-base', '--is-ancestor', delivery, 'main');
      return true;
    } catch {
      return false;
    }
  };
  return { ...p, delivery, merges, contains, mainBefore: p.git('rev-parse', 'main') };
}

it('refuses to merge before touching Git when the Goal log holds an event this build does not know, also on retry', async () => {
  const p = await authorized();
  new EventLog(p.home).append(future(p.goalId));
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(() => p.merges.merge(p.goalId, p.dir, p.delivery, 'main')).toThrow(
      `${p.goalId} has events this APOS build does not know (review-held-future)`,
    );
    expect(p.git('rev-parse', 'main')).toBe(p.mainBefore);
    expect(p.contains()).toBe(false);
    // The Goal is unreadable to this build now, so the log itself is checked.
    expect(logged(p)).not.toContain('merge-completed');
    expect(logged(p)).toContain('merge-authorized');
  }
}, 120_000);

it('still merges and records the merge when every event is known, and a retry is idempotent', async () => {
  const p = await authorized();
  const mergeCommit = p.merges.merge(p.goalId, p.dir, p.delivery, 'main');
  expect(p.contains()).toBe(true);
  expect(p.state().merge?.mergeCommit).toBe(mergeCommit);
  expect(() => p.merges.merge(p.goalId, p.dir, p.delivery, 'main')).toThrow(/unused Human merge authorization/);
}, 120_000);

it('catches an unknown event written right after the writable check, at the state read before Git', async () => {
  const p = await authorized();
  const original = p.journal.assertWritable.bind(p.journal);
  vi.spyOn(p.journal, 'assertWritable').mockImplementationOnce((goalId: string) => {
    original(goalId);
    new EventLog(p.home).append(future(goalId));
  });
  expect(() => p.merges.merge(p.goalId, p.dir, p.delivery, 'main')).toThrow(/does not know \(review-held-future\)/);
  expect(p.contains()).toBe(false);
}, 120_000);

it('documents the remaining window: an unknown event landing after the last state read but before Git leaves Git merged and the journal unchanged', async () => {
  const p = await authorized();
  const original = p.journal.getGoal.bind(p.journal);
  vi.spyOn(p.journal, 'getGoal').mockImplementationOnce((goalId: string) => {
    const state = original(goalId);
    new EventLog(p.home).append(future(goalId));
    return state;
  });
  expect(() => p.merges.merge(p.goalId, p.dir, p.delivery, 'main')).toThrow(/does not know \(review-held-future\)/);
  expect(p.contains()).toBe(true);
  expect(logged(p)).not.toContain('merge-completed');
  // A retry by this build refuses before Git again; only a build that knows the event can record the merge that happened.
  expect(() => p.merges.merge(p.goalId, p.dir, p.delivery, 'main')).toThrow(/does not know/);
}, 120_000);

it('refuses to merge before touching Git when the store cannot confirm the Goal is writable', async () => {
  const p = await authorized();
  const withoutCheck: GoalRepository = {
    append: event => p.journal.append(event),
    getGoal: id => p.journal.getGoal(id),
    listGoals: () => p.journal.listGoals(),
    events: id => p.journal.events(id),
  };
  expect(() => new MergeService(withoutCheck).merge(p.goalId, p.dir, p.delivery, 'main')).toThrow(
    'This store cannot confirm the Goal may be changed: merge only through the project journal',
  );
  expect(p.git('rev-parse', 'main')).toBe(p.mainBefore);
  expect(p.state().merge).toBeUndefined();
}, 120_000);
