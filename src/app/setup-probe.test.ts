import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { probeSetup, recordProbe } from './setup-probe.js';
import { prepareApproval, recordApproval } from './setup-approve.js';
import { ProjectJournal } from '../store/journal.js';
import { newEvent } from './events.js';
import { initProject } from './init-project.js';
import { jsonCodec, yamlCodec } from '../domain/setup-codec.js';
import { loadPinnedSetup } from './pinned-setup.js';
import { createHash } from 'node:crypto';
import { STACKS } from '../domain/catalog-stacks.test-support.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};

/** argv: out mode [name]. Modes: ok, none (nothing ran), wrong (another test ran), two (runOne ran two), broken, empty, flaky. */
const tool = `
const fs = require('fs');
const [out, mode, rawName, counter] = process.argv.slice(2);
const name = rawName === '-' ? '' : rawName;
const tc = (n, extra = '') => '<testcase classname="suite" name="' + n + '">' + extra + '</testcase>';
const skip = n => tc(n, '<skipped/>');
let cases;
if (mode === 'both-files') cases = '<testcase file="a.ts" classname="suite" name="same"/><testcase file="b.ts" classname="suite" name="same"/>';
else if (mode === 'one-file') cases = '<testcase file="b.ts" classname="suite" name="same"/>';
else if (mode === 'part-path') cases = '<testcase file="tests/x.ts" classname="tests/x.ts" name="same"/>';
else if (mode === 'system-path') cases = '<testcase file="app/tests/x.ts" classname="app/tests/x.ts" name="same"/>';
else if (mode === 'system-dot') cases = '<testcase file="./app/tests/x.ts" classname="./app/tests/x.ts" name="same"/>';
else if (mode === 'part-dot') cases = '<testcase file="./tests/x.ts" classname="./tests/x.ts" name="same"/>';
else if (mode === 'system-absolute') cases = '<testcase file="/outside/app/tests/x.ts" classname="/outside/app/tests/x.ts" name="same"/>';
else if (mode === 'part-module') cases = '<testcase file="tests/test_x.py" classname="tests.test_x" name="same"/>';
else if (mode === 'system-module') cases = '<testcase file="app/tests/test_x.py" classname="app.tests.test_x" name="same"/>';
else if (mode === 'other-part') cases = '<testcase file="other/tests/x.ts" classname="other/tests/x.ts" name="same"/>';
else if (mode === 'literal-suffix') cases = '<testcase file="a.ts" classname="suite" name="case#2"/>';
else if (mode === 'unit') cases = '<testcase file="unit.test.ts" classname="suite" name="same"/>';
else if (mode === 'acceptance') cases = '<testcase file="acceptance.test.ts" classname="suite" name="same"/>';
else if (mode === 'broken') cases = '<testcase';
else if (mode === 'empty') cases = '';
else if (mode === 'second-broken' || mode === 'second-missing') {
  const n = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0;
  fs.writeFileSync(counter, String(n + 1));
  if (n >= 1 && mode === 'second-missing') process.exit(0);
  cases = n >= 1 ? '<testcase' : tc('a') + tc('b');
}
else if (mode === 'allerr') cases = '<testcase classname="tests.acceptance.test_calc" name="tests.acceptance.test_calc"><error message="collection failure"/></testcase>';
else if (mode === 'loaderr') cases = tc('a') + '<testcase classname="m" name="mod"><error message="ImportError while importing test module"/></testcase>';
else if (name) {
  if (mode === 'none') cases = skip('a') + skip('b');
  else if (mode === 'wrong') cases = tc('b') + skip('a');
  else if (mode === 'two') cases = tc('a') + tc('b');
  else cases = (name === 'a' ? tc('a') : skip('a')) + (name === 'b' ? tc('b') : skip('b'));
} else if (mode === 'flaky') {
  const n = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0;
  fs.writeFileSync(counter, String(n + 1));
  cases = tc('a', n % 2 ? '<failure message="x"/>' : '') + tc('b');
} else cases = tc('a') + tc('b');
fs.writeFileSync(out, mode === 'broken' || (mode === 'second-broken' && cases === '<testcase') ? '<testsuite>' + cases : '<testsuite name="suite">' + cases + '</testsuite>');
`;

