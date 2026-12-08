import { afterEach, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCli } from '../cli.js';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { jsonCodec } from '../domain/setup-codec.js';
import { ProjectJournal } from '../store/journal.js';

afterEach(() => {
  process.exitCode = undefined;
  cleanProjects();
});

it('stages and discards a candidate without activating the plan or changing the lock', async () => {
  const p = await lockedProject();
  const before = p.state();
  const path = join(p.dir, 'candidate.json');
  writeFileSync(path, JSON.stringify({ ...before.proposal!, version: 2 }));
  const out: string[] = [];
  const invoke = (...args: string[]) =>
    runCli(['--repo', p.dir, ...args], {
      home: p.home,
      codec: jsonCodec,
      gate: { artifactRoot: p.artifacts },
      write: text => out.push(text),
    });
  await invoke('lead', 'stage-how', p.goalId, '--file', path, '--commit', p.lockCommit, '--reason', 'pivot');
  const candidate = p.state().soloHowCandidate!;
  expect(candidate.candidateId).toMatch(/^[0-9a-f]{64}$/);
  expect(p.state().proposal).toEqual(before.proposal);
  expect(p.state().testLock).toEqual(before.testLock);
  expect(out.join('\n')).toMatch(/not activated/i);
  await invoke('lead', 'discard-how', p.goalId, '--candidate', candidate.candidateId);
  expect(p.state().soloHowCandidate).toBeUndefined();
  expect(p.state().testLock).toEqual(before.testLock);
}, 120_000);

it('recovers a staged weaker candidate after reopening and discards it by the displayed identity', async () => {
  const { mapFor } = await import('../app/test-lock.test-support.js');
  const p = await lockedProject();
  const before = p.state();
  const testCommit = p.commit(
    {
      'tests/acceptance/calc.t': 'case plus needs add\n',
      [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, ['tests.acceptance.calc::plus']),
    },
    'rename test',
  );
  const path = join(p.dir, 'candidate.json');
  writeFileSync(path, JSON.stringify({ ...before.proposal!, version: 2 }));
  const invoke = (output: string[], ...args: string[]) =>
    runCli(['--repo', p.dir, ...args], {
      home: p.home,
      codec: jsonCodec,
      gate: { artifactRoot: p.artifacts },
      write: text => output.push(text),
    });
  await invoke([], 'lead', 'stage-how', p.goalId, '--file', path, '--commit', testCommit, '--reason', 'rename');
  p.close();
  const out: string[] = [];
  await invoke(out, 'lead', 'show-how', p.goalId, '--json');
  const candidate: { candidateId: string; commit: string; weakened: string[]; unchecked: string[] } = JSON.parse(
    out.join('\n'),
  );
  expect(candidate.candidateId).toMatch(/^[0-9a-f]{64}$/);
  expect(candidate.commit).toBe(testCommit);
  expect(candidate.weakened.join(' ')).toMatch(/removed or renamed/);
  expect(candidate.unchecked).toContain('app');
  const text: string[] = [];
  await invoke(text, 'lead', 'show-how', p.goalId);
  expect(text.join('\n')).toContain(candidate.candidateId);
  expect(text.join('\n')).toMatch(/weakening:.*removed or renamed/i);
  expect(text.join('\n')).toMatch(/entry rules unchecked: app/i);
  expect(text.join('\n')).toMatch(/not activated/i);
  await invoke([], 'lead', 'discard-how', p.goalId, '--candidate', candidate.candidateId);
  const reopened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.proposal).toEqual(before.proposal);
    expect(reopened.journal.getGoal(p.goalId)?.testLock).toEqual(before.testLock);
  } finally {
    reopened.close();
  }
  const show: string[] = [];
  await invoke(show, 'lead', 'show-how', p.goalId, '--json');
  expect(JSON.parse(show.join('\n'))).toBeNull();
}, 120_000);

it('shows a candidate-specific agent approval without activating it', async () => {
  const { mapFor } = await import('../app/test-lock.test-support.js');
  const p = await lockedProject();
  const before = p.state();
  const commit = p.commit(
    {
      'tests/acceptance/calc.t': 'case plus needs add\n',
      [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, ['tests.acceptance.calc::plus']),
    },
    'rename',
  );
  const file = join(p.dir, 'candidate.json');
  writeFileSync(file, JSON.stringify({ ...before.proposal!, version: 2 }));
  const invoke = (out: string[], ...args: string[]) =>
    runCli(['--repo', p.dir, ...args], {
      home: p.home,
      codec: jsonCodec,
      gate: { artifactRoot: p.artifacts },
      write: line => out.push(line),
    });
  const staged: string[] = [];
  await invoke(staged, 'lead', 'stage-how', p.goalId, '--file', file, '--commit', commit, '--reason', 'rename');
  const id = p.state().soloHowCandidate!.candidateId;
  const approval: string[] = [];
  await invoke(
    approval,
    'exception',
    'approve',
    p.goalId,
    '--kind',
    'tests-weakened',
    '--ref',
    id,
    '--reason',
    'reviewed',
    '--by',
    'agent:lead',
  );
  expect(approval.join(' ')).toMatch(/lead activate-how/i);
  const shown: string[] = [];
  await invoke(shown, 'lead', 'show-how', p.goalId, '--json');
  expect(JSON.parse(shown.join('\n')).approval).toMatchObject({ candidateId: id, by: 'agent:lead' });
  expect(p.state().testLock).toEqual(before.testLock);
  expect(p.state().proposal).toEqual(before.proposal);
}, 120_000);

it('activates the exact staged candidate without changing Goal acceptance or budget', async () => {
  const p = await lockedProject();
  const before = p.state();
  const file = join(p.dir, 'candidate.json');
  writeFileSync(file, JSON.stringify({ ...before.proposal!, version: 2, paths: ['src/new.txt'] }));
  const invoke = (...args: string[]) =>
    runCli(['--repo', p.dir, ...args], {
      home: p.home,
      codec: jsonCodec,
      gate: { artifactRoot: p.artifacts },
      write: () => undefined,
    });
  await invoke('lead', 'stage-how', p.goalId, '--file', file, '--commit', p.lockCommit, '--reason', 'pivot');
  const id = p.state().soloHowCandidate!.candidateId;
  await invoke('lead', 'activate-how', p.goalId, '--candidate', id);
  expect(p.state().proposal?.version).toBe(2);
  expect(p.state().spec.acceptance).toEqual(before.spec.acceptance);
  expect(p.state().appetite).toEqual(before.appetite);
  expect(p.state().packages?.['WP-MAIN']?.status).toBe('pending');
}, 120_000);
