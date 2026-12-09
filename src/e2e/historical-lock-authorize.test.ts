import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  ONE_TEST,
  approveSetup,
  audit,
  authorizationsOf,
  authorize,
  branchCommit,
  closedThenLocked,
  goalOneClosed,
  openHistProject,
  packageGate,
  proposePlan,
  returns,
  selectAndPlan,
  sha256,
  startGoal,
  stub,
  testFile,
  weakenedOne,
  withoutHistorical,
} from './historical-lock.test-support.js';

/**
 * GOAL-HIST-001 AC-6: only an exact, Human-confirmed `apos tests authorize-history` lets a candidate replace or retire a
 * protected file. It binds the consumer Goal and version, the origin lock, the path, the old and new hash and the exact
 * candidate commit; it is an event on the consumer Goal, shown in goal show --json; once a gate accepted C under it, it
 * carries the new hash to every descendant of C; recorded but never used, it is void once that Goal is revised or stopped.
 */
const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const H_NEW = sha256(weakenedOne());

/** GOAL-1 closed, GOAL-2 locked, and GOAL-2's candidate C that replaces GOAL-1's test (otherwise green). */
async function replacing() {
  const { p, one, two } = await closedThenLocked(dirs);
  const candidate = branchCommit(p, 'goal-2', two.lock, { [ONE_TEST]: weakenedOne(), 'src/two.cjs': returns(4) });
  p.git('checkout', '-q', 'main');
  const exact = {
    goal: 'GOAL-2',
    origin: 'GOAL-1',
    lock: one.lock,
    path: ONE_TEST,
    old: one.hash,
    new: H_NEW,
    commit: candidate,
  };
  return { p, one, two, candidate, exact };
}

