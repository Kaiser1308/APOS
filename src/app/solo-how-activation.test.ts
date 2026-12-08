import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanProjects, lockedProject, mapFor, setupDocument } from './test-lock.test-support.js';
import { SoloHowStage } from './solo-how-stage.js';
import { SoloHowPreview } from './solo-how-preview.js';
import { SoloHowActivation } from './solo-how-activation.js';
import { ExceptionService } from './exceptions.js';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { sourceDigest } from '../domain/gate.js';
import { newEvent } from './events.js';
import { ProjectJournal } from '../store/journal.js';
import { EventLog } from '../store/event-log.js';

beforeAll(() => {
  execFileSync(process.execPath, [resolve('node_modules', 'typescript', 'bin', 'tsc'), '-p', '.']);
}, 180_000);

afterEach(() => {
  vi.restoreAllMocks();
  cleanProjects();
});
async function candidate(weak = false) {
  const p = await lockedProject();
  const commit = weak
    ? p.commit(
        {
          'tests/acceptance/calc.t': 'case plus needs add\n',
          [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, ['tests.acceptance.calc::plus']),
        },
        'rename',
      )
    : p.lockCommit;
  const before = p.state();
  const deps = { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup };
  const stage = new SoloHowStage(p.journal, deps).stage(
    p.goalId,
    { ...before.proposal!, version: 2, paths: ['src/new.txt'] },
    commit,
    'pivot',
    'lead',
  );
  if (!stage.ok) throw new Error(stage.problems.join('; '));
  return { p, commit, before, deps, id: stage.candidateId };
}

it('atomically activates a rechecked candidate, preserves Goal and budget, invalidates old evidence and replays', async () => {
  const { p, before, commit, deps, id } = await candidate();
  new SoloHowActivation(p.journal, deps).activate(p.goalId, id, 'lead');
  const state = p.state();
  expect(state.spec).toEqual(before.spec);
  expect(state.appetite).toEqual(before.appetite);
  expect(state.selectedAt).toBe(before.selectedAt);
  expect(state.proposal).toMatchObject({ version: 2, paths: ['src/new.txt'] });
  expect(state.testLock).toMatchObject({ commit, revisionOf: before.testLock!.commit });
  expect(state.packages?.['WP-MAIN']).toMatchObject({
    status: 'pending',
    spec: { version: 2, paths: ['src/new.txt'] },
  });
  expect(state.gate).toBeUndefined();
  expect(state.soloHowCandidate).toBeUndefined();
  expect(p.journal.events(p.goalId).at(-1)?.type).toBe('solo-how-activated');
  p.close();
  const reopened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(reopened.journal.getGoal(p.goalId)).toEqual(state);
  } finally {
    reopened.close();
  }
}, 120_000);

it('requires candidate-specific weakening approval before activation', async () => {
  const { p, before, deps, id } = await candidate(true);
  const service = new SoloHowActivation(p.journal, deps);
  expect(() => service.activate(p.goalId, id, 'lead')).toThrow(/approval/i);
  expect(p.state().testLock).toEqual(before.testLock);
  new ExceptionService(p.journal).approve(p.goalId, {
    kind: 'tests-weakened',
    ref: id,
    reason: 'reviewed',
    by: 'agent:lead',
  });
  service.activate(p.goalId, id, 'lead');
  expect(p.state().proposal?.version).toBe(2);
}, 120_000);

it('refuses a stale candidate and a race before activation without changing the lock', async () => {
  const { p, before, deps, id } = await candidate();
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  const append = p.journal.append.bind(p.journal);
  vi.spyOn(p.journal, 'append').mockImplementation(event => {
    if (event.type === 'solo-how-activated')
      other.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'race' }));
    append(event);
  });
  try {
    expect(() => new SoloHowActivation(p.journal, deps).activate(p.goalId, id, 'lead')).toThrow(/history changed/i);
    expect(p.state().testLock).toEqual(before.testLock);
    expect(p.state().proposal).toEqual(before.proposal);
  } finally {
    other.close();
  }
}, 120_000);

