import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ONE_TEST,
  audit,
  authorize,
  branchCommit,
  goalTwoLocked,
  lockGoal,
  openHistProject,
  packageGate,
  returns,
  sha256,
  startGoal,
  testFile,
} from './historical-lock.test-support.js';

/**
 * GOAL-HIST-001 AC-4: within one Goal's revisionOf lineage the latest revision that is an ancestor of the candidate
 * decides the protected bytes; two Goals whose ancestor locks disagree on a path fail closed ("conflicting historical
 * hashes") until there is one Human authorization per conflicting origin lock, each at the same candidate commit.
 */
const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const T1 = testFile('one returns exactly 1', 'one.cjs', 'assert.equal(value(),1);');
const T2 = `${T1}// revision 2\n`;
const T3 = `${T1}// revision 3\n`;

describe('historical lock lineage', () => {
  it('AC4 the latest ancestor revision of a lineage decides and superseded revisions do not bind', async () => {
    const p = await openHistProject(dirs);
    await startGoal(p, 'GOAL-1', { module: 'one.cjs', value: 1 });
    const l1 = await lockGoal(p, 'GOAL-1', {
      path: ONE_TEST,
      name: 'one returns exactly 1',
      module: 'one.cjs',
      expr: 'assert.equal(value(),1);',
    });
    expect(sha256(p.read(ONE_TEST))).toBe(sha256(T1));
    const l2 = p.commit({ [ONE_TEST]: T2 }, 'GOAL-1 revision 2');
    await p.must('tests', 'revise', 'GOAL-1', '--commit', l2, '--reason', 'revision 2 of the oracle');
    const l3 = p.commit({ [ONE_TEST]: T3 }, 'GOAL-1 revision 3');
    await p.must('tests', 'revise', 'GOAL-1', '--commit', l3, '--reason', 'revision 3 of the oracle');

    // A later Goal on top of L3: L1 and L2 bytes differ from HEAD, L3 matches it.
    const two = await goalTwoLocked(p);
    const head = await audit(p, two.lock);
    expect(head.code).toBe(0);
    expect(head.drift).toEqual([]);
    expect(head.conflicts).toEqual([]);
    const gate = await packageGate(p, 'GOAL-2', branchCommit(p, 'goal-2', two.lock, { 'src/two.cjs': returns(4) }));
    expect(gate.violations).toEqual([]);

    // A candidate that holds L1 but not L2 or L3 is compared with L1's bytes.
    const onlyL1 = branchCommit(p, 'only-l1', l1.lock, { [ONE_TEST]: T3 });
    const drifted = await audit(p, onlyL1);
    expect(drifted.code).toBe(1);
    expect(drifted.drift).toEqual([
      expect.objectContaining({
        path: ONE_TEST,
        originGoal: 'GOAL-1',
        lockCommit: l1.lock,
        expected: sha256(T1),
        actual: sha256(T3),
      }),
    ]);
    const sameAsL1 = branchCommit(p, 'same-as-l1', l1.lock, { 'README.md': 'unrelated\n' });
    const clean = await audit(p, sameAsL1);
    expect(clean.code).toBe(0);
    expect(clean.drift).toEqual([]);
    // A candidate that holds L2 but not L3 is compared with L2's bytes.
    const onlyL2 = branchCommit(p, 'only-l2', l2, { [ONE_TEST]: T3 });
    const second = await audit(p, onlyL2);
    expect(second.drift).toEqual([
      expect.objectContaining({ path: ONE_TEST, lockCommit: l2, expected: sha256(T2), actual: sha256(T3) }),
    ]);
  }, 300_000);
});

