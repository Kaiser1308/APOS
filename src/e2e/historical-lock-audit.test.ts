import { afterEach, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import {
  ONE_TEST,
  audit,
  authorize,
  branchCommit,
  closedThenLocked,
  hasObject,
  lockGoal,
  makeShallow,
  packageGate,
  returns,
  sha256,
  snapshot,
  startGoal,
  testFile,
} from './historical-lock.test-support.js';

/**
 * GOAL-HIST-001 AC-7: `apos tests audit-history` reads and reports, it writes nothing (journal and .apos byte-identical);
 * drift (protected bytes that no longer match) blocks the next gate until the file is restored or a Human authorizes the
 * change; a lock commit missing from a complete repository is unreachable and blocks nothing; a shallow clone that misses
 * an applicable lock commit fails closed and says to fetch the full history, one that has them all gates normally.
 */
const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const ORIGINAL = testFile('one returns exactly 1', 'one.cjs', 'assert.equal(value(),1);');
const DRIFTED = testFile('one returns exactly 1', 'one.cjs', 'assert.ok(value()>0);');

describe('historical lock audit', () => {
  it('AC7 on a clean history the audit exits 0 reports no drift and writes nothing', async () => {
    const { p } = await closedThenLocked(dirs);
    const head = p.head();
    const before = snapshot(p);
    const text = await p.invoke('tests', 'audit-history');
    expect(text.code).toBe(0);
    const audited = await audit(p);
    expect(audited.code).toBe(0);
    expect(audited.json).toMatchObject({ commit: head, shallow: false, drift: [], conflicts: [], unreachable: [] });
    expect(snapshot(p)).toEqual(before);
    expect(p.head()).toBe(head);
  }, 300_000);

  it('AC7 drift is listed with origin lock and hashes and blocks the next gate until the file is restored', async () => {
    const { p, one, two } = await closedThenLocked(dirs);
    // Someone changed the protected file on main outside any Goal.
    const drift = p.commit({ [ONE_TEST]: DRIFTED }, 'edit an old test directly');
    const before = snapshot(p);
    const text = await p.invoke('tests', 'audit-history');
    expect(text.code).toBe(1);
    const line = text.text.split(/\r?\n/).find(item => item.includes(ONE_TEST)) ?? '';
    for (const part of ['GOAL-1', one.lock, sha256(ORIGINAL), sha256(DRIFTED)])
      expect(line.includes(part), part).toBe(true);
    const audited = await audit(p, drift);
    expect(audited.code).toBe(1);
    expect(audited.drift).toEqual([
      {
        path: ONE_TEST,
        originGoal: 'GOAL-1',
        lockCommit: one.lock,
        expected: sha256(ORIGINAL),
        actual: sha256(DRIFTED),
      },
    ]);
    expect(snapshot(p)).toEqual(before);
    expect(two.lock).not.toBe(drift);

    // A later Goal's gate on a descendant is red for the drifted path; restoring the bytes lets the next gate pass.
    const descendant = branchCommit(p, 'goal-2', drift, { 'src/two.cjs': returns(4) });
    const red = await packageGate(p, 'GOAL-2', descendant);
    expect(red.code).not.toBe(0);
    expect(red.violations).toEqual([
      expect.objectContaining({ path: ONE_TEST, originGoal: 'GOAL-1', lockCommit: one.lock, actual: sha256(DRIFTED) }),
    ]);
    const restored = p.commit({ [ONE_TEST]: ORIGINAL }, 'restore the old test');
    const green = await packageGate(p, 'GOAL-2', restored);
    expect(green.violations).toEqual([]);
    expect(green.code).toBe(0);
  }, 300_000);

  it('AC7 drift is resolved for a candidate by a human authorization at that commit', async () => {
    const { p, one } = await closedThenLocked(dirs);
    const drift = p.commit({ [ONE_TEST]: DRIFTED }, 'edit an old test directly');
    const descendant = branchCommit(p, 'goal-2', drift, { 'src/two.cjs': returns(4) });
    p.git('checkout', '-q', 'main');
    const fields = {
      goal: 'GOAL-2',
      origin: 'GOAL-1',
      lock: one.lock,
      path: ONE_TEST,
      old: sha256(ORIGINAL),
      new: sha256(DRIFTED),
      commit: descendant,
    };
    const red = await packageGate(p, 'GOAL-2', descendant);
    expect(red.violations).toEqual([expect.objectContaining({ path: ONE_TEST, originGoal: 'GOAL-1' })]);
    expect((await authorize(p, fields)).code).toBe(0);
    const green = await packageGate(p, 'GOAL-2', descendant);
    expect(green.violations).toEqual([]);
    expect(green.code).toBe(0);
  }, 300_000);

  it('AC7 a lock commit missing from a complete repository is unreachable and blocks nothing', async () => {
    const { p, two } = await closedThenLocked(dirs);
    // GOAL-3 locks on a branch that is then deleted and garbage-collected.
    p.git('checkout', '-q', '-B', 'gone', two.lock);
    await startGoal(p, 'GOAL-3', { module: 'three.cjs', value: 3 });
    const three = await lockGoal(p, 'GOAL-3', {
      path: 'tests/acceptance/three.test.cjs',
      name: 'three returns exactly 3',
      module: 'three.cjs',
      expr: 'assert.equal(value(),3);',
    });
    p.git('checkout', '-q', 'main');
    p.git('branch', '-q', '-D', 'gone');
    p.git('worktree', 'prune');
    p.git('reflog', 'expire', '--expire=now', '--all');
    p.git('gc', '-q', '--prune=now');
    expect(hasObject(p, three.lock), 'the lock commit object is gone').toBe(false);
    expect(p.git('rev-parse', '--is-shallow-repository')).toBe('false');

    const candidate = p.commit({ 'src/two.cjs': returns(4) }, 'GOAL-2 delivery');
    const before = snapshot(p);
    const audited = await audit(p, candidate);
    expect(audited.code).toBe(0);
    expect(audited.drift).toEqual([]);
    expect(audited.unreachable).toEqual([{ originGoal: 'GOAL-3', lockCommit: three.lock }]);
    expect(snapshot(p)).toEqual(before);
    const gate = await packageGate(p, 'GOAL-2', candidate);
    expect(gate.violations).toEqual([]);
    expect(gate.code).toBe(0);
  }, 300_000);

  it('AC7 a shallow clone missing an applicable lock commit fails closed and says to fetch the full history', async () => {
    const { p, one } = await closedThenLocked(dirs);
    const candidate = p.commit({ 'src/two.cjs': returns(4) }, 'GOAL-2 delivery');
    expect(makeShallow(p, 1).shallow).toBe(true);
    expect(hasObject(p, one.lock)).toBe(false);
    const text = await p.invoke('tests', 'audit-history');
    expect(text.code).toBe(3);
    expect(text.text.includes('fetch the full history')).toBe(true);
    const audited = await audit(p, candidate);
    expect(audited.code).toBe(3);
    expect(audited.json?.shallow).toBe(true);
    const gate = await packageGate(p, 'GOAL-2', candidate);
    expect(gate.code).not.toBe(0);
    expect(gate.violations?.some(item => item.kind === 'shallow')).toBe(true);
    const said = await p.invoke('package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', candidate);
    expect(said.code).not.toBe(0);
    expect(said.text.includes('fetch the full history')).toBe(true);
    expect(await p.status('GOAL-2')).toBe('executing');
  }, 300_000);

  it('AC7 a shallow clone that has every lock commit gates normally', async () => {
    const { p, one, two } = await closedThenLocked(dirs);
    const candidate = p.commit({ 'src/two.cjs': returns(4) }, 'GOAL-2 delivery');
    const depth = Number(p.git('rev-list', '--count', `${one.lock}..HEAD`)) + 1;
    expect(makeShallow(p, depth).shallow).toBe(true);
    expect(hasObject(p, one.lock) && hasObject(p, two.lock)).toBe(true);
    const audited = await audit(p, candidate);
    expect(audited.code).toBe(0);
    expect(audited.json?.shallow).toBe(true);
    expect(audited.drift).toEqual([]);
    const gate = await packageGate(p, 'GOAL-2', candidate);
    expect(gate.violations).toEqual([]);
    expect(gate.code).toBe(0);
  }, 300_000);
});
