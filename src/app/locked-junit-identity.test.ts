import { afterEach, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readReport } from '../domain/results/index.js';
import { spec } from '../domain/fixtures.test-support.js';
import { newEvent } from './events.js';
import { duplicateLockedTestId } from './close-lock-evidence.js';
import { AssuranceService } from './assurance-service.js';
import { GateService } from './gate-service.js';
import { GitCommitInspector } from './integration.js';
import { PackageService } from './package-service.js';
import { sha256Of } from './git-files.js';
import { cleanProjects, goodTests, ids, mapFor, setupDocument, testingProject } from './test-lock.test-support.js';

afterEach(cleanProjects);
const mapped = `${ids.add}#2`;

async function fixture(twoTools = false) {
  const marker = join(tmpdir(), `apos-junit-identity-${randomUUID()}`);
  const counter = `${marker}-counter`;
  const script = `
const fs = require('fs');
const impl = fs.existsSync('src/impl.txt') && fs.readFileSync('src/impl.txt', 'utf8').includes('add');
const mode = fs.existsSync(${JSON.stringify(marker)}) ? fs.readFileSync(${JSON.stringify(marker)}, 'utf8') : 'stable';
let duplicate = (!impl && (mode === 'base-only' || mode === 'lock-duplicate' || mode === 'both')) ||
  (impl && (mode === 'head-red-first' || mode === 'head-pass-first' || mode === 'both'));
if (!impl && mode === 'lock-second-duplicate') {
  const n = fs.existsSync(${JSON.stringify(counter)}) ? Number(fs.readFileSync(${JSON.stringify(counter)}, 'utf8')) : 0;
  fs.writeFileSync(${JSON.stringify(counter)}, String(n + 1));
  duplicate = n === 1;
}
const failure = '<failure message="NotImplementedError: add"/>';
const row = (name, inner) => '<testcase classname="tests.acceptance.calc" name="' + name + '">' + inner + '</testcase>';
let cases;
if (!duplicate) cases = row('add#2', impl ? '' : failure) + (!impl && mode === 'lock-unrelated' ? row('other', failure) + row('other', failure) : '') + (impl && mode === 'head-unrelated' ? row('other', '') + row('other', '') : '');
else if (!impl) cases = row('add', failure) + row('add', failure);
else cases = mode === 'head-pass-first' ? row('add', '') + row('add', failure) : row('add', failure) + row('add', '');
fs.writeFileSync(process.argv[2], '<testsuite>' + cases + '</testsuite>');
`;
  const setup = {
    ...setupDocument,
    floor: { close: ['L1'] },
    parts: {
      app: {
        ...setupDocument.parts.app,
        layers: {
          ...setupDocument.parts.app.layers,
          L2: ['acceptance', ...(twoTools ? ['second'] : [])].map(id => ({
            id,
            command: 'node suffix.cjs {report}',
            format: 'junit',
          })),
        },
      },
    },
  };
  const goal = { ...spec, checks: [{ ...spec.checks[0]!, command: 'node -e \"process.exit(0)\"' }] };
  const p = await testingProject({ setup, goal, files: { 'suffix.cjs': script } });
  const files = { ...goodTests(p.goalId), [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, [mapped]) };
  const lockCommit = p.commit(files, 'tests');
  return { ...p, marker, counter, lockCommit };
}

async function verifiedFixture(twoTools = false) {
  const p = await fixture(twoTools);
  // Historical locks may predate the new submission guard. This synthetic journal event uses the real commit.
  p.journal.append(
    newEvent(p.goalId, 'tests-locked', {
      commit: p.lockCommit,
      files: { 'tests/acceptance/calc.t': sha256Of(Buffer.from('case add needs add\n')) },
      asserts: {},
      map: JSON.parse(mapFor(p.goalId, [mapped])),
      by: 'tester',
    }),
  );
  const assurance = new AssuranceService({
    repo: p.dir,
    runner: p.runner,
    inspector: new GitCommitInspector(),
    loadSetup: p.loadSetup,
  });
  const gate = new GateService(p.journal, { artifactRoot: p.artifacts, assurance });
  const packages = new PackageService(p.journal, { gate, repoPath: p.dir });
  p.git('checkout', '-qb', 'worker');
  const verified = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  const submission = await packages.submit(p.goalId, 'WP-MAIN', verified, 'worker');
  expect(submission.result, JSON.stringify(submission)).toBe('green');
  return { ...p, gate, verified };
}

it('first lock rejects a mapped report-order suffix through the tests service', async () => {
  const p = await fixture();
  try {
    writeFileSync(p.marker, 'lock-duplicate');
    const result = await p.service.submit(p.goalId, p.lockCommit, 'tester');
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/duplicate.*add#2/);
    expect(p.state().testLock).toBeUndefined();
  } finally {
    rmSync(p.marker, { force: true });
  }
}, 120_000);