it('invalidates old package gate and evidence, then requires a new gate on the preserved acceptance', async () => {
  const p = await lockedProject();
  const before = p.state();
  const delivery = p.commit({ 'src/impl.txt': 'add\n', 'pyproject.toml': '[project]\n' }, 'sensitive');
  expect((await p.submit(delivery)).result).toBe('needs-human');
  new ExceptionService(p.journal).approve(p.goalId, {
    kind: 'needs-human',
    ref: 'WP-MAIN',
    reason: 'old approval',
    by: 'agent:lead',
  });
  p.journal.append(newEvent(p.goalId, 'evidence-submitted', { note: 'old' }));
  p.journal.append(
    newEvent(p.goalId, 'review-submitted', {
      subject: 'goal',
      reviewer: 'reviewer',
      session: 's',
      result: 'pass',
      commitRef: delivery,
      note: 'old review',
    }),
  );
  const deps = { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup };
  const staged = new SoloHowStage(p.journal, deps).stage(
    p.goalId,
    { ...before.proposal!, version: 2, paths: ['src/**', 'pyproject.toml'] },
    p.lockCommit,
    'pivot',
    'lead',
  );
  if (!staged.ok) throw new Error(staged.problems.join('; '));
  new SoloHowActivation(p.journal, deps).activate(p.goalId, staged.candidateId, 'lead');
  const state = p.state();
  expect(state.packages?.['WP-MAIN']?.gate).toBeUndefined();
  expect(state.packages?.['WP-MAIN']?.submission).toBeUndefined();
  expect(state.gate).toBeUndefined();
  expect(state.evidence).toEqual([]);
  expect(state.reviews).toEqual([]);
  expect(state.spec.acceptance).toEqual(before.spec.acceptance);
  expect((await p.submit(delivery)).result).toBe('needs-human');
}, 120_000);

it('refuses an old submission after activation even when it names the same commit', async () => {
  const { p, before, deps, id, commit } = await candidate();
  const oldHead = sourceDigest(JSON.stringify(p.journal.events(p.goalId).map(event => event.id)));
  const oldSubmission = newEvent(p.goalId, 'package-submitted', {
    packageId: 'WP-MAIN',
    version: 1,
    commit,
    base: p.lockCommit,
    by: 'old',
    submissionId: 'old',
    expectedGoalEventsDigest: oldHead,
  });
  new SoloHowActivation(p.journal, deps).activate(p.goalId, id, 'lead');
  expect(() => p.journal.append(oldSubmission)).toThrow(/history changed|version/i);
  expect(p.state().packages?.['WP-MAIN']?.status).toBe('pending');
  expect(p.state().spec.acceptance).toEqual(before.spec.acceptance);
}, 120_000);

it('refuses activation after another event, a pending test revision, or verification', async () => {
  const a = await candidate();
  a.p.journal.append(newEvent(a.p.goalId, 'decision-logged', { note: 'intervening' }));
  const events = a.p.journal.events(a.p.goalId);
  expect(() => new SoloHowActivation(a.p.journal, a.deps).activate(a.p.goalId, a.id, 'lead')).toThrow(
    /history changed/i,
  );
  expect(a.p.journal.events(a.p.goalId)).toEqual(events);
  const b = await candidate();
  b.p.journal.append(
    newEvent(b.p.goalId, 'tests-revision-pending', {
      commit: b.commit,
      reason: 'r',
      problems: ['weakened'],
      by: 'tester',
    }),
  );
  expect(() => new SoloHowActivation(b.p.journal, b.deps).activate(b.p.goalId, b.id, 'lead')).toThrow(/pending/i);
  expect(b.p.state().testLock).toEqual(b.before.testLock);
  const c = await candidate();
  const delivery = c.p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  expect((await c.p.submit(delivery)).result).toBe('green');
  const verifiedEvents = c.p.journal.events(c.p.goalId);
  expect(() => new SoloHowActivation(c.p.journal, c.deps).activate(c.p.goalId, c.id, 'lead')).toThrow(
    /executing Solo/i,
  );
  expect(c.p.journal.events(c.p.goalId)).toEqual(verifiedEvents);
  expect(c.p.state().status).toBe('verified');
}, 120_000);