async function repoWith(
  layers: Record<string, unknown[]>,
  extra: Record<string, unknown> = {},
  part: Record<string, unknown> = {},
) {
  const dir = temp('apos-probe-repo-');
  execFileSync('git', ['init', '-q', dir]);
  await initProject(dir);
  writeFileSync(join(dir, 'tool.js'), tool);
  const setup = {
    schemaVersion: 2,
    parts: { app: { root: '.', layers, needsHuman: [], forbid: [], ...part } },
    ...extra,
  };
  writeFileSync(join(dir, '.apos', 'project.yaml'), jsonCodec.stringify(setup));
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('add', '-A');
  git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'setup');
  return { dir, git, commit: git('rev-parse', 'HEAD') };
}
const deps = () => ({ codec: jsonCodec, artifactRoot: temp('apos-probe-art-') });
const junit = (mode: string, extra: Record<string, unknown> = {}) => ({
  id: 't',
  command: `node tool.js {report} ${mode}`,
  format: 'junit',
  ...extra,
});

it.skipIf(process.platform === 'win32')(
  'preserves literal dollar signs in an existing single-quoted report argument',
  async () => {
    const { dir, commit } = await repoWith({
      L1: [{ id: 't', command: "node tool.js '{report}' ok", format: 'junit' }],
    });
    const report = await probeSetup(dir, commit, { codec: jsonCodec, artifactRoot: temp('apos-$HOME-') });
    expect(report.ok).toBe(true);
  },
  60_000,
);

describe('probeSetup test patterns', () => {
  it('fails the probe when a regex of the tests block does not compile, and names it', async () => {
    const { dir, commit } = await repoWith(
      { L1: [junit('ok')] },
      {},
      {
        tests: { paths: ['tests/**'], assertPatterns: ['assert('], notImplementedPatterns: [], loadErrorPatterns: [] },
      },
    );
    const report = await probeSetup(dir, commit, deps());
    expect(report.ok).toBe(false);
    expect(report.results.find(item => item.layer === 'tests')).toMatchObject({
      part: 'app',
      tool: 'patterns',
      ok: false,
      reason: expect.stringContaining('assert(') as unknown,
    });
  }, 90_000);
  it('does not count the pattern row as a tool: a part with tests and no layer still proves nothing', async () => {
    const { dir, commit } = await repoWith(
      {},
      {},
      { tests: { paths: ['tests/**'], assertPatterns: [], notImplementedPatterns: [], loadErrorPatterns: [] } },
    );
    const report = await probeSetup(dir, commit, deps());
    expect(report.results.map(item => item.layer)).toEqual(['tests']);
    expect(report.ok).toBe(false);
  }, 90_000);
  it('passes patterns that compile and says where the tests are', async () => {
    const { dir, commit } = await repoWith(
      { L1: [junit('ok')] },
      {},
      {
        tests: {
          paths: ['tests/**'],
          assertPatterns: ['\\bassert\\b'],
          notImplementedPatterns: ['NIE'],
          loadErrorPatterns: [],
        },
      },
    );
    const report = await probeSetup(dir, commit, deps());
    expect(report.ok).toBe(true);
    expect(report.results.find(item => item.layer === 'tests')?.reason).toBe(
      '2 patterns compile; tests under tests/**',
    );
  }, 90_000);
});

it('reports overlapping test identities without blocking the default probe', async () => {
  const { dir, commit } = await repoWith({ L1: [junit('ok')], L2: [junit('ok')] });
  const report = await probeSetup(dir, commit, deps());
  expect(report.ok).toBe(true);
  expect(report.results.find(item => item.tool === 'overlap')?.reason).toMatch(/suite::a/);
});

