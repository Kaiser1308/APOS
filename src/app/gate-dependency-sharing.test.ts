import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { GateSamples, type Sample, type SampleRequest } from './gate-samples.js';
import { ToolRunner } from './layer-runner.js';
import type { LayerSpec } from '../domain/project-setup.js';

const dirs: string[] = [];
const path = process.env.PATH;
afterEach(() => {
  process.env.PATH = path;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const REPORT = '<testsuite><testcase classname="A" name="a"></testcase></testsuite>';
/** Writes the report and, like Vitest, a cache file into the node_modules of its own checkout. */
const UNIT = `const fs = require('fs');
fs.mkdirSync('node_modules/.vite', { recursive: true });
fs.writeFileSync('node_modules/.vite/results.json', String(Date.now() + Math.random()));
fs.writeFileSync(process.argv[2], ${JSON.stringify(REPORT)});`;
/** A lockfile without registry dependencies, so `npm ci` needs no network. */
const LOCK = JSON.stringify(
  {
    name: 'fixture',
    version: '1.0.0',
    lockfileVersion: 3,
    requires: true,
    packages: { '': { name: 'fixture', version: '1.0.0' } },
  },
  null,
  2,
);

function nodeProject(options: { committedModules?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'apos-dependency-sharing-'));
  const artifacts = mkdtempSync(join(tmpdir(), 'apos-dependency-sharing-artifacts-'));
  dirs.push(dir, artifacts);
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'deps@example.test');
  git('config', 'user.name', 'Deps Test');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fixture', version: '1.0.0', private: true }));
  writeFileSync(join(dir, 'package-lock.json'), LOCK);
  writeFileSync(join(dir, 'unit.cjs'), UNIT);
  mkdirSync(join(dir, 'node_modules', 'dep'), { recursive: true });
  writeFileSync(join(dir, 'node_modules', 'dep', 'index.js'), 'module.exports = 1;\n');
  if (!options.committedModules) writeFileSync(join(dir, '.gitignore'), 'node_modules\n');
  git('add', '-A');
  git('commit', '-qm', 'test');
  return { dir, artifacts, commit: git('rev-parse', 'HEAD') };
}

const tool: LayerSpec = { id: 'unit', command: 'node unit.cjs {report}', format: 'junit', shareInGate: true };

/** Full-layer reads of one tool, commit and slot in one gate; `between` changes the world after the first. */
function twoReads(project = nodeProject(), between: () => void = () => {}) {
  const runner = new ToolRunner(project.dir, { artifactRoot: project.artifacts, timeoutMs: 120_000 });
  const gate = new GateSamples<Sample>();
  const read = () => {
    const request: SampleRequest = { gate, setup: 'setup1', side: 'base', slot: 0, evidence: [] };
    const result = runner.layerTests(project.commit, 'app', '.', 'L1', [tool], undefined, request);
    expect(result.problems).toEqual([]);
    return request.evidence[0]!;
  };
  const first = read();
  between();
  return [first, read()] as const;
}

it('shares a sample when the copied dependency tree is the same, though the first run wrote node_modules/.vite', () => {
  const [first, second] = twoReads();
  expect(second.runId).toBe(first.runId);
  expect(second.reason).toBe('same full-layer execution inputs and sample');
});

it('runs independently when a file in the main checkout node_modules changes, at the same size', () => {
  const project = nodeProject();
  const [first, second] = twoReads(project, () =>
    writeFileSync(join(project.dir, 'node_modules', 'dep', 'index.js'), 'module.exports = 2;\n'),
  );
  expect(second.runId).not.toBe(first.runId);
});

it('runs independently when a cache directory in the main checkout node_modules changes', () => {
  const project = nodeProject();
  const [first, second] = twoReads(project, () => {
    mkdirSync(join(project.dir, 'node_modules', '.vite'), { recursive: true });
    writeFileSync(join(project.dir, 'node_modules', '.vite', 'results.json'), '{}');
  });
  expect(second.runId).not.toBe(first.runId);
});

it('runs independently when the main checkout package-lock.json changes', () => {
  const project = nodeProject();
  const [first, second] = twoReads(project, () => writeFileSync(join(project.dir, 'package-lock.json'), `${LOCK}\n\n`));
  expect(second.runId).not.toBe(first.runId);
});

it.skipIf(process.platform === 'win32')('runs independently when npm on PATH reports another version', () => {
  const bin = mkdtempSync(join(tmpdir(), 'apos-dependency-sharing-npm-'));
  dirs.push(bin);
  const npm = (version: string) => {
    writeFileSync(join(bin, 'npm'), `#!/bin/sh\necho ${version}\n`);
    chmodSync(join(bin, 'npm'), 0o755);
  };
  npm('10.0.0');
  process.env.PATH = `${bin}${delimiter}${path}`;
  const [first, second] = twoReads(nodeProject(), () => npm('11.0.0'));
  expect(process.env.PATH).toBe(`${bin}${delimiter}${path}`);
  expect(second.runId).not.toBe(first.runId);
});

it('runs every sample independently when dependencies are installed with npm ci', () => {
  const project = nodeProject();
  rmSync(join(project.dir, 'node_modules'), { recursive: true, force: true });
  const [first, second] = twoReads(project);
  expect(second.runId).not.toBe(first.runId);
});

it('keeps sharing a commit whose node_modules is committed', () => {
  const [first, second] = twoReads(nodeProject({ committedModules: true }));
  expect(second.runId).toBe(first.runId);
});
