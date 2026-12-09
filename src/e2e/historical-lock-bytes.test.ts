import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ONE_TEST,
  PACKAGE_JSON,
  audit,
  branchCommit,
  closedThenLocked,
  lockGoal,
  packageGate,
  returns,
  sha256,
  skipMarker,
  startGoal,
  testFile,
  type Project,
} from './historical-lock.test-support.js';

/**
 * GOAL-HIST-001 AC-2: at an ancestor lock, any byte change or deletion of a locked test file or of a recorded
 * lock.infra file is a historical violation of the later Goal's candidate; a lock whose commit is not an ancestor of the
 * candidate gives no obligation; a manifest path is never protected. GOAL-1 (GOAL-A) locked tests/acceptance/one.test.cjs
 * (T) with run.cjs (I) recorded as test infrastructure; GOAL-2 (GOAL-B) is the later Goal.
 */
const dirs: string[] = [];
afterAll(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const INFRA = 'run.cjs';
const ORIGINAL = testFile('one returns exactly 1', 'one.cjs', 'assert.equal(value(),1);');

describe('historical lock bytes, changes that are violations', () => {
  let p: Project;
  let lockOne: string;
  let lockTwo: string;
  let infraHash: string;
  beforeAll(async () => {
    const history = await closedThenLocked(dirs);
    p = history.p;
    p.git('config', '--local', 'core.autocrlf', 'false');
    lockOne = history.one.lock;
    lockTwo = history.two.lock;
    infraHash = sha256(p.read(INFRA));
  }, 300_000);

  /** GOAL-2's delivery (two() implemented) plus `files`, gated on its package; the one violation it must have. */
  const expectViolation = async (
    branch: string,
    files: Record<string, string | null>,
    expected: { path: string; kind: string; hash: string; actual: string },
  ) => {
    const candidate = branchCommit(p, branch, lockTwo, { 'src/two.cjs': returns(4), ...files });
    // The working tree is not what is judged: the committed blob at the candidate is.
    p.git('checkout', '-q', 'main');
    const gate = await packageGate(p, 'GOAL-2', candidate);
    expect(gate.code).not.toBe(0);
    expect(gate.violations).toEqual([
      expect.objectContaining({
        kind: expected.kind,
        path: expected.path,
        originGoal: 'GOAL-1',
        lockCommit: lockOne,
        expected: expected.hash,
        actual: expected.actual,
      }),
    ]);
  };

  it('AC2 a whitespace only change to a locked test file is a violation', async () => {
    const changed = `${ORIGINAL}\n`;
    await expectViolation(
      'ws',
      { [ONE_TEST]: changed },
      { path: ONE_TEST, kind: 'modified', hash: sha256(ORIGINAL), actual: sha256(changed) },
    );
  }, 120_000);

  it('AC2 a line ending change to a locked test file is a violation', async () => {
    const changed = ORIGINAL.replaceAll('\n', '\r\n');
    await expectViolation(
      'crlf',
      { [ONE_TEST]: changed },
      { path: ONE_TEST, kind: 'modified', hash: sha256(ORIGINAL), actual: sha256(changed) },
    );
  }, 120_000);

  it('AC2 deleting a locked test file is a violation with new hash none', async () => {
    await expectViolation(
      'delete',
      { [ONE_TEST]: null },
      { path: ONE_TEST, kind: 'deleted', hash: sha256(ORIGINAL), actual: 'none' },
    );
  }, 120_000);

  it('AC2 renaming a test inside a locked file is a violation', async () => {
    const renamed = testFile('one returns one', 'one.cjs', 'assert.equal(value(),1);');
    await expectViolation(
      'rename',
      { [ONE_TEST]: renamed },
      { path: ONE_TEST, kind: 'modified', hash: sha256(ORIGINAL), actual: sha256(renamed) },
    );
  }, 120_000);

  it('AC2 adding a skip marker inside a locked file is a violation', async () => {
    const skipped = ORIGINAL.replace("test('one", `${skipMarker}('one`);
    expect(skipped).not.toBe(ORIGINAL);
    await expectViolation(
      'skip',
      { [ONE_TEST]: skipped },
      { path: ONE_TEST, kind: 'modified', hash: sha256(ORIGINAL), actual: sha256(skipped) },
    );
  }, 120_000);

  it('AC2 changing a recorded infra file is a violation naming the infra path', async () => {
    const changed = `${p.read(INFRA)}// adapter tweak\n`;
    await expectViolation(
      'infra',
      { [INFRA]: changed },
      { path: INFRA, kind: 'modified', hash: infraHash, actual: sha256(changed) },
    );
  }, 120_000);

  it('AC2 deleting a recorded infra file is a violation', async () => {
    await expectViolation(
      'infra-delete',
      { [INFRA]: null },
      { path: INFRA, kind: 'deleted', hash: infraHash, actual: 'none' },
    );
  }, 120_000);
});

describe('historical lock bytes, changes that are free', () => {
  let p: Project;
  let lockTwo: string;
  beforeAll(async () => {
    const history = await closedThenLocked(dirs);
    p = history.p;
    lockTwo = history.two.lock;
  }, 300_000);

  it('AC2 a lock on a branch that does not contain the candidate gives no obligation', async () => {
    // GOAL-3 locks its own file on a branch that is then abandoned; the candidate never contains that lock commit.
    p.git('checkout', '-q', '-B', 'abandoned', lockTwo);
    await startGoal(p, 'GOAL-3', { module: 'three.cjs', value: 3 });
    const three = await lockGoal(p, 'GOAL-3', {
      path: 'tests/acceptance/three.test.cjs',
      name: 'three returns exactly 3',
      module: 'three.cjs',
      expr: 'assert.equal(value(),3);',
    });
    // The candidate holds a file at the same path with other bytes; two() stays a stub so GOAL-2 is not verified.
    const candidate = branchCommit(p, 'not-abandoned', lockTwo, {
      [three.test]: testFile('three is a different test', 'one.cjs', 'assert.equal(value(),1);'),
    });
    const audited = await audit(p, candidate);
    expect(audited.code).toBe(0);
    expect(audited.drift).toEqual([]);
    expect(audited.unreachable).toEqual([]);
    const gate = await packageGate(p, 'GOAL-2', candidate);
    expect(gate.violations).toEqual([]);
  }, 180_000);

  it('AC2 a file no lock recorded is free to change even under the tests paths and a new file is free', async () => {
    const candidate = branchCommit(p, 'free', lockTwo, {
      'tests/unit/smoke.test.cjs':
        "const {test}=require('node:test');const assert=require('node:assert/strict');test('smoke',()=>assert.equal(2,2));\n",
      'tests/acceptance/extra.test.cjs': testFile('extra one', 'one.cjs', 'assert.equal(value(),1);'),
      'src/one.cjs': returns(1),
    });
    const audited = await audit(p, candidate);
    expect(audited.code).toBe(0);
    expect(audited.drift).toEqual([]);
    const gate = await packageGate(p, 'GOAL-2', candidate);
    expect(gate.violations).toEqual([]);
  }, 180_000);

  it('AC2 the committed blob is judged and not the working tree', async () => {
    const clean = branchCommit(p, 'clean', lockTwo, { 'src/one.cjs': returns(1) });
    // An uncommitted edit of the locked file is not part of the candidate.
    writeFileSync(join(p.dir, ONE_TEST), `${ORIGINAL}// uncommitted\n`);
    const audited = await audit(p, clean);
    p.git('checkout', '-q', '--', ONE_TEST);
    expect(audited.code).toBe(0);
    expect(audited.drift).toEqual([]);
  }, 120_000);
});

describe('historical lock bytes, manifests', () => {
  it('AC2 a manifest path recorded as infra is never protected', async () => {
    // package.json is listed in the setup's manifests and, here, also recorded in lock.infra.
    const { p, two } = await closedThenLocked(dirs, { infra: ['run.cjs', 'package.json'] });
    const bumped = PACKAGE_JSON.replace('"version":"1.0.0"', '"version":"1.0.1"');
    const candidate = branchCommit(p, 'bump', two.lock, { 'package.json': bumped, 'src/two.cjs': returns(4) });
    const audited = await audit(p, candidate);
    expect(audited.code).toBe(0);
    expect(audited.drift).toEqual([]);
    const gate = await packageGate(p, 'GOAL-2', candidate);
    expect(gate.violations).toEqual([]);
  }, 300_000);
});
