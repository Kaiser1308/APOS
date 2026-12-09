import { afterEach, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import {
  ONE_TEST,
  audit,
  authorize,
  branchCommit,
  openHistProject,
  startGoal,
  approveSetup,
  goalOneClosed,
  selectAndPlan,
  packageGate,
  returns,
  sha256,
  weakenedOne,
} from './historical-lock.test-support.js';

const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('keeps a retired path protected as none and refuses old none when restoring it', async () => {
  const p = await openHistProject(dirs, {}, false);
  const options = { module: 'two.cjs', value: 4, noSetup: true };
  await startGoal(p, 'GOAL-2', { ...options, approveOnly: true });
  await approveSetup(p);
  const one = await goalOneClosed(p);
  await selectAndPlan(p, 'GOAL-2', options);
  const deletion = branchCommit(p, 'retire', p.head(), { [ONE_TEST]: null, 'src/two.cjs': returns(4) });
  p.git('checkout', '-q', 'main');
  const fields = {
    goal: 'GOAL-2',
    origin: 'GOAL-1',
    lock: one.lock,
    path: ONE_TEST,
    old: one.hash,
    new: 'none',
    commit: deletion,
  };
  expect((await authorize(p, fields)).code).toBe(0);
  const gate = await packageGate(p, 'GOAL-2', deletion);
  expect(gate.code, JSON.stringify(gate)).toBe(0);
  const restored = branchCommit(p, 'restore-retired', deletion, { [ONE_TEST]: weakenedOne() });
  const result = await audit(p, restored);
  expect(result.code).toBe(1);
  expect(result.drift).toEqual([
    expect.objectContaining({ path: ONE_TEST, expected: 'none', actual: sha256(weakenedOne()) }),
  ]);
  expect((await authorize(p, { ...fields, old: 'none', new: sha256(weakenedOne()), commit: restored })).code).not.toBe(
    0,
  );
}, 300_000);