describe('historical lock authorization', () => {
  it('AC6 an exact human authorization lets C pass for T and is recorded on the consumer goal only', async () => {
    const { p, one, candidate, exact } = await replacing();
    const goalOneBefore = await p.show('GOAL-1');
    const recorded = await authorize(p, exact);
    expect(recorded.code).toBe(0);
    const before = await authorizationsOf(p, 'GOAL-2');
    expect(before).toEqual([
      expect.objectContaining({
        originGoal: 'GOAL-1',
        lockCommit: one.lock,
        path: ONE_TEST,
        old: one.hash,
        new: H_NEW,
        commit: candidate,
        goalVersion: 1,
        reason: 'the owner agreed to replace the old oracle',
        onBehalf: 'item 101 historical-lock acceptance',
        used: false,
      }),
    ]);
    // A crash after recording changes nothing: the gate revalidates the authorization against C and applies it.
    const gate = await packageGate(p, 'GOAL-2', candidate);
    expect(gate.violations).toEqual([]);
    expect(gate.code).toBe(0);
    expect(await p.status('GOAL-2')).toBe('verified');
    expect(await authorizationsOf(p, 'GOAL-2')).toEqual([expect.objectContaining({ commit: candidate, used: true })]);
    // GOAL-1's events and verdicts are untouched, and it carries no authorization of its own.
    const goalOneAfter = await p.show('GOAL-1');
    expect(goalOneAfter.historicalAuthorizations ?? []).toEqual([]);
    expect(withoutHistorical(goalOneAfter)).toEqual(withoutHistorical(goalOneBefore));
  }, 300_000);

  it('AC6 an agent alone or no confirmation cannot authorize', async () => {
    const { p, exact } = await replacing();
    const agent = await authorize(p, exact, ['--by', 'agent:lead']);
    expect(agent.code).not.toBe(0);
    const none = await authorize(p, exact, []);
    expect(none.code).not.toBe(0);
    expect(await authorizationsOf(p, 'GOAL-2')).toEqual([]);
    const gate = await packageGate(p, 'GOAL-2', exact.commit);
    expect(gate.code).not.toBe(0);
    expect(gate.violations).toEqual([expect.objectContaining({ path: ONE_TEST, originGoal: 'GOAL-1' })]);
  }, 300_000);

  it('AC6 an authorization binds the exact commit and bytes and refuses globs and a wrong goal version', async () => {
    const { p, two, candidate, exact } = await replacing();
    expect((await authorize(p, exact)).code).toBe(0);
    // The branch is rewritten: same tree, another commit.
    p.git('checkout', '-q', 'goal-2');
    p.git('commit', '-q', '--amend', '-m', 'rewritten candidate');
    const rewritten = p.head();
    p.git('checkout', '-q', 'main');
    expect(rewritten).not.toBe(candidate);
    const moved = await packageGate(p, 'GOAL-2', rewritten);
    expect(moved.code).not.toBe(0);
    expect(moved.violations).toEqual([expect.objectContaining({ path: ONE_TEST, originGoal: 'GOAL-1' })]);
    // Other bytes at the authorized commit's twin: h_old -> h_new does not cover h_x.
    const other = testFile('one returns exactly 1', 'one.cjs', 'assert.ok(value()>=1);');
    const elsewhere = branchCommit(p, 'goal-2-x', two.lock, { [ONE_TEST]: other, 'src/two.cjs': returns(4) });
    p.git('checkout', '-q', 'main');
    expect((await authorize(p, { ...exact, commit: elsewhere })).code).toBe(0);
    const bytes = await packageGate(p, 'GOAL-2', elsewhere);
    expect(bytes.code).not.toBe(0);
    expect(bytes.violations).toEqual([
      expect.objectContaining({ path: ONE_TEST, originGoal: 'GOAL-1', actual: sha256(other) }),
    ]);
    // No wildcards, globs or path prefixes, and the consumer's version must be its current one.
    const count = (await authorizationsOf(p, 'GOAL-2'))?.length;
    expect(count).toBe(2);
    for (const path of ['tests/**', 'tests/acceptance/*.cjs', 'tests/acceptance/'])
      expect((await authorize(p, { ...exact, path })).code, path).not.toBe(0);
    expect((await authorize(p, { ...exact, version: '2' })).code).not.toBe(0);
    expect((await authorizationsOf(p, 'GOAL-2'))?.length).toBe(count);
  }, 300_000);

  it('AC6 a tests-weakened exception is not enough', async () => {
    const { p, exact } = await replacing();
    await p.invoke(
      'exception',
      'approve',
      'GOAL-2',
      '--kind',
      'tests-weakened',
      '--ref',
      exact.commit,
      '--reason',
      'weaker',
      '--by',
      'agent:lead',
    );
    await p.invoke(
      'exception',
      'approve',
      'GOAL-2',
      '--kind',
      'tests-weakened',
      '--ref',
      exact.commit,
      '--reason',
      'weaker',
      '--human',
      ...p.human,
    );
    const gate = await packageGate(p, 'GOAL-2', exact.commit);
    expect(gate.code).not.toBe(0);
    expect(gate.violations).toEqual([expect.objectContaining({ path: ONE_TEST, originGoal: 'GOAL-1' })]);
  }, 300_000);

  it('AC6 the same exact authorization recorded twice is one effective authorization', async () => {
    const { p, exact } = await replacing();
    expect((await authorize(p, exact)).code).toBe(0);
    expect((await authorize(p, exact)).code).toBe(0);
    expect(await authorizationsOf(p, 'GOAL-2')).toEqual([expect.objectContaining({ commit: exact.commit })]);
  }, 300_000);

  it('AC6 a deletion authorized with new none passes at C', async () => {
    const { p, one, two } = await replacing();
    const deleting = branchCommit(p, 'goal-2-delete', two.lock, { [ONE_TEST]: null, 'src/two.cjs': returns(4) });
    p.git('checkout', '-q', 'main');
    const fields = { goal: 'GOAL-2', origin: 'GOAL-1', lock: one.lock, path: ONE_TEST, old: one.hash, new: 'none' };
    const before = await packageGate(p, 'GOAL-2', deleting);
    expect(before.violations).toEqual([
      expect.objectContaining({ kind: 'deleted', path: ONE_TEST, originGoal: 'GOAL-1', actual: 'none' }),
    ]);
    expect((await authorize(p, { ...fields, commit: deleting })).code).toBe(0);
    const after = await packageGate(p, 'GOAL-2', deleting);
    expect(after.violations).toEqual([]);
  }, 300_000);

  it('AC6 a used authorization carries the new hash to descendants of C after the goal is stopped', async () => {
    const { p, one, two, candidate, exact } = await replacing();
    expect((await authorize(p, exact)).code).toBe(0);
    expect((await packageGate(p, 'GOAL-2', candidate)).code).toBe(0);
    const descendant = branchCommit(p, 'after-c', candidate, { 'README.md': 'later work\n' });
    const twin = branchCommit(p, 'twin', two.lock, {
      [ONE_TEST]: weakenedOne(),
      'src/two.cjs': returns(4),
      'README.md': 'twin\n',
    });
    const changedAgain = branchCommit(p, 'after-c-again', candidate, {
      [ONE_TEST]: testFile('one returns exactly 1', 'one.cjs', 'assert.ok(true);'),
    });
    p.git('checkout', '-q', 'main');
    const check = async () => {
      const clean = await audit(p, descendant);
      expect(clean.code).toBe(0);
      expect(clean.drift).toEqual([]);
      const drifted = await audit(p, changedAgain);
      expect(drifted.code).toBe(1);
      expect(drifted.drift).toEqual([expect.objectContaining({ path: ONE_TEST, expected: H_NEW })]);
      // A commit with the same bytes that does not descend from C is still held to GOAL-1's original bytes.
      const sibling = await audit(p, twin);
      expect(sibling.drift).toEqual([expect.objectContaining({ path: ONE_TEST, expected: one.hash, actual: H_NEW })]);
    };
    await check();
    await p.must('outcome', 'stop', 'GOAL-2', ...p.human);
    await check();
    expect(await authorizationsOf(p, 'GOAL-2')).toEqual([expect.objectContaining({ used: true })]);
    expect(one.hash).not.toBe(H_NEW);
  }, 300_000);

  it('AC6 an authorization never used is void once the goal is revised', async () => {
    // GOAL-2 runs with no setup at first, so it has no lock and can be revised.
    const p = await openHistProject(dirs, {}, false);
    const goalTwo = { module: 'two.cjs', value: 4, noSetup: true };
    await startGoal(p, 'GOAL-2', { ...goalTwo, approveOnly: true });
    await approveSetup(p);
    const one = await goalOneClosed(p);
    await selectAndPlan(p, 'GOAL-2', goalTwo);
    const start = p.head();
    const tester = p.commit(
      {
        'tests/acceptance/two.test.cjs': testFile('two returns exactly 4', 'two.cjs', 'assert.equal(value(),4);'),
        'src/two.cjs': stub,
        '.apos/goals/GOAL-2/tests.json': JSON.stringify([
          {
            acceptanceId: 'AC-1',
            part: 'app',
            layer: 'L2',
            testIds: ['tests/acceptance/two.test.cjs::two returns exactly 4'],
          },
        ]),
      },
      'GOAL-2 tests',
    );
    const candidate = branchCommit(p, 'goal-2', tester, { [ONE_TEST]: weakenedOne(), 'src/two.cjs': returns(4) });
    p.git('checkout', '-q', 'main');
    const exact = { goal: 'GOAL-2', origin: 'GOAL-1', lock: one.lock, path: ONE_TEST, old: one.hash, new: H_NEW };
    expect((await authorize(p, { ...exact, commit: candidate })).code).toBe(0);
    expect(await authorizationsOf(p, 'GOAL-2')).toEqual([expect.objectContaining({ goalVersion: 1, used: false })]);

    // GOAL-2 is revised to v2 before any gate used the authorization; v2 is pinned to the setup and locks its test.
    const goal = JSON.parse(readFileSync(join(p.root, 'GOAL-2.goal.json'), 'utf8')) as Record<string, unknown>;
    const revised = p.scratch(
      'GOAL-2.goal.2.json',
      JSON.stringify({ ...goal, version: 2, outcome: `${String(goal.outcome)} v2` }),
    );
    await p.must('goal', 'revise', '--file', revised, '--source', join(p.root, 'GOAL-2.brief.md'));
    await p.must(
      'goal',
      'approve',
      'GOAL-2',
      '--size',
      'S',
      '--max-minutes',
      '600',
      '--max-attempts',
      '10',
      ...p.human,
    );
    await p.must('goal', 'select', 'GOAL-2', ...p.human);
    p.git('checkout', '-q', '-B', 'v2-base', start);
    await proposePlan(p, 'GOAL-2', { module: 'two.cjs', value: 4 }, 2, 2);
    p.git('checkout', '-q', 'main');
    await p.must('tests', 'submit', 'GOAL-2', '--commit', tester);

    const voided = await packageGate(p, 'GOAL-2', candidate);
    expect(voided.code).not.toBe(0);
    expect(voided.violations).toEqual([expect.objectContaining({ path: ONE_TEST, originGoal: 'GOAL-1' })]);
    expect((await authorizationsOf(p, 'GOAL-2'))?.some(item => item.used)).toBe(false);
    // Authorized again for v2, the same candidate passes.
    expect((await authorize(p, { ...exact, commit: candidate })).code).toBe(0);
    const passed = await packageGate(p, 'GOAL-2', candidate);
    expect(passed.violations).toEqual([]);
  }, 300_000);
});