it('enforces strict overlap unless the pair has an explicit reason', async () => {
  for (const allowed of [[], [{ layers: ['L1', 'L2'], reason: 'different environments' }]]) {
    const { dir, commit } = await repoWith(
      { L1: [junit('unit')], L2: [junit('unit')] },
      { overlap: { strict: true, allowed } },
    );
    const report = await probeSetup(dir, commit, deps());
    expect(report.ok).toBe(allowed.length > 0);
    expect(report.results.find(item => item.tool === 'overlap')?.reason).toContain('1 unique tests');
  }
});

it('does not conflate equal names in different test files', async () => {
  const { dir, commit } = await repoWith({ L1: [junit('unit')], L2: [junit('acceptance')] });
  const report = await probeSetup(dir, commit, deps());
  expect(report.results.find(item => item.tool === 'overlap')?.reason).toContain('No observed overlap');
});

it('reports repeated executions within one layer without presenting them as layer overlap', async () => {
  const { dir, commit } = await repoWith({
    L1: [junit('unit'), junit('unit', { id: 'other' })],
    L2: [junit('acceptance')],
  });
  const report = await probeSetup(dir, commit, deps());
  const comparison = report.results.find(item => item.tool === 'overlap')?.reason;
  expect(comparison).toContain('No observed overlap');
  expect(comparison).toContain('3 layer executions');
  expect(comparison).toContain('2 unique tests');
  expect(comparison).toContain('1 duplicate executions');
});

it('does not assert no overlap when a test file is missing', async () => {
  const { dir, commit } = await repoWith({ L1: [junit('ok')], L2: [junit('acceptance')] });
  const report = await probeSetup(dir, commit, deps());
  const comparison = report.results.find(item => item.tool === 'overlap')?.reason;
  expect(comparison).toContain('independence');
  expect(comparison).not.toContain('No observed overlap');
});

it('does not claim distinct tests when JUnit occurrence suffixes change between reports', async () => {
  const { dir, commit } = await repoWith(
    { L1: [junit('both-files')], L2: [junit('one-file')] },
    { overlap: { strict: true } },
  );
  const report = await probeSetup(dir, commit, deps());
  const row = report.results.find(item => item.tool === 'overlap');
  expect(report.ok).toBe(false);
  expect(row?.reason).toContain('unverified');
  expect(row?.reason).not.toContain('3 unique tests');
  expect(row?.reason).not.toContain('0 possible duplicate executions');
});

it('treats a literal suffix in a JUnit test name as part of its identity', async () => {
  const { dir, commit } = await repoWith({ L1: [junit('literal-suffix')], L2: [junit('literal-suffix')] });
  const report = await probeSetup(dir, commit, deps());
  const row = report.results.find(item => item.tool === 'overlap');
  expect(row?.reason).toContain('1 unique tests');
  expect(row?.reason).toContain('suite::case#2');
});

it('fails strict comparison with missing identity even if the pair is allowed', async () => {
  const { dir, commit } = await repoWith(
    { L1: [junit('ok')], L2: [junit('ok')] },
    {
      overlap: { strict: true, allowed: [{ layers: ['L1', 'L2'], reason: 'different environments' }] },
    },
  );
  const report = await probeSetup(dir, commit, deps());
  expect(report.ok).toBe(false);
  expect(report.results.find(item => item.tool === 'overlap')?.reason).toContain('unique count unverified');
});

