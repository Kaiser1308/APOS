import { afterEach, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { audit, goalOneClosed, openHistProject, processCounter } from './historical-lock.test-support.js';

const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('AC8 audit reports unique protected files and bytes using fewer than ten Git processes', async () => {
  const p = await openHistProject(dirs);
  await goalOneClosed(p);
  const measured = await processCounter(p, ['git']).around(() => audit(p));
  expect(measured.result.code).toBe(0);
  expect(measured.result.json?.uniqueFiles).toBeGreaterThan(0);
  expect(measured.result.json?.uniqueBytes).toBeGreaterThan(0);
  expect(measured.counts.git).toBeLessThan(10);
}, 300_000);
