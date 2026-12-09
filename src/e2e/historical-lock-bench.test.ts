import { afterEach, expect, it, vi } from 'vitest';
import { rmSync } from 'node:fs';
import { audit, packageGate, processCounter } from './historical-lock.test-support.js';
import { makeHistory, withoutOrigins } from './historical-lock-fixture.test-support.js';

const dirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('AC8 audits one and ten ancestor locks with batched Git reads and reports unique files and bytes', async () => {
  const one = makeHistory(dirs, 1, false);
  const shared = makeHistory(dirs, 10, false);
  const distinct = makeHistory(dirs, 10, true);
  const oneCounter = processCounter(one.p, ['git']);
  const sharedCounter = processCounter(shared.p, ['git']);
  const distinctCounter = processCounter(distinct.p, ['git']);
  const start = performance.now();
  const a = await oneCounter.around(() => audit(one.p, one.candidate));
  const b = await sharedCounter.around(() => audit(shared.p, shared.candidate));
  const c = await distinctCounter.around(() => audit(distinct.p, distinct.candidate));
  expect(a.result.code).toBe(0);
  expect(b.result.code).toBe(0);
  expect(c.result.code).toBe(0);
  expect(a.result.json?.uniqueFiles).toBe(3); // two locked tests and run.cjs
  expect(b.result.json?.uniqueFiles).toBe(3);
  expect(c.result.json?.uniqueFiles).toBe(12); // eleven tests and shared run.cjs
  expect(a.result.json?.uniqueBytes).toBeGreaterThan(0);
  expect(b.result.json?.uniqueBytes).toBe(a.result.json?.uniqueBytes);
  expect(c.result.json?.uniqueBytes).toBeGreaterThan(b.result.json?.uniqueBytes as number);
  expect(a.counts.git).toBeGreaterThan(0);
  expect(b.counts.git).toBe(a.counts.git);
  expect(c.counts.git).toBeLessThan(10);
  expect(performance.now() - start).toBeLessThan(10_000);
}, 10_000);

it('AC8 a package gate executes the same test tools with and without historical locks', async () => {
  // GOAL-2 was selected at 15:55:17 UTC on December 8 with a 600-minute budget.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T16:00:00.000Z') });
  const withHistory = makeHistory(dirs, 1, false);
  const withoutHistory = makeHistory(dirs, 1, false);
  withoutOrigins(withoutHistory.p);
  // Same test tools and files on both sides; each runs in its runner's process, which keeps Windows spawns in bound.
  const withCounter = processCounter(withHistory.p, ['node'], { inProcessTests: true });
  const withoutCounter = processCounter(withoutHistory.p, ['node'], { inProcessTests: true });
  const start = performance.now();
  const a = await withCounter.around(() => packageGate(withHistory.p, 'GOAL-2', withHistory.candidate));
  const b = await withoutCounter.around(() => packageGate(withoutHistory.p, 'GOAL-2', withoutHistory.candidate));
  expect(a.result.code).toBe(0);
  expect(b.result.code).toBe(0);
  expect(a.counts.node).toBeGreaterThan(0);
  expect(a.counts.node).toBe(b.counts.node);
  expect(a.result.violations).toEqual([]);
  expect(b.result.violations).toEqual([]);
  expect(performance.now() - start).toBeLessThan(10_000);
}, 10_000);