describe('historical lock conflicts', () => {
  it('AC4 conflicting hashes fail closed and pass only with one authorization per origin lock at the same commit', async () => {
    const p = await openHistProject(dirs);
    const two = await goalTwoLocked(p);
    const P = 'tests/acceptance/p.test.cjs';
    const byA = testFile('p by a', 'pa.cjs', 'assert.equal(value(),5);');
    const byC = testFile('p by c', 'pc.cjs', 'assert.equal(value(),6);');

    // GOAL-1 (GOAL-A) and GOAL-3 (GOAL-C) each lock P on their own branch, with different bytes.
    p.git('checkout', '-q', '-B', 'goal-a', two.lock);
    await startGoal(p, 'GOAL-1', { module: 'pa.cjs', value: 5 });
    const a = await lockGoal(p, 'GOAL-1', {
      path: P,
      name: 'p by a',
      module: 'pa.cjs',
      expr: 'assert.equal(value(),5);',
    });
    p.git('checkout', '-q', '-B', 'goal-c', two.lock);
    await startGoal(p, 'GOAL-3', { module: 'pc.cjs', value: 6 });
    const c = await lockGoal(p, 'GOAL-3', {
      path: P,
      name: 'p by c',
      module: 'pc.cjs',
      expr: 'assert.equal(value(),6);',
    });
    expect(a.hash).toBe(sha256(byA));
    expect(c.hash).toBe(sha256(byC));

    // GOAL-2's candidate C merges both: P holds both tests (a third hash), both locks are ancestors.
    p.git('checkout', '-q', '-B', 'goal-2', 'goal-a');
    // Both branches add P: an add/add conflict the merge leaves for us to resolve.
    spawnSync('git', ['-C', p.dir, 'merge', '-q', '--no-commit', 'goal-c'], { stdio: 'ignore' });
    const merged = `${byA}${byC.split('\n')[1]}\n`;
    writeFileSync(join(p.dir, P), merged);
    writeFileSync(join(p.dir, 'src/two.cjs'), returns(4));
    p.git('add', '-A');
    p.git('commit', '-q', '-m', 'merge goal-a and goal-c');
    const candidate = p.head();
    const h3 = sha256(merged);

    const conflict = (sources: string[]) =>
      expect.objectContaining({
        kind: 'conflict',
        path: P,
        sources: expect.arrayContaining(
          sources.map(lock =>
            expect.objectContaining({
              lockCommit: lock,
              originGoal: lock === a.lock ? 'GOAL-1' : 'GOAL-3',
              hash: lock === a.lock ? a.hash : c.hash,
            }),
          ),
        ),
      });
    const first = await packageGate(p, 'GOAL-2', candidate);
    expect(first.code).not.toBe(0);
    expect(first.violations).toEqual([conflict([a.lock, c.lock])]);
    const text = await p.invoke('package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', candidate);
    expect(text.text.includes('conflicting historical hashes')).toBe(true);
    const audited = await audit(p, candidate);
    expect(audited.code).toBe(1);
    expect(audited.conflicts).toEqual([
      expect.objectContaining({
        path: P,
        sources: expect.arrayContaining([
          expect.objectContaining({ originGoal: 'GOAL-1', lockCommit: a.lock, hash: a.hash }),
          expect.objectContaining({ originGoal: 'GOAL-3', lockCommit: c.lock, hash: c.hash }),
        ]),
      }),
    ]);

    // One authorization, for GOAL-A's lock only: still red, and GOAL-C's lock is named.
    const forA = { goal: 'GOAL-2', origin: 'GOAL-1', lock: a.lock, path: P, old: a.hash, new: h3 };
    const forC = { goal: 'GOAL-2', origin: 'GOAL-3', lock: c.lock, path: P, old: c.hash, new: h3 };
    expect((await authorize(p, { ...forA, commit: candidate })).code).toBe(0);
    const half = await packageGate(p, 'GOAL-2', candidate);
    expect(half.code).not.toBe(0);
    expect(half.violations?.length).toBeGreaterThan(0);
    expect(JSON.stringify(half.violations).includes(c.lock)).toBe(true);

    // Authorizations naming different commits do not resolve it.
    const other = p.commit({}, 'same bytes, another commit');
    expect((await authorize(p, { ...forC, commit: other })).code).toBe(0);
    const apart = await packageGate(p, 'GOAL-2', other);
    expect(apart.code).not.toBe(0);
    expect(JSON.stringify(apart.violations ?? 'missing').includes(P)).toBe(true);

    // One per conflicting origin lock, both at C: P passes at C.
    expect((await authorize(p, { ...forC, commit: candidate })).code).toBe(0);
    const resolved = await packageGate(p, 'GOAL-2', candidate);
    expect(resolved.violations).toEqual([]);
  }, 300_000);
});
