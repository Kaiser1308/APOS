import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { GateSamples, type Sample, type SampleRequest } from './gate-samples.js';
import { ToolRunner } from './layer-runner.js';
import { ShellExecutor, type CommandExecutor } from './shell-executor.js';
import type { LayerSpec } from '../domain/project-setup.js';
import { parseSetupObject } from '../domain/project-setup.js';
import { cleanupRiskFixtures, riskFixture } from './risk-runtime.test-support.js';
import { GateService } from './gate-service.js';
import { GitWorktreeFactory } from './gate-workspace.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanupRiskFixtures();
});

it('requires equivalent setup, effective invocation, scope and sample for a hit', () => {
  // An eligible read checks out first to identify prepared dependencies; these commits are not real.
  vi.spyOn(GitWorktreeFactory.prototype, 'checkout').mockReturnValue({ path: '.', dispose: () => {} });
  const plain: CommandExecutor = { shell: '/bin/sh', run: () => ({ exitCode: 0, timedOut: false, output: '' }) };
  const runner = (executor: CommandExecutor, timeoutMs = 1000) => {
    const r = new ToolRunner('.', { artifactRoot: '.', executor, timeoutMs });
    vi.spyOn(r, 'run').mockImplementation(() => ({
      runId: randomUUID(),
      exec: { exitCode: 0, timedOut: false, output: '' },
      reusable: true,
    }));
    return r;
  };
  const shell = new ShellExecutor();
  const known = runner(shell);
  const opaque = runner(plain);
  const tool: LayerSpec = { id: 'unit', command: 'node tests.js {report}', format: 'junit', shareInGate: true };
  const request: SampleRequest = {
    gate: new GateSamples<Sample>(),
    slot: 0,
    side: 'base',
    setup: 'setup1',
    evidence: [],
  };
  const commit = '1'.repeat(40);
  const read = (r = known, t = tool, req = request, ref = commit, root = '.', part = 'app', layer = 'L1') => {
    r.layerTests(ref, part, root, layer, [t], undefined, req);
    return req.evidence.at(-1)!.runId;
  };
  const first = read();
  expect(read()).toBe(first);
  expect(read(opaque)).not.toBe(read(opaque));
  const unknownSetup = { ...request, setup: '' };
  expect(read(known, tool, unknownSetup)).not.toBe(read(known, tool, unknownSetup));
  const changedRuntime = runner({ ...plain, executionContext: () => 'other runtime and shell' });
  expect(read(changedRuntime)).not.toBe(first);
  expect(read(runner(shell, 500))).not.toBe(first);
  expect(read(known, { ...tool, format: 'apos-json' })).not.toBe(first);
  expect(read(known, { ...tool, command: 'node another.js {report}' })).not.toBe(first);
  expect(read(known, tool, { ...request, setup: 'setup2' })).not.toBe(first);
  expect(read(known, tool, { ...request, side: 'delivery' })).not.toBe(first);
  expect(read(known, tool, request, commit, 'sub')).not.toBe(first);
  expect(read(known, tool, request, commit, '.', 'other')).not.toBe(first);
  expect(read(known, tool, request, commit, '.', 'app', 'L2')).not.toBe(first);
  for (const cmd of [
    'node tests.js /tmp/input {report}',
    'node ../external.js {report}',
    'node {apos}/tool.js {report}',
    'node tests.js "$UNDECLARED" {report}',
  ]) {
    const external = { ...tool, command: cmd };
    expect(read(known, external)).not.toBe(read(known, external));
  }
  expect(read(known, tool, request, 'HEAD')).not.toBe(read(known, tool, request, 'HEAD'));
});

it('shares a v3 pinned risk-required test while retaining the risk verdict', () => {
  const p = riskFixture();
  const doc = JSON.parse(readFileSync(join(p.dir, '.apos/project.yaml'), 'utf8'));
  const tool = { id: 'unit', format: 'junit', command: 'node unit.cjs {report}', shareInGate: true, unknownField: 1 };
  doc.parts.app.layers.L1 = [tool];
  doc.riskPolicy.tags.auth.checks.submit = ['app.L1.unit'];
  const parsed = parseSetupObject(doc);
  if (parsed.version !== 3) throw new Error('expected schema v3');
  expect(parsed.setup.parts.app!.layers.L1![0]).not.toHaveProperty('unknownField');
  for (const invalid of [null, 1, 'true']) {
    const copy = structuredClone(doc);
    copy.parts.app.layers.L1[0].shareInGate = invalid;
    expect(() => parseSetupObject(copy)).toThrow(/shareInGate/);
  }
  const text = JSON.stringify(doc);
  p.put('.apos/project.yaml', text);
  p.put(
    'unit.cjs',
    `require('fs').writeFileSync(process.argv[2], '<testsuite><testcase classname="A" name="a"><failure message="red"/></testcase></testsuite>')`,
  );
  const base = p.commit();
  p.pin.commit = base;
  p.pin.sha256 = createHash('sha256').update(text).digest('hex');
  p.put('auth/key', 'changed');
  const head = p.commit();
  const gate = new GateService(p.store, {
    artifactRoot: p.artifacts,
    assurance: p.assurance,
    inspector: p.inspector,
    sourceDigest: () => p.state.spec.source.sha256,
  });
  const report = gate.runPackage(p.state.spec.id, 'WP-MAIN', p.dir, head, base);
  expect(report.riskAssessment?.tags).toContain('auth');
  const layer = report.checks.find(check => check.checkId === 'app.L1.unit');
  expect(layer?.status).toBe('fail');
  expect(layer?.executions?.map(source => source.runId)).toEqual(
    report.checks.find(check => check.checkId === 'APOS-INVENTORY')?.executions?.map(source => source.runId),
  );
});