it('refuses activation when a different process changes Goal history before append', async () => {
  const { p, before, deps, id } = await candidate();
  const append = p.journal.append.bind(p.journal);
  vi.spyOn(p.journal, 'append').mockImplementation(event => {
    if (event.type === 'solo-how-activated') {
      const script = `import { ProjectJournal } from './dist/store/journal.js'; import { newEvent } from './dist/app/events.js'; const [repo, home, goal] = process.argv.slice(1); const j = ProjectJournal.open(repo, home, newEvent); j.journal.append(newEvent(goal, 'decision-logged', { note: 'other process' })); process.stdout.write(String(process.pid)); j.close();`;
      const pid = execFileSync(process.execPath, ['--input-type=module', '-e', script, p.dir, p.home, p.goalId], {
        encoding: 'utf8',
      });
      expect(Number(pid)).not.toBe(process.pid);
    }
    append(event);
  });
  expect(() => new SoloHowActivation(p.journal, deps).activate(p.goalId, id, 'lead')).toThrow(/history changed/i);
  expect(p.state().testLock).toEqual(before.testLock);
  expect(p.state().proposal).toEqual(before.proposal);
}, 120_000);

it('retains review-test obligations and attempts across the HOW change', async () => {
  const p = await lockedProject();
  const delivery = p.commit({ 'src/impl.txt': 'add\n' }, 'delivery');
  expect((await p.submit(delivery)).result).toBe('green');
  const reviewCommit = p.commit({ 'tests/review.t': 'case review needs other\n' }, 'review tests');
  const test = { part: 'app', layer: 'L2', id: 'tests.review::review' };
  p.journal.append(
    newEvent(p.goalId, 'review-blocked', {
      packageId: 'WP-MAIN',
      deliveryCommit: delivery,
      reviewCommit,
      files: { 'tests/review.t': 'a'.repeat(64) },
      tests: [test],
      blocking: [test],
      by: 'reviewer',
    }),
  );
  const before = p.state();
  const deps = { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup };
  const staged = new SoloHowStage(p.journal, deps).stage(
    p.goalId,
    { ...before.proposal!, version: 2 },
    p.lockCommit,
    'pivot',
    'lead',
  );
  if (!staged.ok) throw new Error(staged.problems.join('; '));
  new SoloHowActivation(p.journal, deps).activate(p.goalId, staged.candidateId, 'lead');
  expect(p.state().reviewTests).toEqual(before.reviewTests);
  expect(p.state().packages?.['WP-MAIN']?.attempts).toBe(before.packages?.['WP-MAIN']?.attempts);
  await expect(p.submit(delivery)).rejects.toThrow(/does not contain the review commit/i);
}, 120_000);

it('refuses to stage a HOW candidate that adds test infrastructure', async () => {
  const setup = {
    ...setupDocument,
    parts: { app: { ...setupDocument.parts.app, tests: { ...setupDocument.parts.app.tests, infra: ['tests/*.cfg'] } } },
  };
  const p = await lockedProject({ setup });
  const before = p.state();
  const commit = p.commit({ 'tests/new.cfg': 'plain\n' }, 'add infrastructure');
  const deps = { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup };
  const result = new SoloHowStage(p.journal, deps).stage(
    p.goalId,
    { ...before.proposal!, version: 2 },
    commit,
    'pivot',
    'lead',
  );
  expect(result.ok).toBe(false);
  expect(result.problems.join('\n')).toMatch(/tests\/new\.cfg.*infrastructure/i);
  expect(p.state().testLock).toEqual(before.testLock);
  expect(p.state().soloHowCandidate).toBeUndefined();
}, 120_000);

it.each([
  ['change', { 'tests/infra.cfg': 'plain changed\n' }],
  ['delete', { 'tests/infra.cfg': null }],
])(
  'refuses to stage a HOW candidate that would rebaseline test infrastructure: %s',
  async (_label, files) => {
    const p = await lockedProject();
    const before = p.state();
    const commit = p.commit(files, 'infra');
    const deps = { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup };
    const result = new SoloHowStage(p.journal, deps).stage(
      p.goalId,
      { ...before.proposal!, version: 2 },
      commit,
      'pivot',
      'lead',
    );
    expect(result.ok).toBe(false);
    expect(result.problems.join('\n')).toMatch(/tests\/infra\.cfg.*infrastructure/i);
    expect(p.state().testLock).toEqual(before.testLock);
    expect(p.state().soloHowCandidate).toBeUndefined();
  },
  120_000,
);

