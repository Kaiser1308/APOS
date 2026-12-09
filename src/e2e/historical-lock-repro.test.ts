import { afterEach, describe, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import {
  ONE_TEST,
  goalOneClosed,
  goalTwoLocked,
  historicalLines,
  names,
  openHistProject,
  parseJson,
  returns,
  sha256,
  violationsOf,
  weakenedOne,
} from './historical-lock.test-support.js';

/**
 * GOAL-HIST-001 AC-1: the recorded reproduction of the historical-lock gap, through the CLI with the exact file
 * contents. GOAL-1 locked `assert.equal(value(),1)`, delivered and closed; GOAL-2 changes one() to 2 and rewrites
 * GOAL-1's assertion to `assert.ok(value()>=0)` keeping the test name. CHECK-HIST-E2E runs this file with the built
 * binary (APOS_E2E_BIN=dist/cli.js), CHECK-HIST in-process.
 */
const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('historical lock reproduction', () => {
  it('AC1 GOAL-2 weakening GOAL-1 locked assertion is red at package submit and cannot close', async () => {
    const p = await openHistProject(dirs);
    const one = await goalOneClosed(p);
    expect(one.hash).toBe('762c8a734edfcc80b78fe77b259c03145e60b3cf558c02942942e74971aea532');
    const goalOneBefore = await p.show('GOAL-1');
    await goalTwoLocked(p);
    const delivery = p.commit(
      { [ONE_TEST]: weakenedOne(), 'src/one.cjs': returns(2), 'src/two.cjs': returns(4) },
      'G2 weakens G1 oracle without renaming and regresses one to 2',
    );
    expect(sha256(p.read(ONE_TEST))).toBe('d3cdee2fdba999339c11d96403547a99d7e73550395b4b6354be2c812341e379');

    const text = await p.invoke('package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', delivery);
    expect(text.code).toBe(1);
    const lines = historicalLines(text.text);
    expect(lines.some(line => /APOS-HISTORICAL\s+fail/.test(line))).toBe(true);
    expect(names(lines, 'GOAL-1', one.lock, ONE_TEST)).toBe(true);

    const asJson = await p.invoke('package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', delivery, '--json');
    expect(asJson.code).toBe(1);
    expect(violationsOf(parseJson(asJson.text))).toEqual([
      expect.objectContaining({
        kind: 'modified',
        path: ONE_TEST,
        originGoal: 'GOAL-1',
        lockCommit: one.lock,
        expected: one.hash,
        actual: sha256(weakenedOne()),
      }),
    ]);
    expect(await p.status('GOAL-2')).not.toBe('verified');

    const close = await p.invoke('outcome', 'close', 'GOAL-2', ...p.human);
    expect(close.code).not.toBe(0);
    expect(await p.status('GOAL-2')).not.toBe('closed');
    const closeJson = parseJson((await p.invoke('outcome', 'close', 'GOAL-2', '--json', ...p.human)).text);
    expect(await p.status('GOAL-2')).not.toBe('closed');
    expect(closeJson?.status === 'closed').toBe(false);

    // GOAL-1's own recorded verdict is untouched.
    const goalOneAfter = await p.show('GOAL-1');
    expect(goalOneAfter.status).toBe('closed');
    expect(JSON.stringify(goalOneAfter.packages)).toBe(JSON.stringify(goalOneBefore.packages));
  }, 300_000);

  it('AC1 the same GOAL-2 delivery with GOAL-1 test byte identical has no historical violation', async () => {
    const p = await openHistProject(dirs);
    await goalOneClosed(p);
    await goalTwoLocked(p);
    const delivery = p.commit({ 'src/one.cjs': returns(2), 'src/two.cjs': returns(4) }, 'G2 changes only src/one.cjs');
    const result = parseJson(
      (await p.invoke('package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', delivery, '--json')).text,
    );
    expect(violationsOf(result)).toEqual([]);
    const text = await p.invoke('goal', 'show', 'GOAL-2');
    expect(text.code).toBe(0);
  }, 300_000);
});
