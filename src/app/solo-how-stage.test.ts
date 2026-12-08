import { afterEach, expect, it, vi } from 'vitest';
import { cleanProjects, lockedProject, mapFor } from './test-lock.test-support.js';
import { SoloHowStage } from './solo-how-stage.js';
import { ExceptionService } from './exceptions.js';
import { soloHowCandidateId } from '../domain/solo-how-stage.js';
import { newEvent } from './events.js';
import { ProjectJournal } from '../store/journal.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanProjects();
});

it('persists a candidate without changing the active plan or lock and replays it', async () => {
  const p = await lockedProject();
  const before = p.state();
  const proposal = { ...before.proposal!, version: 2, paths: ['src/new.txt'] };
  const service = new SoloHowStage(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup });
  const result = service.stage(p.goalId, proposal, p.lockCommit, 'pivot', 'lead');
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error('candidate was refused');
  expect(result.candidateId).toBe(p.state().soloHowCandidate?.candidateId);
  expect(p.state().proposal).toEqual(before.proposal);
  expect(p.state().testLock).toEqual(before.testLock);
  expect(p.state().soloHowCandidate).toMatchObject({ proposal, commit: p.lockCommit, reason: 'pivot', by: 'lead' });
  const staged = p.state().soloHowCandidate;
  expect(staged?.candidateId).toMatch(/^[0-9a-f]{64}$/);
  expect(staged?.inspection.map).toEqual(before.testLock?.map);
  expect(staged?.inspection.files).toEqual(before.testLock?.files);
  p.close();
  const reopened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.soloHowCandidate).toEqual(staged);
  } finally {
    reopened.close();
  }
}, 120_000);

it('refuses to persist a candidate if Goal history changes after inspection', async () => {
  const p = await lockedProject();
  const proposal = { ...p.state().proposal!, version: 2 };
  const append = p.journal.append.bind(p.journal);
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  vi.spyOn(p.journal, 'append').mockImplementation(event => {
    if (event.type === 'solo-how-candidate')
      other.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'race' }));
    append(event);
  });
  expect(() =>
    new SoloHowStage(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).stage(
      p.goalId,
      proposal,
      p.lockCommit,
      'pivot',
      'lead',
    ),
  ).toThrow(/history changed/i);
  expect(p.state().soloHowCandidate).toBeUndefined();
  expect(p.state().testLock?.commit).toBe(p.lockCommit);
  other.close();
}, 120_000);

it('binds the candidate identity to HOW and inspected results for the same test commit', async () => {
  const p = await lockedProject();
  const before = p.state();
  const candidate = { ...before.proposal!, version: 2 };
  new SoloHowStage(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).stage(
    p.goalId,
    candidate,
    p.lockCommit,
    'pivot',
    'lead',
  );
  const staged = p.state().soloHowCandidate!;
  const changed = { ...staged, weakened: ['changed finding'] };
  expect(soloHowCandidateId(before, changed)).not.toBe(staged.candidateId);
  expect(soloHowCandidateId(before, { ...staged, proposal: { ...staged.proposal, paths: ['other/**'] } })).not.toBe(
    staged.candidateId,
  );
}, 120_000);

it('discards only the named candidate without touching the lock or proposal', async () => {
  const p = await lockedProject();
  const before = p.state();
  const stage = new SoloHowStage(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup });
  stage.stage(p.goalId, { ...before.proposal!, version: 2 }, p.lockCommit, 'pivot', 'lead');
  const candidate = p.state().soloHowCandidate!;
  expect(() => stage.discard(p.goalId, 'f'.repeat(64), 'lead')).toThrow(/candidate/i);
  expect(p.state().soloHowCandidate).toEqual(candidate);
  stage.discard(p.goalId, candidate.candidateId, 'lead');
  expect(p.state().soloHowCandidate).toBeUndefined();
  expect(p.state().proposal).toEqual(before.proposal);
  expect(p.state().testLock).toEqual(before.testLock);
}, 120_000);

it('stages weaker tests without authorizing them or changing the active lock', async () => {
  const p = await lockedProject();
  const commit = p.commit(
    {
      'tests/acceptance/calc.t': 'case plus needs add\n',
      [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, ['tests.acceptance.calc::plus']),
    },
    'rename test',
  );
  const before = p.state();
  const outcome = new SoloHowStage(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).stage(
    p.goalId,
    { ...before.proposal!, version: 2 },
    commit,
    'rename',
    'lead',
  );
  expect(outcome.ok).toBe(true);
  expect(p.state().soloHowCandidate?.weakened.join(' ')).toMatch(/removed or renamed/);
  expect(p.state().testLock).toEqual(before.testLock);
  expect(() =>
    new ExceptionService(p.journal).approve(p.goalId, {
      kind: 'tests-weakened',
      ref: commit,
      reason: 'r',
      by: 'agent:lead',
    }),
  ).toThrow(/there is none/);
}, 120_000);

it('refuses to stage after a Goal has been verified', async () => {
  const p = await lockedProject();
  const candidate = { ...p.state().proposal!, version: 2 };
  const delivery = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  expect((await p.submit(delivery)).result).toBe('green');
  const before = p.journal.events(p.goalId);
  expect(() =>
    new SoloHowStage(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).stage(
      p.goalId,
      candidate,
      p.lockCommit,
      'pivot',
      'lead',
    ),
  ).toThrow(/executing Solo/);
  expect(p.journal.events(p.goalId)).toEqual(before);
}, 120_000);
