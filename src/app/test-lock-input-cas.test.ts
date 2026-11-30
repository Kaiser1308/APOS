import { afterEach, expect, it, vi } from 'vitest';
import { cleanProjects, goodTests, ids, lockedProject, mapFor, testingProject } from './test-lock.test-support.js';
import { TestLockService } from './test-lock.js';
import { ToolRunner } from './layer-runner.js';
import { ProjectJournal } from '../store/journal.js';
import { EventLog } from '../store/event-log.js';
import { newEvent } from './events.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanProjects();
});

/** While the candidate tests run, another journal writer revises and re-approves the proposal (stub paths change). */
function reviseProposalDuringTests(p: Awaited<ReturnType<typeof testingProject>>) {
  const original = ToolRunner.prototype.layerTests;
  vi.spyOn(ToolRunner.prototype, 'layerTests').mockImplementationOnce(function (
    this: ToolRunner,
    ...args: Parameters<ToolRunner['layerTests']>
  ) {
    const other = ProjectJournal.open(p.dir, p.home, newEvent);
    try {
      const current = other.journal.getGoal(p.goalId)!.proposal!;
      other.journal.append(
        newEvent(p.goalId, 'proposal-revised', {
          ...current,
          version: current.version + 1,
          stubPaths: ['src/other.txt'],
        }),
      );
      other.journal.append(newEvent(p.goalId, 'proposal-approved', { by: 'lead', testing: true }));
    } finally {
      other.close();
    }
    return original.apply(this, args);
  });
}

it('refuses a test lock checked against a proposal another writer replaced meanwhile', async () => {
  const p = await testingProject();
  const tests = p.commit(goodTests(p.goalId), 'tests');
  reviseProposalDuringTests(p);
  await expect(p.service.submit(p.goalId, tests, 'tester')).rejects.toThrow(
    `Goal history changed while the tests were being checked for ${p.goalId}; nothing was locked. Check the Goal with apos goal show ${p.goalId} and rerun the tests command`,
  );
  const state = p.state();
  expect(state.status).toBe('testing');
  expect(state.testLock).toBeUndefined();
  expect(state.proposal?.stubPaths).toEqual(['src/other.txt']);
  // Rerun against the current proposal, the same commit is refused: the old check would have locked it wrongly.
  const rerun = await p.service.submit(p.goalId, tests, 'tester');
  expect(rerun.ok).toBe(false);
  expect(rerun.problems).toContainEqual(expect.stringMatching(/^src\/stub\.txt: not a test file .*a declared stub/));
  expect(p.state().testLock).toBeUndefined();
}, 120_000);

it('still locks when nothing changed while the tests ran', async () => {
  const p = await testingProject();
  const tests = p.commit(goodTests(p.goalId), 'tests');
  expect(await p.service.submit(p.goalId, tests, 'tester')).toEqual({ ok: true, problems: [] });
  expect(p.state().testLock?.commit).toBe(tests);
}, 120_000);

it('replays a historical lock without applying the append-time check', async () => {
  const p = await testingProject();
  const tests = p.commit(goodTests(p.goalId), 'tests');
  const event = newEvent(p.goalId, 'tests-locked', {
    commit: tests,
    files: {},
    asserts: {},
    map: [],
    by: 'tester',
    expectedGoalEventsDigest: 'fixture-stale',
  });
  expect(() => p.journal.append(event)).toThrow(/history changed/);
  p.close();
  new EventLog(p.home).append(event);
  const reopened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.testLock?.commit).toBe(tests);
  } finally {
    reopened.close();
  }
}, 120_000);

it('refuses a pending test revision checked against a lock another writer replaced meanwhile', async () => {
  const p = await lockedProject();
  p.git('checkout', '-q', '--detach', p.lockCommit);
  const stronger = p.commit(
    {
      'tests/acceptance/calc.t': 'case add needs add\ncase sub needs sub\n',
      [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, [ids.add, ids.sub]),
    },
    'stronger tests',
  );
  p.git('checkout', '-q', '--detach', p.lockCommit);
  const weaker = p.commit(
    {
      'tests/acceptance/calc.t': 'case renamed needs add\n',
      [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, ['tests.acceptance.calc::renamed']),
    },
    'weaker tests',
  );
  const original = ToolRunner.prototype.layerTests;
  let other: Promise<unknown> | undefined;
  vi.spyOn(ToolRunner.prototype, 'layerTests').mockImplementationOnce(function (
    this: ToolRunner,
    ...args: Parameters<ToolRunner['layerTests']>
  ) {
    const opened = ProjectJournal.open(p.dir, p.home, newEvent);
    try {
      other = new TestLockService(opened.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).revise(
        p.goalId,
        stronger,
        'more cases',
        'tester-b',
      );
    } finally {
      opened.close();
    }
    return original.apply(this, args);
  });
  await expect(p.service.revise(p.goalId, weaker, 'rename', 'tester')).rejects.toThrow(
    `Goal history changed while the tests were being checked for ${p.goalId}; nothing was locked`,
  );
  expect(await other).toEqual({ ok: true, problems: [] });
  expect(p.state().testLock).toMatchObject({ commit: stronger, revisionOf: p.lockCommit });
  expect(p.state().pendingRevision).toBeUndefined();
}, 120_000);
