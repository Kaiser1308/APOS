import { afterEach, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { legacyFixture } from './historical-lock-fixture.test-support.js';
import { audit, ONE_TEST, sha256, snapshot } from './historical-lock.test-support.js';

const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('reports the committed byte drift without changing the journal or trusting the worktree', async () => {
  const { p, meta } = legacyFixture(dirs);
  const original = p.read(ONE_TEST);
  const changed = `${original}\n// changed\n`;
  const commit = p.commit({ [ONE_TEST]: changed }, 'change locked test');
  const before = snapshot(p);
  const result = await audit(p, commit);
  expect(result.code).toBe(1);
  expect(result.drift).toEqual([
    {
      path: ONE_TEST,
      originGoal: 'GOAL-1',
      lockCommit: meta.one.lock,
      expected: sha256(original),
      actual: sha256(changed),
    },
  ]);
  expect(snapshot(p)).toEqual(before);
});
