import { afterEach, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import {
  ONE_TEST,
  branchCommit,
  goalTwoLocked,
  lockGoal,
  openHistProject,
  packageGate,
  returns,
  startGoal,
  weakenedOne,
  type Project,
} from './historical-lock.test-support.js';

/**
 * GOAL-HIST-001 AC-3: protection does not depend on the origin Goal's current status. GOAL-1 (GOAL-A) locks
 * tests/acceptance/one.test.cjs; GOAL-2 (GOAL-B) is a later Goal whose candidate rewrites that file. The same
 * candidate is gated while GOAL-1 is executing, verified, reopened (outcome reopen) and closed, and once it is stopped.
 */
const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** GOAL-1 locked (executing), GOAL-2 locked on top, and GOAL-2's candidate that rewrites GOAL-1's assertion. */
async function history() {
  const p = await openHistProject(dirs);
  await startGoal(p, 'GOAL-1', { module: 'one.cjs', value: 1 });
  const one = await lockGoal(p, 'GOAL-1', {
    path: ONE_TEST,
    name: 'one returns exactly 1',
    module: 'one.cjs',
    expr: 'assert.equal(value(),1);',
  });
  // GOAL-1's delivery lives on its own branch; main carries only its lock.
  const deliveryOne = branchCommit(p, 'goal-1', one.lock, { 'src/one.cjs': returns(1) });
  p.git('checkout', '-q', 'main');
  const two = await goalTwoLocked(p);
  const candidate = branchCommit(p, 'goal-2', two.lock, {
    [ONE_TEST]: weakenedOne(),
    'src/one.cjs': returns(1),
    'src/two.cjs': returns(4),
  });
  p.git('checkout', '-q', 'main');
  return { p, one, deliveryOne, candidate };
}

/** GOAL-2's gate on the candidate is red with the one violation that names GOAL-1's lock. */
async function expectNamed(p: Project, candidate: string, lock: string, label: string) {
  const gate = await packageGate(p, 'GOAL-2', candidate);
  expect(gate.code, label).not.toBe(0);
  expect(gate.violations, label).toEqual([
    expect.objectContaining({ kind: 'modified', path: ONE_TEST, originGoal: 'GOAL-1', lockCommit: lock }),
  ]);
}

describe('historical lock and the origin Goal status', () => {
  it('AC3 the same violation names GOAL-A while it is executing verified reopened and closed', async () => {
    const { p, one, deliveryOne, candidate } = await history();
    expect(await p.status('GOAL-1')).toBe('executing');
    await expectNamed(p, candidate, one.lock, 'executing');

    await p.must('package', 'submit', 'GOAL-1', 'WP-MAIN', '--commit', deliveryOne);
    expect(await p.status('GOAL-1')).toBe('verified');
    await expectNamed(p, candidate, one.lock, 'verified');

    await p.must('outcome', 'reopen', 'GOAL-1', ...p.human);
    expect(await p.status('GOAL-1')).toBe('executing');
    await expectNamed(p, candidate, one.lock, 'reopened');

    await p.must('package', 'submit', 'GOAL-1', 'WP-MAIN', '--commit', deliveryOne);
    await p.must('outcome', 'close', 'GOAL-1', ...p.human);
    expect(await p.status('GOAL-1')).toBe('closed');
    await expectNamed(p, candidate, one.lock, 'closed');
  }, 300_000);

  it('AC3 GOAL-A stopped right after its lock commit was merged still protects its file', async () => {
    const { p, one, candidate } = await history();
    await p.must('outcome', 'stop', 'GOAL-1', ...p.human);
    expect(await p.status('GOAL-1')).toBe('stopped');
    await expectNamed(p, candidate, one.lock, 'stopped');
  }, 300_000);
});