it('matches a file-based JUnit classname across part and system roots', async () => {
  const { dir, git } = await repoWith(
    {},
    {
      parts: {
        app: {
          root: 'app',
          layers: { L1: [junit('part-path', { command: 'node ../tool.js {report} part-path' })] },
          needsHuman: [],
          forbid: [],
        },
      },
      system: { L2: [junit('system-path')] },
    },
  );
  mkdirSync(join(dir, 'app'));
  writeFileSync(join(dir, 'app', 'placeholder'), 'fixture');
  git('add', '-A');
  git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'part fixture');
  const report = await probeSetup(dir, git('rev-parse', 'HEAD'), deps());
  const row = report.results.find(item => item.part === 'app' && item.tool === 'overlap');
  expect(row?.reason).toContain('WARNING overlap');
  expect(row?.reason).toContain('1 unique tests');
});

it.each(['package-relative', 'other-part'])('does not silently exclude system report path: %s', async mode => {
  const systemCommand =
    mode === 'package-relative' ? 'cd app && node ../tool.js {report} part-path' : 'node tool.js {report} other-part';
  const { dir, git } = await repoWith(
    {},
    {
      parts: {
        app: {
          root: 'app',
          layers: { L1: [junit('part-path', { command: 'node ../tool.js {report} part-path' })] },
          needsHuman: [],
          forbid: [],
        },
        other: { root: 'other', layers: {}, needsHuman: [], forbid: [] },
      },
      system: { L2: [junit(mode, { command: systemCommand })] },
      overlap: { strict: true },
    },
  );
  mkdirSync(join(dir, 'app'));
  writeFileSync(join(dir, 'app', 'placeholder'), 'fixture');
  mkdirSync(join(dir, 'other', 'tests'), { recursive: true });
  writeFileSync(join(dir, 'other', 'tests', 'x.ts'), 'fixture');
  git('add', '-A');
  git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'part fixture');
  const report = await probeSetup(dir, git('rev-parse', 'HEAD'), deps());
  const row = report.results.find(item => item.part === 'app' && item.tool === 'overlap');
  expect(report.ok).toBe(false);
  expect(row?.reason).toContain('unverified');
  expect(row?.reason).not.toContain('WARNING overlap');
});

it.each([
  ['part-path', 'system-dot', 'WARNING overlap'],
  ['part-dot', 'system-path', 'WARNING overlap'],
  ['part-path', 'system-absolute', 'unverified'],
  ['part-module', 'system-module', 'unverified'],
])('compares paths safely for %s and %s', async (partMode, systemMode, expected) => {
  const { dir, git } = await repoWith(
    {},
    {
      parts: {
        app: {
          root: 'app',
          layers: { L1: [junit(partMode, { command: `node ../tool.js {report} ${partMode}` })] },
          needsHuman: [],
          forbid: [],
        },
      },
      system: { L2: [junit(systemMode)] },
      overlap: { strict: true },
    },
  );
  mkdirSync(join(dir, 'app'));
  writeFileSync(join(dir, 'app', 'placeholder'), 'fixture');
  git('add', '-A');
  git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'part fixture');
  const report = await probeSetup(dir, git('rev-parse', 'HEAD'), deps());
  expect(report.ok).toBe(false);
  expect(report.results.find(item => item.part === 'app' && item.tool === 'overlap')?.reason).toContain(expected);
});

it('detects overlap between a part and a system layer', async () => {
  const { dir, commit } = await repoWith({ L1: [junit('unit')] }, { system: { L2: [junit('unit')] } });
  const report = await probeSetup(dir, commit, deps());
  expect(report.results.find(item => item.tool === 'overlap')?.reason).toContain('unit.test.ts');
});

it('does not compare same-named tests belonging to different parts', async () => {
  const { dir, git } = await repoWith(
    {},
    {
      parts: {
        first: {
          root: 'first',
          layers: { L1: [junit('unit', { command: 'node ../tool.js {report} unit' })] },
          needsHuman: [],
          forbid: [],
        },
        second: {
          root: 'second',
          layers: { L2: [junit('unit', { command: 'node ../tool.js {report} unit' })] },
          needsHuman: [],
          forbid: [],
        },
      },
    },
  );
  for (const part of ['first', 'second']) {
    mkdirSync(join(dir, part));
    writeFileSync(join(dir, part, 'placeholder'), 'fixture');
  }
  git('add', '-A');
  git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'part fixtures');
  const report = await probeSetup(dir, git('rev-parse', 'HEAD'), deps());
  expect(report.ok).toBe(true);
  expect(report.results.filter(item => item.tool === 'overlap')).toEqual([]);
});

