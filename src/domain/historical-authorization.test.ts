import { expect, it } from 'vitest';
import { compareHistorical } from './historical-lock.js';
import { resolveHistoricalAuthorizations, type OwnedAuthorization } from './historical-authorization.js';

it('fails closed when two used decisions carry different bytes from the same historical baseline', () => {
  const origin = 'a'.repeat(40);
  const base = '1'.repeat(64);
  const one = '2'.repeat(64);
  const two = '3'.repeat(64);
  const decision = (id: string, commit: string, next: string): OwnedAuthorization => ({
    id,
    consumerGoal: `GOAL-${id}`,
    originGoal: 'GOAL-A',
    lockCommit: origin,
    path: 'test.txt',
    old: base,
    new: next,
    commit,
    goalVersion: 1,
    reason: 'fixture',
    by: 'human',
    used: true,
    active: true,
  });
  const a = 'b'.repeat(40);
  const b = 'c'.repeat(40);
  const result = resolveHistoricalAuthorizations({
    paths: new Map([['test.txt', [{ originGoal: 'GOAL-A', lockCommit: origin, hash: base }]]]),
    actual: new Map([['test.txt', one]]),
    ancestors: new Set([b, a, origin]),
    authorizations: [decision('B', b, two), decision('A', a, one)],
    commit: b,
  });
  expect(compareHistorical(result.paths, new Map([['test.txt', one]])).conflicts).toEqual([
    expect.objectContaining({
      path: 'test.txt',
      sources: expect.arrayContaining([expect.objectContaining({ hash: one }), expect.objectContaining({ hash: two })]),
    }),
  ]);
});