it.each([
  ['change', { 'tests/infra.cfg': 'plain changed\n' }],
  ['delete', { 'tests/infra.cfg': null }],
])(
  'refuses activation of a previously staged candidate that rebaselines infrastructure: %s',
  async (_label, files) => {
    const p = await lockedProject();
    const before = p.state();
    const commit = p.commit(files, 'infra');
    const deps = { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup };
    const inspect = SoloHowPreview.prototype.inspect;
    const oldInspector = vi
      .spyOn(SoloHowPreview.prototype, 'inspect')
      .mockImplementation(function (goal, proposal, sha) {
        const result = inspect.call(this, goal, proposal, sha);
        return { ...result, problems: result.problems.filter(item => !/infrastructure.*revision/i.test(item)) };
      });
    const staged = new SoloHowStage(p.journal, deps).stage(
      p.goalId,
      { ...before.proposal!, version: 2 },
      commit,
      'pivot',
      'lead',
    );
    oldInspector.mockRestore();
    if (!staged.ok) throw new Error(staged.problems.join('; '));
    const events = p.journal.events(p.goalId);
    expect(() => new SoloHowActivation(p.journal, deps).activate(p.goalId, staged.candidateId, 'lead')).toThrow(
      /infrastructure/i,
    );
    expect(p.state().testLock).toEqual(before.testLock);
    expect(p.state().proposal).toEqual(before.proposal);
    expect(p.journal.events(p.goalId)).toEqual(events);
  },
  120_000,
);

it('refuses a direct activation append for a historical candidate with changed infrastructure', async () => {
  const p = await lockedProject();
  const before = p.state();
  const commit = p.commit({ 'tests/infra.cfg': 'plain changed\n' }, 'infra');
  const deps = { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup };
  const inspect = SoloHowPreview.prototype.inspect;
  const oldInspector = vi.spyOn(SoloHowPreview.prototype, 'inspect').mockImplementation(function (goal, proposal, sha) {
    const result = inspect.call(this, goal, proposal, sha);
    return { ...result, problems: result.problems.filter(item => !/infrastructure.*revision/i.test(item)) };
  });
  const staged = new SoloHowStage(p.journal, deps).stage(
    p.goalId,
    { ...before.proposal!, version: 2 },
    commit,
    'pivot',
    'lead',
  );
  oldInspector.mockRestore();
  if (!staged.ok) throw new Error(staged.problems.join('; '));
  const expectedGoalEventsDigest = sourceDigest(JSON.stringify(p.journal.events(p.goalId).map(event => event.id)));
  expect(() =>
    p.journal.append(
      newEvent(p.goalId, 'solo-how-activated', {
        candidateId: staged.candidateId,
        by: 'lead',
        expectedGoalEventsDigest,
      }),
    ),
  ).toThrow(/infrastructure/i);
  expect(p.state().testLock).toEqual(before.testLock);
}, 120_000);

it('replays an already recorded historical activation with a changed infrastructure baseline', async () => {
  const p = await lockedProject();
  const before = p.state();
  const commit = p.commit({ 'tests/infra.cfg': 'plain changed\n' }, 'infra');
  const deps = { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup };
  const inspect = SoloHowPreview.prototype.inspect;
  const oldInspector = vi.spyOn(SoloHowPreview.prototype, 'inspect').mockImplementation(function (goal, proposal, sha) {
    const result = inspect.call(this, goal, proposal, sha);
    return { ...result, problems: result.problems.filter(item => !/infrastructure.*revision/i.test(item)) };
  });
  const staged = new SoloHowStage(p.journal, deps).stage(
    p.goalId,
    { ...before.proposal!, version: 2 },
    commit,
    'pivot',
    'lead',
  );
  oldInspector.mockRestore();
  if (!staged.ok) throw new Error(staged.problems.join('; '));
  const expectedGoalEventsDigest = sourceDigest(JSON.stringify(p.journal.events(p.goalId).map(event => event.id)));
  const historical = newEvent(p.goalId, 'solo-how-activated', {
    candidateId: staged.candidateId,
    by: 'lead',
    expectedGoalEventsDigest,
  });
  expect(() => p.journal.append(historical)).toThrow(/infrastructure/i);
  p.close();
  new EventLog(p.home).append(historical);
  const reopened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.testLock?.commit).toBe(commit);
    expect(reopened.journal.getGoal(p.goalId)?.proposal?.version).toBe(2);
  } finally {
    reopened.close();
  }
}, 120_000);