describe('probeSetup', () => {
  it('passes a junit tool whose runOne runs exactly one test and whose two runs agree', async () => {
    const { dir, commit } = await repoWith({
      L1: [junit('ok', { runOne: 'node tool.js {report} ok "{name}"' })],
    });
    const report = await probeSetup(dir, commit, deps());
    expect(report.ok).toBe(true);
    expect(report.results).toEqual([
      { part: 'app', layer: 'L1', tool: 't', ok: true, reason: '2 tests, runOne ok, stable over 2 runs' },
    ]);
    expect(report.sha256).toMatch(/^[0-9a-f]{64}$/);
  }, 90_000);
  it('fails and names the test when runOne ran two tests, none, or another one', async () => {
    for (const [mode, expected] of [
      ['two', /runOne for suite::a ran 2 tests: suite::a, suite::b/],
      ['none', /runOne for suite::a ran 0 tests/],
      ['wrong', /runOne for suite::a ran suite::b instead/],
    ] as const) {
      const { dir, commit } = await repoWith({
        L2: [junit('ok', { runOne: `node tool.js {report} ${mode} "{name}"` })],
      });
      const report = await probeSetup(dir, commit, deps());
      expect(report.ok, mode).toBe(false);
      expect(report.results[0]?.reason, mode).toMatch(expected);
    }
  }, 120_000);
  it('fails on a truncated report and on a report with no test', async () => {
    for (const [mode, expected] of [
      ['broken', /report unreadable/],
      ['empty', /holds no test/],
    ] as const) {
      const { dir, commit } = await repoWith({ L1: [junit(mode)] });
      const report = await probeSetup(dir, commit, deps());
      expect(report.ok, mode).toBe(false);
      expect(report.results[0]?.reason, mode).toMatch(expected);
    }
  }, 90_000);
  it('fails when two runs of L1 disagree', async () => {
    const counter = join(temp('apos-probe-counter-'), 'n').replaceAll('\\', '/');
    const { dir, commit } = await repoWith({ L1: [junit(`flaky - ${counter}`)] });
    const report = await probeSetup(dir, commit, deps());
    expect(report.ok).toBe(false);
    expect(report.results[0]?.reason).toMatch(/flaky/);
  }, 90_000);
  it('fails an AI tool that writes different tests every time it runs, and passes one that is stable', async () => {
    // A stand-in for an AI test generator wired in as an apos-json tool: a model never writes the same suite twice.
    // Its tests would join the gate like any other, so a tool whose answer moves between two runs proves nothing.
    const generator = (ids: string) =>
      `const fs = require('fs');\nconst ids = ${ids};\nfs.writeFileSync(process.argv[2], JSON.stringify({ tests: ids.map(id => ({ id, status: 'pass' })) }));\n`;
    for (const [label, ids, ok] of [
      ['unstable', "[1, 2].map(() => 'ai::case-' + Math.random().toString(36).slice(2))", false],
      ['stable', "['ai::case-1', 'ai::case-2']", true],
    ] as const) {
      const { dir, git } = await repoWith({
        L2: [{ id: 'ai-tests', command: 'node ai-tests.js {report}', format: 'apos-json' }],
      });
      writeFileSync(join(dir, 'ai-tests.js'), generator(ids));
      git('add', '-A');
      git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'ai tool');
      const report = await probeSetup(dir, git('rev-parse', 'HEAD'), deps());
      expect(report.ok, label).toBe(ok);
      if (!ok) expect(report.results[0]?.reason, label).toMatch(/flaky/);
    }
  }, 90_000);
  it('fails when the second run of L1 gives an unreadable or missing report, even with the same exit code', async () => {
    for (const mode of ['second-broken', 'second-missing']) {
      const counter = join(temp('apos-probe-counter-'), 'n').replaceAll('\\', '/');
      const { dir, commit } = await repoWith({ L1: [junit(`${mode} - ${counter}`)] });
      const report = await probeSetup(dir, commit, deps());
      expect(report.ok, mode).toBe(false);
      expect(report.results[0]?.reason, mode).toMatch(/second run report unusable/);
    }
  }, 120_000);
  it('fails when the command does not exist or times out', async () => {
    const { dir, commit } = await repoWith({
      L1: [{ id: 'ghost', command: 'apos-no-such-command-xyz --junit {report}', format: 'junit' }],
      L2: [{ id: 'slow', command: 'node -e "setInterval(()=>{},1000)"', format: 'exit' }],
    });
    const report = await probeSetup(dir, commit, { ...deps(), timeoutMs: 2000 });
    expect(report.ok).toBe(false);
    expect(report.results.map(r => r.reason)).toEqual([
      expect.stringMatching(/command not found/),
      expect.stringMatching(/timed out/),
    ]);
  }, 90_000);
  it('accepts an exit-only tool even when it exits non-zero, as long as it runs', async () => {
    const { dir, commit } = await repoWith({
      L0: [{ id: 'lint', command: 'node -e "process.exit(1)"', format: 'exit' }],
    });
    const report = await probeSetup(dir, commit, deps());
    expect(report.results[0]).toMatchObject({ ok: true });
    expect(report.results[0]?.reason).toMatch(/only the exit code/);
  }, 60_000);
  it('probes system layers and reads the report glob of a tool without {report}', async () => {
    const { dir, commit } = await repoWith(
      {},
      {
        system: {
          L4: [
            {
              id: 'e2e',
              command: "node -e \"require('fs').mkdirSync('out')\" && node tool.js out/r.xml ok",
              format: 'junit',
              report: 'out/*.xml',
            },
          ],
        },
      },
    );
    const report = await probeSetup(dir, commit, deps());
    expect(report.results).toMatchObject([{ part: 'system', layer: 'L4', tool: 'e2e', ok: true, reason: '2 tests' }]);
  }, 60_000);
  it('is not ok when the setup defines no tool, and refuses a repo without a v2 setup', async () => {
    const empty = await repoWith({});
    expect((await probeSetup(empty.dir, empty.commit, deps())).ok).toBe(false);
    const old = temp('apos-probe-old-');
    execFileSync('git', ['init', '-q', old]);
    mkdirSync(join(old, '.apos'));
    writeFileSync(join(old, '.apos', 'project.yaml'), 'schemaVersion: 1\n');
    execFileSync('git', ['-C', old, 'add', '-A']);
    execFileSync('git', ['-C', old, '-c', 'user.name=T', '-c', 'user.email=t@x.invalid', 'commit', '-qm', 'v1']);
    const head = execFileSync('git', ['-C', old, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    await expect(probeSetup(old, head, deps())).rejects.toThrow(/not a v2 setup/);
    await expect(probeSetup(old, 'deadbeef', deps())).rejects.toThrow(/does not exist/);
  }, 60_000);
});

describe('tests that never loaded', () => {
  it('fails when every testcase errored (pytest collection failure), with the message', async () => {
    const { dir, commit } = await repoWith({ L1: [junit('allerr')] });
    const report = await probeSetup(dir, commit, deps());
    expect(report.ok).toBe(false);
    expect(report.results[0]?.reason).toBe('tests could not load: collection failure');
  }, 60_000);
  it("fails on a load error among passing tests when the stack's loadErrorPatterns recognise it, and only then", async () => {
    const python = STACKS.find(entry => entry.stack === 'python')!;
    const { dir, commit } = await repoWith({ L1: [junit('loaderr')] }, {}, { stack: 'python' });
    const known = await probeSetup(dir, commit, { ...deps(), catalog: [python] });
    expect(known.results[0]?.reason).toBe('tests could not load: ImportError while importing test module');
    const unknown = await probeSetup(dir, commit, { ...deps(), catalog: [{ ...python, loadErrorPatterns: [] }] });
    expect(unknown.results[0]?.ok).toBe(true);
  }, 90_000);
});

describe('approving a probed setup', () => {
  it('judges by the latest probe at this commit, not by a probe of the same text elsewhere', async () => {
    const { dir, git, commit: a } = await repoWith({ L1: [junit('ok')] });
    git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '--allow-empty', '-qm', 'same setup, later');
    const b = git('rev-parse', 'HEAD');
    const { journal, close } = ProjectJournal.open(dir, temp('apos-probe-home-'), newEvent);
    try {
      const sha256 = (await probeSetup(dir, a, deps())).sha256;
      const failed = (layer: string, reason: string) => ({
        sha256,
        ok: false,
        results: [{ part: 'app', layer, tool: 't', ok: false, reason }],
      });
      recordProbe(journal, a, failed('L1', 'empty at A'));
      expect(() => prepareApproval(journal, dir, b, jsonCodec)).toThrow(/Chưa probe ở commit này/);
      recordProbe(journal, b, failed('L2', 'runOne at B'));
      expect(() => prepareApproval(journal, dir, b, jsonCodec)).toThrow(/runOne at B/);
      expect(() => prepareApproval(journal, dir, b, jsonCodec)).not.toThrow(/empty at A/);
      // A passing probe at A does not approve B, and a later failing probe at A cancels A's earlier pass.
      recordProbe(journal, a, { sha256, ok: true, results: [] });
      expect(() => prepareApproval(journal, dir, b, jsonCodec)).toThrow(/runOne at B/);
      expect(prepareApproval(journal, dir, a, jsonCodec).commit).toBe(a);
      recordProbe(journal, a, failed('L1', 'broke again'));
      expect(() => prepareApproval(journal, dir, a, jsonCodec)).toThrow(/broke again/);
    } finally {
      close();
    }
  }, 90_000);

  const open = (dir: string) => ProjectJournal.open(dir, temp('apos-probe-home-'), newEvent);
  it('needs a passing probe of exactly this text; an edit after the probe is refused', async () => {
    const { dir, git, commit } = await repoWith({ L1: [junit('ok')] });
    const { journal, close } = open(dir);
    try {
      expect(() => prepareApproval(journal, dir, commit, jsonCodec)).toThrow(/Chưa probe ở commit này/);
      recordProbe(journal, commit, await probeSetup(dir, commit, deps()));
      const pending = prepareApproval(journal, dir, commit, jsonCodec);
      expect(pending).toMatchObject({ commit, version: 1 });

      writeFileSync(
        join(dir, '.apos', 'project.yaml'),
        jsonCodec.stringify({
          schemaVersion: 2,
          parts: { app: { root: '.', layers: { L1: [junit('ok', { id: 'sneaky' })] }, needsHuman: [], forbid: [] } },
        }),
      );
      git('add', '-A');
      git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'edit after probe');
      expect(() => prepareApproval(journal, dir, 'HEAD', jsonCodec)).toThrow(/Chưa probe ở commit này/);

      recordApproval(journal, pending, { by: 'on-behalf', onBehalf: 'item 7' });
      expect(journal.setupHistory().latest).toMatchObject({
        version: 1,
        commit,
        confirmation: { by: 'on-behalf', onBehalf: 'item 7' },
      });
      expect(() => prepareApproval(journal, dir, commit, jsonCodec)).toThrow(/already approved as version 1/);
    } finally {
      close();
    }
  }, 120_000);
  it('refuses a setup whose probe failed and says why, and an unknown commit', async () => {
    const { dir, commit } = await repoWith({ L1: [junit('broken')] });
    const { journal, close } = open(dir);
    try {
      recordProbe(journal, commit, await probeSetup(dir, commit, deps()));
      expect(() => prepareApproval(journal, dir, commit, jsonCodec)).toThrow(
        /latest probe of this setup.*failed.*unreadable/,
      );
      expect(() => prepareApproval(journal, dir, 'nope', jsonCodec)).toThrow(/not a commit/);
    } finally {
      close();
    }
  }, 60_000);
});

