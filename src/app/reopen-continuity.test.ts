import { afterEach, expect, it } from 'vitest';
import { cleanProjects, goodTests, lockedProject, mapFor } from './test-lock.test-support.js';
import { MergeService } from './merge.js';
import { ReviewBlockService } from './review-block.js';
import { recordCloseGate } from './close-gate.js';
import { GitCommitInspector } from './integration.js';
import { newEvent } from './events.js';

afterEach(cleanProjects);

/**
 * Characterization of the one reopen path APOS has today: a review that blocks the commit of a verified Solo Goal.
 * No new event; these tests pin what must stay true for any future, Human-decided reopen.
 */
async function verifiedAndReviewed() {
  const p = await lockedProject();
  p.git('checkout', '-qb', 'worker');
  const delivery = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  expect((await p.submit(delivery)).result).toBe('green');
  p.git('checkout', '-qb', 'review', delivery);
  const reviewCommit = p.commit({ 'tests/unit/review.t': 'case review needs fixed\n' }, 'reviewer test');
  const reviews = new ReviewBlockService(p.journal, {
    repoPath: p.dir,
    runner: p.runner,
    loadSetup: state => p.loadSetup(state),
  });
  return { ...p, delivery, reviewCommit, block: () => reviews.block(p.goalId, 'WP-MAIN', reviewCommit, 'reviewer') };
}

it('keeps the locked tests, the appetite and the attempt count across a reopen by review', async () => {
  const p = await verifiedAndReviewed();
  const before = p.state();
  expect(before.status).toBe('verified');
  expect((await p.block()).outcome).toBe('blocked');
  const after = p.state();
  expect(after.status).toBe('executing');
  expect(after.testLock).toEqual(before.testLock);
  expect(after.testRevisions).toEqual(before.testRevisions);
  expect(after.pendingRevision).toEqual(before.pendingRevision);
  expect(after.appetite).toEqual(before.appetite);
  expect(after.packages?.['WP-MAIN']).toMatchObject({
    status: 'red',
    attempts: before.packages!['WP-MAIN']!.attempts + 1,
  });
  expect(after.verifiedCommit).toBeUndefined();
  expect(after.closeGate).toBeUndefined();
}, 120_000);

it('refuses a close-stage report computed before the reopen', async () => {
  const p = await verifiedAndReviewed();
  // The close stage reads the verified Goal, the review reopens it meanwhile: the report must not land.
  expect(() =>
    recordCloseGate(p.journal, p.goalId, p.dir, {
      assurance: {
        layerChecks: () => {
          void p.block();
          return { layers: { runs: [] }, checks: [] };
        },
      },
      inspector: new GitCommitInspector(),
      shell: 'fixture',
      artifactRoot: p.artifacts,
      now: () => new Date().toISOString(),
    }),
  ).toThrow(/Goal (history|state) changed while the close-stage gate was running/);
  expect(p.state().status).toBe('executing');
  expect(p.state().closeGate).toBeUndefined();
}, 120_000);

it('after the reopen, a weaker test revision still waits for an exception: the lock is not reset', async () => {
  const p = await verifiedAndReviewed();
  await p.block();
  p.git('checkout', '-q', '--detach', p.lockCommit);
  const files = goodTests(p.goalId);
  const weaker = p.commit(
    {
      'tests/acceptance/calc.t': 'case renamed needs add\n',
      [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, ['tests.acceptance.calc::renamed']),
      'src/stub.txt': files['src/stub.txt']!,
    },
    'weaker tests after reopen',
  );
  const outcome = await p.service.revise(p.goalId, weaker, 'rename', 'tester');
  expect(outcome.pending).toBe(true);
  expect(p.state().testLock?.commit).toBe(p.lockCommit);
}, 120_000);

it('after a recorded merge authorization, a reopen by review leaves a Goal that cannot merge the fix (fail closed)', async () => {
  const p = await verifiedAndReviewed();
  p.git('checkout', '-q', 'main');
  p.git('merge', '--ff-only', p.lockCommit);
  const mainBefore = p.git('rev-parse', 'main');
  const merges = new MergeService(p.journal);
  merges.authorize(p.goalId, 'main', 'human');
  expect((await p.block()).outcome).toBe('blocked');
  expect(p.state().mergeAuthorization?.integrationCommit).toBe(p.delivery);
  p.git('checkout', '-q', 'review');
  p.git('restore', '--source', 'HEAD', '--worktree', '--', '.apos/goals');
  const fixed = p.commit({ 'src/impl.txt': 'add fixed\n' }, 'fix');
  expect((await p.submit(fixed)).result).toBe('green');
  p.git('checkout', '-q', 'main');
  // Neither a second authorization nor a merge of the new or the old commit is possible; the target is untouched.
  expect(() => merges.authorize(p.goalId, 'main', 'human')).toThrow(/without a prior authorization/);
  expect(() => merges.merge(p.goalId, p.dir, fixed, 'main')).toThrow(
    /Source must be the commit the controller gate verified/,
  );
  expect(() => merges.merge(p.goalId, p.dir, p.delivery, 'main')).toThrow(
    /Source must be the commit the controller gate verified/,
  );
  expect(() => p.journal.append(newEvent(p.goalId, 'outcome-accepted'))).toThrow(/Merge authorized/);
  expect(p.git('rev-parse', 'main')).toBe(mainBefore);
}, 180_000);
