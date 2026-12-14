import { afterEach, expect, it, vi } from 'vitest';
import { cleanProjects, lockedProject, goodTests, mapFor } from './test-lock.test-support.js';
import { MergeService } from './merge.js';
import { EventLog } from '../store/event-log.js';
import { ProjectJournal } from '../store/journal.js';
import { withGateLease } from '../store/lease.js';
import { newEvent } from './events.js';
import type { GoalEventType } from '../domain/transitions.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanProjects();
});

it('old replay silently ignores an unknown new event and still accepts a known write', async () => {
  const p = await lockedProject();
  const before = p.state();
  p.close();
  new EventLog(p.home).append({ ...newEvent(p.goalId, 'human-notified', {}), type: 'future-reopen' as GoalEventType });
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(opened.journal.getGoal(p.goalId)).toEqual(before);
    opened.journal.append(newEvent(p.goalId, 'human-notified', { note: 'fixture' }));
    expect(opened.journal.events(p.goalId).at(-1)?.type).toBe('human-notified');
  } finally {
    opened.close();
  }
}, 120000);

it('Git merge remains after journal append fails', async () => {
  const p = await lockedProject();
  const delivery = p.commit({ 'src/impl.txt': 'add\n' }, 'implement');
  expect((await p.submit(delivery)).result).toBe('green');
  p.git('branch', 'target', p.base);
  p.git('switch', '-q', 'target');
  const merge = new MergeService(p.journal);
  merge.authorize(p.goalId, 'target', 'fixture');
  const append = vi.spyOn(p.journal, 'append').mockImplementation(() => {
    throw new Error('fixture append failed');
  });
  expect(() => merge.merge(p.goalId, p.dir, delivery, 'target')).toThrow('fixture append failed');
  expect(p.git('merge-base', '--is-ancestor', delivery, 'HEAD')).toBe('');
  expect(p.state().merge).toBeUndefined();
  expect(p.state().mergeAuthorization?.integrationCommit).toBe(delivery);
  const gitHead = p.git('rev-parse', 'HEAD');
  append.mockRestore();
  expect(merge.merge(p.goalId, p.dir, delivery, 'target')).toBe(gitHead);
  expect(p.state().merge?.sourceRef).toBe(delivery);
}, 120000);

it('gate lease does not serialize nested calls in one process', async () => {
  const p = await lockedProject();
  const outer = await withGateLease(p.home, async () => withGateLease(p.home, async () => 'inner ran'));
  expect(outer).toEqual({ ran: true, value: { ran: true, value: 'inner ran' } });
}, 120000);

it('pending can be replaced by another weakening candidate', async () => {
  const p = await lockedProject();
  const firstFiles = goodTests(p.goalId);
  firstFiles['tests/acceptance/calc.t'] = 'case renamed needs add\n';
  firstFiles[`.apos/goals/${p.goalId}/tests.json`] = mapFor(p.goalId, ['tests.acceptance.calc::renamed']);
  const first = p.commit(firstFiles, 'weaker one');
  expect((await p.service.revise(p.goalId, first, 'one', 'tester')).pending).toBe(true);
  const second = p.commit(
    {
      'tests/acceptance/calc.t': 'case renamed_again needs add\n',
      [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, ['tests.acceptance.calc::renamed_again']),
    },
    'weaker two',
  );
  expect((await p.service.revise(p.goalId, second, 'two', 'tester')).pending).toBe(true);
  expect(p.state().pendingRevision?.commit).toBe(second);
}, 120000);