it('probes and approves v3 at the exact commit and loads its pinned YAML after checkout changes', async () => {
  const { dir, git } = await repoWith({ L0: [{ id: 'lint', command: 'true', format: 'exit' }] });
  const markerDir = temp('apos-risk-markers-');
  writeFileSync(
    join(dir, 'risk-markers.cjs'),
    `require('node:fs').writeFileSync(require('node:path').join(${JSON.stringify(markerDir)}, process.argv[2]), process.argv[2]);\n`,
  );
  const yaml = yamlCodec
    .stringify({
      schemaVersion: 3,
      parts: { app: { root: '.', layers: {} } },
      system: {
        L5: [
          { id: 'auth-scan', command: 'node risk-markers.cjs auth', format: 'exit' },
          { id: 'data-scan', command: 'node risk-markers.cjs data', format: 'exit' },
        ],
      },
      riskPolicy: {
        lightPaths: ['docs/**'],
        minimums: {},
        tags: {
          auth: { tier: 'high', checks: { submit: ['system.L5.auth-scan'] } },
          migration: { tier: 'high', checks: { close: ['system.L5.data-scan'] } },
        },
        rules: [
          { id: 'auth', tags: ['auth'], when: { paths: ['src/auth/**'] } },
          { id: 'migration', tags: ['migration'], when: { paths: ['migrations/**'] } },
        ],
        signals: {},
      },
    })
    .replace(/\n/g, '\r\n');
  git('config', 'core.autocrlf', 'false');
  writeFileSync(join(dir, '.apos', 'project.yaml'), yaml);
  git('add', '-A');
  git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'risk setup');
  const commit = git('rev-parse', 'HEAD');
  const { journal, close } = ProjectJournal.open(dir, temp('apos-risk-home-'), newEvent);
  try {
    const report = await probeSetup(dir, commit, { codec: yamlCodec, artifactRoot: temp('apos-risk-art-') });
    expect(report.ok).toBe(true);
    expect(readFileSync(join(markerDir, 'auth'), 'utf8')).toBe('auth');
    expect(readFileSync(join(markerDir, 'data'), 'utf8')).toBe('data');
    expect(report.results.map(row => row.tool)).toEqual(expect.arrayContaining(['auth-scan', 'data-scan']));
    expect(report.sha256).toBe(createHash('sha256').update(yaml).digest('hex'));
    recordProbe(journal, commit, report);
    const pending = prepareApproval(journal, dir, commit, yamlCodec);
    expect(pending).toMatchObject({ version: 1, commit, sha256: report.sha256 });
    recordApproval(journal, pending, { by: 'on-behalf', onBehalf: 'item 94' });
    writeFileSync(join(dir, '.apos', 'project.yaml'), 'schemaVersion: 1\n');
    git('add', '-A');
    git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'later setup');
    const checkout = join(temp('apos-risk-clone-'), 'repo');
    execFileSync('git', ['clone', '-q', dir, checkout]);
    expect(execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()).not.toBe(commit);
    expect(loadPinnedSetup(checkout, journal.setupHistory(), 1, yamlCodec)).toMatchObject({
      schemaVersion: 3,
      riskPolicy: { lightPaths: ['docs/**'] },
    });
  } finally {
    close();
  }
}, 60_000);
