// Run after npm run build, from the repo root. Each scenario owns a temporary project.
import assert from 'node:assert/strict';
import { cpSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { testingProject, setupDocument, goodTests, RUNNER } from '../dist/app/test-lock.test-support.js';
import { spec } from '../dist/domain/fixtures.test-support.js';
import { ToolRunner } from '../dist/app/layer-runner.js';
import {
  abba,
  cleanSharing,
  implementation,
  scenarios,
  soloProject,
} from '../dist/app/gate-run-sharing.test-support.js';
import { AssuranceService } from '../dist/app/assurance-service.js';
import { GateService } from '../dist/app/gate-service.js';
import { GitCommitInspector } from '../dist/app/integration.js';
import { ShellExecutor } from '../dist/app/shell-executor.js';
import { npmVersion, treeFingerprint } from '../dist/app/dependency-fingerprint.js';

const rows = [];
// Time the existing synchronous shell boundary, including launch and wait. No Git calls are added.
const timings = new Map();
const toolTimes = new Map();
const toolRun = ToolRunner.prototype.run;
ToolRunner.prototype.run = function (...args) {
  const start = performance.now();
  const result = toolRun.apply(this, args);
  const id = result.runId;
  if (id) toolTimes.set(id, performance.now() - start);
  return result;
};
const byGate = new WeakMap();
const gateRun = GateService.prototype.runPackage;
GateService.prototype.runPackage = function (...args) {
  timings.clear();
  toolTimes.clear();
  const report = gateRun.apply(this, args);
  byGate.set(report, { process: new Map(timings), tool: new Map(toolTimes) });
  return report;
};
const run = ShellExecutor.prototype.run;
ShellExecutor.prototype.run = function (command, ...args) {
  const started = performance.now();
  const result = run.call(this, command, ...args);
  const id = /runs[/\\]([a-f0-9-]{36})[/\\]report/.exec(command)?.[1];
  if (id) timings.set(id, performance.now() - started);
  return result;
};

function record(name, traced, { head, base, sides }) {
  const plan = sides[0].report.layers;
  const verdicts = report => report.checks.map(({ checkId, status, reason }) => ({ checkId, status, reason }));
  for (const [i, { report, runs, wallMs }] of sides.entries()) {
    assert.deepEqual(report.layers, plan);
    assert.deepEqual(verdicts(report), verdicts(sides[0].report));
    const sources = report.checks.flatMap(({ checkId, executions }) =>
      (executions ?? []).map(source => ({ checkId, ...source })),
    );
    const ids = new Set(sources.map(source => source.runId));
    if (traced && runs) assert.deepEqual(ids, new Set(runs.map(run => run.id)));
    const times = byGate.get(report);
    assert.deepEqual(ids, new Set(times.process.keys()));
    const toolMs = [...times.tool.values()].reduce((total, ms) => total + ms, 0);
    let processMs = 0;
    for (const id of ids) {
      assert(times.process.has(id));
      processMs += times.process.get(id);
    }
    rows.push({
      name,
      traced,
      side: 'ABBA'[i],
      base,
      head,
      verdict: report.result,
      wallMs,
      processMs,
      prepAndReportMs: toolMs - processMs,
      remainingMs: wallMs - toolMs,
      processes: ids.size,
      plan,
      checks: verdicts(report),
      sources,
    });
  }
}

async function representative(red) {
  const subset = ['cost', 'platform', 'digest', 'metrics', 'checkpoint'];
  const files = {};
  for (const name of subset)
    for (const suffix of ['.mjs', '.test.mjs']) {
      const path = 'benchmark/' + name + suffix;
      files[path] = readFileSync(path, 'utf8');
    }
  const command =
    'node --test --test-reporter=junit --test-reporter-destination={report} ' +
    subset.map(name => 'benchmark/' + name + '.test.mjs').join(' ');
  const p = await soloProject({
    traced: false,
    files,
    paths: ['src/**', 'benchmark/**'],
    layers: trace => ({
      L1: [{ id: 'unit', format: 'junit', command }],
      L2: [trace.tool('acceptance', 'tests/acceptance')],
    }),
  });
  const delivery = { ...implementation };
  if (red)
    delivery['benchmark/cost.test.mjs'] =
      files['benchmark/cost.test.mjs'] + "\nit('introduced failure', () => assert.fail('broken'));\n";
  const head = p.commit(delivery);
  paired(p, head, 'APOS benchmark suite ' + (red ? 'red' : 'green'), red);
}

function paired(p, head, name, red, processes) {
  const sides = [];
  for (const share of [false, true, true, false]) {
    const assurance = new AssuranceService({
      repo: p.dir,
      runner: p.runner,
      inspector: new GitCommitInspector(),
      loadSetup: state => {
        const setup = p.loadSetup(state);
        for (const tools of Object.values(setup.parts.app.layers)) for (const tool of tools) tool.shareInGate = share;
        return setup;
      },
    });
    const gate = new GateService(p.journal, { artifactRoot: p.artifacts, assurance });
    const start = performance.now();
    const report = gate.runPackage(p.goalId, 'WP-MAIN', p.dir, head, p.lockCommit);
    sides.push({ report, wallMs: performance.now() - start });
  }
  assert.equal(sides[0].report.result, red ? 'red' : 'green');
  record(name, false, { head, base: p.lockCommit, sides });
  if (processes)
    assert.deepEqual(
      rows.slice(-4).map(row => row.processes),
      processes,
    );
}

// APOS's ordinary Node preparation copies the source checkout's mutable module tree.
// Measure the conservative fallback with real Vitest and the repository lockfile.
async function preparedSuite() {
  const files = {};
  const tracked = execFileSync(
    'git',
    [
      'ls-files',
      'src/domain',
      'package.json',
      'package-lock.json',
      'vitest.config.ts',
      'src/test-setup.ts',
      '.gitignore',
    ],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n');
  for (const path of tracked) files[path] = readFileSync(path, 'utf8');
  files['runner.cjs'] = RUNNER;
  const setup = structuredClone(setupDocument);
  setup.parts.app.layers.L1[0].command =
    'npx vitest run src/domain/layer-verdict.test.ts src/domain/risk-policy.test.ts --reporter=junit --outputFile={report}';
  setup.parts.app.layers.L2[0].command = 'node runner.cjs {report} tests/acceptance';
  const goal = { ...spec, checks: [{ ...spec.checks[0], command: 'node -e "process.exit(0)"' }] };
  const p = await testingProject({ setup, files, goal });
  cpSync('node_modules', join(p.dir, 'node_modules'), { recursive: true, verbatimSymlinks: true });
  const lockCommit = p.commit(goodTests(p.goalId), 'tests');
  const locked = await p.service.submit(p.goalId, lockCommit, 'tester');
  assert(locked.ok, locked.problems.join('; '));
  const head = p.commit(implementation);
  // The copied tree is identified by content, so the inventory and layer gate share like a commit without modules.
  paired({ ...p, lockCommit }, head, 'APOS Vitest with copied modules', false, [8, 5, 5, 8]);
  // What one sharing consumer pays to identify the tree it received (run per eligible read).
  for (let i = 0; i < 3; i++) {
    let started = performance.now();
    treeFingerprint(join(p.dir, 'node_modules'));
    const treeMs = performance.now() - started;
    started = performance.now();
    assert(npmVersion(p.dir));
    rows.push({ name: 'dependency identity cost', treeMs, npmMs: performance.now() - started });
  }
}

try {
  for (const name of Object.keys(scenarios))
    for (const traced of [true, false]) {
      record(name, traced, await abba(name, { traced }));
      cleanSharing();
    }
  for (const red of [false, true]) {
    await representative(red);
    cleanSharing();
  }
  await preparedSuite();
  console.log(JSON.stringify(rows));
} finally {
  GateService.prototype.runPackage = gateRun;
  ToolRunner.prototype.run = toolRun;
  ShellExecutor.prototype.run = run;
  cleanSharing();
}
