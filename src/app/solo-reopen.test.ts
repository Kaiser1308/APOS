import { afterEach, beforeAll, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { cleanProjects, lockedProject } from './test-lock.test-support.js';
import { newEvent } from './events.js';
import { sourceDigest } from '../domain/gate.js';
import { ProjectJournal } from '../store/journal.js';
import { MergeService } from './merge.js';

beforeAll(
  () => execFileSync(process.execPath, [resolve('node_modules', 'typescript', 'bin', 'tsc'), '-p', '.']),
  180_000,
);
afterEach(cleanProjects);

async function verified() {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'delivery');
  expect((await p.submit(commit)).result).toBe('green');
  expect(p.state().status).toBe('verified');
  return p;
}
const digest = (p: Awaited<ReturnType<typeof verified>>) =>
  sourceDigest(JSON.stringify(p.journal.events(p.goalId).map(e => e.id)));
const reopen = (p: Awaited<ReturnType<typeof verified>>, head = digest(p)) =>
  newEvent(p.goalId, 'solo-execution-reopened', { confirmation: { by: 'human' }, expectedGoalEventsDigest: head });

it('reopens a verified Solo with its lock, contract and budget intact, invalidates gate, and replays', async () => {
  const p = await verified();
  const before = p.state();
  p.journal.append(reopen(p));
  const after = p.state();
  expect(after.status).toBe('executing');
  expect(after.spec).toEqual(before.spec);
  expect(after.testLock).toEqual(before.testLock);
  expect(after.appetite).toEqual(before.appetite);
  expect(after.reviewTests).toEqual(before.reviewTests);
  expect(after.packages?.['WP-MAIN']).toMatchObject({
    status: 'pending',
    attempts: before.packages!['WP-MAIN']!.attempts,
  });
  expect(after.gate).toBeUndefined();
  expect(after.verifiedCommit).toBeUndefined();
  expect(after.evidence).toEqual([]);
  p.close();
  const reopened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(reopened.journal.getGoal(p.goalId)).toEqual(after);
  } finally {
    reopened.close();
  }
}, 120_000);

it('refuses stale reopen and refuses an authorization created from a verified snapshot after reopen', async () => {
  const p = await verified();
  const stale = reopen(p);
  p.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'race' }));
  expect(() => p.journal.append(stale)).toThrow(/history changed/i);
  const original = p.journal.append.bind(p.journal);
  const service = new MergeService({
    ...p.journal,
    getGoal: p.journal.getGoal.bind(p.journal),
    events: p.journal.events.bind(p.journal),
    listGoals: p.journal.listGoals.bind(p.journal),
    append: event => {
      p.journal.append(reopen(p));
      original(event);
    },
  });
  expect(() => service.authorize(p.goalId, 'main', 'human')).toThrow();
  expect(p.state().mergeAuthorization).toBeUndefined();
}, 120_000);

it('refuses reopen after merge authorization', async () => {
  const p = await verified();
  new MergeService(p.journal).authorize(p.goalId, 'main', 'human');
  const before = p.state();
  expect(() => p.journal.append(reopen(p))).toThrow(/merge|authorization/i);
  expect(p.state()).toEqual(before);
}, 120_000);

it('requires Human confirmation and protects the history observed before confirmation', async () => {
  const p = await verified();
  const { runCli } = await import('../cli.js');
  const invoke = (io: { isTTY: boolean; prompt: () => Promise<string> }) =>
    runCli(['--repo', p.dir, 'outcome', 'reopen', p.goalId], { home: p.home, write: () => undefined, io });
  await expect(invoke({ isTTY: false, prompt: async () => '' })).rejects.toThrow(/Human decision/);
  await expect(
    invoke({
      isTTY: true,
      prompt: async () => {
        p.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'during confirmation' }));
        return p.goalId;
      },
    }),
  ).rejects.toThrow(/history changed/i);
  expect(p.state().status).toBe('verified');
  await invoke({ isTTY: true, prompt: async () => p.goalId });
  expect(p.state().status).toBe('executing');
  expect(p.journal.events(p.goalId).at(-1)?.data).toMatchObject({ confirmation: { by: 'human' } });
}, 120_000);

it('refuses pending revisions, candidates, and recorded merges', async () => {
  const p = await verified();
  const { applyEvent } = await import('../domain/transitions.js');
  const state = p.state();
  const event = reopen(p);
  expect(() =>
    applyEvent({ ...state, pendingRevision: {} as NonNullable<typeof state.pendingRevision> }, event),
  ).toThrow(/pending/i);
  expect(() =>
    applyEvent({ ...state, soloHowCandidate: {} as NonNullable<typeof state.soloHowCandidate> }, event),
  ).toThrow(/pending/i);
  expect(() =>
    applyEvent({ ...state, merge: { sourceRef: 'a', targetBranch: 'main', mergeCommit: 'b' } }, event),
  ).toThrow(/merge/i);
}, 120_000);

it('refuses stale merge authorization even after reopening and verifying the same commit again', async () => {
  const p = await verified();
  const before = p.state();
  const head = digest(p);
  const stale = newEvent(p.goalId, 'merge-authorized', {
    goalId: p.goalId,
    goalVersion: before.spec.version,
    integrationCommit: before.gate!.deliveryCommit,
    targetBranch: 'main',
    scope: 'goal',
    once: true,
    by: 'human',
    expectedGoalEventsDigest: head,
  });
  p.journal.append(reopen(p));
  expect((await p.submit(before.verifiedCommit!)).result).toBe('green');
  expect(p.state().status).toBe('verified');
  expect(() => p.journal.append(stale)).toThrow(/history changed/i);
  expect(p.state().mergeAuthorization).toBeUndefined();
}, 120_000);

it('does not authorize a merge for a close-stage report from before reopen', async () => {
  const p = await verified();
  const before = p.state();
  p.journal.append(reopen(p));
  expect((await p.submit(before.verifiedCommit!)).result).toBe('green');
  expect(() => new MergeService(p.journal).authorize(p.goalId, 'main', 'human', 'old-close-gate')).toThrow(
    /close.*gate/i,
  );
  expect(p.state().mergeAuthorization).toBeUndefined();
}, 120_000);

it('refuses to run a close gate after the confirmed Goal history changed', async () => {
  const p = await verified();
  const confirmed = digest(p);
  p.journal.append(reopen(p));
  expect(() => p.gate.runClose(p.goalId, p.dir, confirmed)).toThrow(/history changed/i);
}, 120_000);
