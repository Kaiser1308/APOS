import { afterEach, expect, it, vi } from 'vitest';
import { rmSync } from 'node:fs';
import { legacyFixture, makeHistory, withoutOrigins } from './historical-lock-fixture.test-support.js';
import { audit, ONE_TEST, packageGate, processCounter, sha256, snapshot } from './historical-lock.test-support.js';
import { ProjectJournal } from '../store/journal.js';
import { newEvent } from '../app/events.js';

const dirs: string[] = [];
afterEach(() => {
  vi.useRealTimers();
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('preserves the number of tool runs with historical locks while the captured Goal is within its budget', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-08T16:00:00.000Z') });
  const withHistory = makeHistory(dirs, 1, false);
  const withoutHistory = makeHistory(dirs, 1, false);
  withoutOrigins(withoutHistory.p);
  const a = await processCounter(withHistory.p, ['node']).around(() =>
    packageGate(withHistory.p, 'GOAL-2', withHistory.candidate),
  );
  const b = await processCounter(withoutHistory.p, ['node']).around(() =>
    packageGate(withoutHistory.p, 'GOAL-2', withoutHistory.candidate),
  );
  expect(a.result.code).toBe(0);
  expect(b.result.code).toBe(0);
  expect(a.counts.node).toBeGreaterThan(0);
  expect(a.counts.node).toBe(b.counts.node);
});

it('rejects a historical receipt when another Goal changes before append', () => {
  const { p } = legacyFixture(dirs);
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    const digest = opened.journal.historicalDigest('GOAL-1');
    const appetite = opened.journal.getGoal('GOAL-2')!.appetite!;
    opened.journal.append(
      newEvent('GOAL-2', 'appetite-set', {
        appetite: { ...appetite, maxWallMinutes: appetite.maxWallMinutes + 1 },
        reason: 'fixture',
      }),
    );
    expect(() =>
      opened.journal.append(newEvent('GOAL-1', 'tests-locked', { expectedHistoricalDigest: digest })),
    ).toThrow(/Historical Goal or setup history changed/);
    const currentDigest = opened.journal.historicalDigest('GOAL-1');
    expect(() =>
      opened.journal.append(
        newEvent('GOAL-1', 'tests-locked', {
          expectedHistoricalDigest: currentDigest,
          expectedHistoricalCommit: 'a'.repeat(40),
          commit: 'b'.repeat(40),
        }),
      ),
    ).toThrow(/Historical receipt candidate changed/);
  } finally {
    opened.close();
  }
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
