import { afterEach, expect, it, vi } from 'vitest';
import { cleanProjects, lockedProject, mapFor } from './test-lock.test-support.js';
import { SoloHowStage } from './solo-how-stage.js';
import { ExceptionService } from './exceptions.js';
import { newEvent } from './events.js';
import { ProjectJournal } from '../store/journal.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanProjects();
});

async function staged() {
  const p = await lockedProject();
  const commit = p.commit(
    {
      'tests/acceptance/calc.t': 'case plus needs add\n',
      [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, ['tests.acceptance.calc::plus']),
    },
    'rename',
  );
  const before = p.state();
  const result = new SoloHowStage(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).stage(
    p.goalId,
    { ...before.proposal!, version: 2 },
    commit,
    'rename',
    'lead',
  );
  if (!result.ok) throw new Error(result.problems.join('; '));
  return { p, before, commit, candidateId: result.candidateId };
}

it('records an agent approval bound to the exact weakened candidate and replays it without changing active state', async () => {
  const { p, before, commit, candidateId } = await staged();
  new ExceptionService(p.journal).approve(p.goalId, {
    kind: 'tests-weakened',
    ref: candidateId,
    reason: 'reviewed',
    by: 'agent:lead',
  });
  const state = p.state();
  expect(state.soloHowApproval).toMatchObject({ candidateId, commit, reason: 'reviewed', by: 'agent:lead' });
  expect(state.testLock).toEqual(before.testLock);
  expect(state.proposal).toEqual(before.proposal);
  expect(state.exceptions ?? []).toEqual(before.exceptions ?? []);
  p.close();
  const reopened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.soloHowApproval).toEqual(state.soloHowApproval);
  } finally {
    reopened.close();
  }
}, 120_000);

it('refuses approval if Goal history changed after staging', async () => {
  const { p, candidateId } = await staged();
  p.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'changed' }));
  const before = p.journal.events(p.goalId);
  expect(() =>
    new ExceptionService(p.journal).approve(p.goalId, {
      kind: 'tests-weakened',
      ref: candidateId,
      reason: 'r',
      by: 'agent:lead',
    }),
  ).toThrow(/changed|stale/i);
  expect(p.journal.events(p.goalId)).toEqual(before);
  expect(p.state().soloHowApproval).toBeUndefined();
}, 120_000);

it('refuses an approval if another journal changes the Goal before append', async () => {
  const { p, candidateId } = await staged();
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  const append = p.journal.append.bind(p.journal);
  vi.spyOn(p.journal, 'append').mockImplementation(event => {
    if (event.type === 'solo-how-weakening-approved')
      other.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'race' }));
    append(event);
  });
  try {
    expect(() =>
      new ExceptionService(p.journal).approve(p.goalId, {
        kind: 'tests-weakened',
        ref: candidateId,
        reason: 'r',
        by: 'agent:lead',
      }),
    ).toThrow(/history changed/i);
    expect(p.state().soloHowApproval).toBeUndefined();
  } finally {
    other.close();
  }
}, 120_000);

it('does not transfer an approval to another HOW candidate on the same tests commit', async () => {
  const { p, commit, candidateId } = await staged();
  new ExceptionService(p.journal).approve(p.goalId, {
    kind: 'tests-weakened',
    ref: candidateId,
    reason: 'r',
    by: 'agent:lead',
  });
  const stage = new SoloHowStage(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup });
  stage.discard(p.goalId, candidateId, 'lead');
  expect(p.state().soloHowApproval).toBeUndefined();
  const next = stage.stage(
    p.goalId,
    { ...p.state().proposal!, version: 2, paths: ['src/other.txt'] },
    commit,
    'new HOW',
    'lead',
  );
  expect(next.ok).toBe(true);
  if (!next.ok) throw new Error('candidate refused');
  expect(next.candidateId).not.toBe(candidateId);
  expect(p.state().soloHowApproval).toBeUndefined();
}, 120_000);

it('requires the existing Human confirmation rule and leaves the candidate unapproved when absent', async () => {
  const { p, candidateId } = await staged();
  const before = p.journal.events(p.goalId);
  expect(() =>
    new ExceptionService(p.journal).approve(p.goalId, {
      kind: 'tests-weakened',
      ref: candidateId,
      reason: 'r',
      by: 'human',
    }),
  ).toThrow(/confirmation/i);
  expect(p.journal.events(p.goalId)).toEqual(before);
  expect(p.state().soloHowApproval).toBeUndefined();
}, 120_000);

it('refuses approval of a candidate with no weakening', async () => {
  const p = await lockedProject();
  const outcome = new SoloHowStage(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).stage(
    p.goalId,
    { ...p.state().proposal!, version: 2 },
    p.lockCommit,
    'pivot',
    'lead',
  );
  if (!outcome.ok) throw new Error('candidate refused');
  expect(outcome.weakened).toEqual([]);
  const before = p.journal.events(p.goalId);
  expect(() =>
    new ExceptionService(p.journal).approve(p.goalId, {
      kind: 'tests-weakened',
      ref: outcome.candidateId,
      reason: 'r',
      by: 'agent:lead',
    }),
  ).toThrow(/no weakening/i);
  expect(p.journal.events(p.goalId)).toEqual(before);
}, 120_000);
