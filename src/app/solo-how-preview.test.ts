import { afterEach, expect, it, vi } from 'vitest';
import { newEvent } from './events.js';
import { cleanProjects, lockedProject, setupDocument } from './test-lock.test-support.js';
import { SoloHowPreview } from './solo-how-preview.js';

afterEach(cleanProjects);

it('inspects a Solo candidate against the current lock without changing the Goal history', async () => {
  const p = await lockedProject();
  const before = p.state();
  const history = p.journal.events(p.goalId);
  const candidate = {
    ...before.proposal!,
    version: before.proposal!.version + 1,
    paths: ['src/new.txt'],
    stubPaths: ['src/stub.txt'],
  };
  const result = new SoloHowPreview(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).inspect(
    p.goalId,
    candidate,
    p.lockCommit,
  );
  expect(result.problems).toEqual([]);
  expect(result.weakened).toEqual([]);
  expect(result.candidate.packages?.['WP-MAIN']?.spec.paths).toEqual(['src/new.txt']);
  expect(p.state()).toEqual(before);
  expect(p.journal.events(p.goalId)).toEqual(history);
}, 120_000);

it('checks imports against candidate stubs rather than the old package stubs', async () => {
  const entryRule = {
    importPatterns: ['^use (\\S+)'],
    allowImports: [],
    moduleSeparator: '/',
    moduleFiles: ['{path}.txt'],
  };
  const setup = {
    ...setupDocument,
    parts: { app: { ...setupDocument.parts.app, tests: { ...setupDocument.parts.app.tests, entryRule } } },
  };
  const p = await lockedProject({ setup });
  const next = p.commit({ 'tests/acceptance/calc.t': 'use src/stub\ncase add needs add\n' }, 'candidate tests');
  const candidate = { ...p.state().proposal!, version: 2, stubPaths: ['src/new.txt'] };
  const result = new SoloHowPreview(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).inspect(
    p.goalId,
    candidate,
    next,
  );
  expect(result.problems.join('\n')).toContain('imports "src/stub"');
  expect(p.state().testLock?.commit).toBe(p.lockCommit);
}, 120_000);

it('refuses a preview if Goal history changes during inspection', async () => {
  const p = await lockedProject();
  const candidate = { ...p.state().proposal!, version: 2 };
  const run = p.runner.layerTests.bind(p.runner);
  let changed = false;
  vi.spyOn(p.runner, 'layerTests').mockImplementation((...args) => {
    if (!changed) {
      changed = true;
      p.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'concurrent event' }));
    }
    return run(...args);
  });
  expect(() =>
    new SoloHowPreview(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup }).inspect(
      p.goalId,
      candidate,
      p.lockCommit,
    ),
  ).toThrow(/history changed/i);
  expect(p.state().proposal?.version).toBe(1);
}, 120_000);

it('reports a pinned Solo candidate without paths as an invalid plan', async () => {
  const p = await lockedProject();
  const { paths, ...rest } = p.state().proposal!;
  expect(paths).toBeDefined();
  const candidate = { ...rest, version: 2 };
  const preview = new SoloHowPreview(p.journal, { repoPath: p.dir, runner: p.runner, loadSetup: p.loadSetup });
  const result = preview.inspect(p.goalId, candidate, p.lockCommit);
  expect(result.problems.join('\n')).toMatch(/proposal\.paths is required/);
  expect(p.state().testLock?.commit).toBe(p.lockCommit);
}, 120_000);