it('rejects ambiguity appearing only in the second independent lock run', async () => {
  const p = await fixture();
  try {
    writeFileSync(p.marker, 'lock-second-duplicate');
    const result = await p.service.submit(p.goalId, p.lockCommit, 'tester');
    expect(result.ok).toBe(false);
    expect(result.problems.join(' ')).toMatch(/duplicate.*add#2/);
    expect(readFileSync(p.counter, 'utf8')).toBe('2');
    expect(p.state().testLock).toBeUndefined();
  } finally {
    rmSync(p.marker, { force: true });
    rmSync(p.counter, { force: true });
  }
}, 120_000);

it.each(['literal', 'unrelated', 'two-tools'])(
  'first lock accepts %s without conflating report identities',
  async mode => {
    const p = await fixture(mode === 'two-tools');
    try {
      if (mode === 'unrelated') writeFileSync(p.marker, 'lock-unrelated');
      const result = await p.service.submit(p.goalId, p.lockCommit, 'tester');
      expect(result, JSON.stringify(result)).toEqual({ ok: true, problems: [] });
      expect(p.state().testLock?.map[0]?.testIds).toEqual([mapped]);
    } finally {
      rmSync(p.marker, { force: true });
    }
  },
  120_000,
);

it.each(['literal', 'unrelated', 'two-tools'])(
  'normal close accepts %s without conflating report identities',
  async mode => {
    const p = await verifiedFixture(mode === 'two-tools');
    try {
      if (mode === 'unrelated') writeFileSync(p.marker, 'head-unrelated');
      const report = p.gate.runClose(p.goalId, p.dir)!;
      expect(report.deliveryCommit).toBe(p.verified);
      expect(report.result).toBe('green');
    } finally {
      rmSync(p.marker, { force: true });
    }
  },
  120_000,
);

it.each(['base-only', 'head-red-first', 'head-pass-first', 'both'])(
  'normal close rejects a mapped suffixed identity in %s evidence',
  async mode => {
    const p = await verifiedFixture();
    try {
      writeFileSync(p.marker, mode);
      const report = p.gate.runClose(p.goalId, p.dir)!;
      expect(report.deliveryCommit).toBe(p.verified);
      expect(report.result).not.toBe('green');
      expect(report.checks.map(item => item.reason).join(' ')).toMatch(/duplicate.*add#2/);
    } finally {
      rmSync(p.marker, { force: true });
    }
  },
  120_000,
);

it.each(['base-only', 'head-red-first', 'head-pass-first'])(
  'post-merge gate rejects a mapped suffixed identity in %s evidence',
  async mode => {
    const p = await verifiedFixture();
    try {
      p.git('checkout', '-q', 'main');
      p.commit({ 'target.txt': 'change\n' }, 'target');
      p.git('merge', '--no-ff', '--no-edit', p.verified);
      const merged = p.git('rev-parse', 'HEAD');
      const state = p.state();
      p.journal.append(
        newEvent(p.goalId, 'merge-authorized', {
          goalId: p.goalId,
          goalVersion: state.spec.version,
          integrationCommit: p.verified,
          targetBranch: 'main',
          scope: 'goal',
          once: true,
          by: 'fixture',
        }),
      );
      p.journal.append(
        newEvent(p.goalId, 'merge-completed', { sourceRef: p.verified, targetBranch: 'main', mergeCommit: merged }),
      );
      writeFileSync(p.marker, mode);
      const report = p.gate.runPostMerge(p.goalId, p.dir);
      expect(report.deliveryCommit).toBe(merged);
      expect(report.result).not.toBe('green');
      expect(report.checks.map(item => item.reason).join(' ')).toMatch(/duplicate.*add#2/);
    } finally {
      rmSync(p.marker, { force: true });
    }
  },
  120_000,
);

it('keeps literal suffixes and unrelated or separate-tool duplicates distinct, while rejecting collisions', () => {
  const parse = (names: string[]) => {
    const content = `<testsuite>${names.map(name => `<testcase classname="tests.acceptance.calc" name="${name}"/>`).join('')}</testsuite>`;
    const report = readReport('junit', content);
    expect(report.kind).toBe('tests');
    if (report.kind !== 'tests') throw new Error('expected tests');
    return report.tests;
  };
  expect(duplicateLockedTestId(parse(['add#2']), new Set([mapped]))).toBeUndefined();
  expect(duplicateLockedTestId(parse(['other', 'other', 'add#2']), new Set([mapped]))).toBeUndefined();
  expect(duplicateLockedTestId(parse(['add#2', 'add', 'add']), new Set([mapped]))).toBe(mapped);
  expect(duplicateLockedTestId(parse(['add', 'add', 'add#2']), new Set([mapped]))).toBe(mapped);
});
