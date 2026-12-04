import { afterEach, expect, it, vi } from 'vitest';
import { runInNewContext } from 'node:vm';
import { READABLE } from './page-readable.js';
import { requirementEvidence } from './requirement-evidence.js';
import { spec, gateReport, DELIVERY, proposal } from '../domain/fixtures.test-support.js';
import type { GoalState } from '../domain/transitions.js';
import { removalProject } from '../app/removal.test-support.js';
import { cleanProjects } from '../app/test-lock.test-support.js';
import { LayerGate } from '../app/layer-gate.js';
import { ToolRunner } from '../app/layer-runner.js';
import { readMetric } from '../domain/results/metric.js';
import { parseSetupObject } from '../domain/project-setup.js';
const state = (): GoalState => ({
  spec,
  status: 'executing',
  selected: true,
  evidence: [],
  reviews: [],
  gate: gateReport(),
});
afterEach(() => {
  cleanProjects();
  vi.restoreAllMocks();
});
it('requires actual removal inventory as well as successful absence proof', async () => {
  const p = await removalProject();
  await p.submit(p.commit({ 'src/impl.txt': 'no feature\n' }, 'feature gone but declared old tests remain'));
  const s = p.state();
  expect(s.gate?.checks.find(c => c.checkId === 'APOS-LOCKED')?.status).toBe('pass');
  expect(s.gate?.checks.find(c => c.checkId === 'APOS-INVENTORY')?.status).toBe('fail');
  expect(requirementEvidence(s)[0]?.status).toBe('fail');
}, 60000);
it('requires nonempty mapped lock and result, never package green', () => {
  const s = state();
  s.setupVersion = 1;
  s.gate!.setupVersion = 1;
  expect(requirementEvidence(s)[0]?.status).toBe('missing');
  s.testLock = {
    commit: DELIVERY,
    files: {},
    asserts: {},
    by: 'fixture',
    map: [{ acceptanceId: 'AC-1', part: 'app', layer: 'L2', testIds: ['x'] }],
  };
  expect(requirementEvidence(s)[0]?.status).toBe('missing');
  s.gate!.checks.push({ ...s.gate!.checks[0]!, checkId: 'APOS-LOCKED' });
  expect(requirementEvidence(s)[0]?.status).toBe('pass');
});
it('accepts only exact immediate Solo red counter identity, then stales later attempts and commits', () => {
  const s = state();
  s.proposal = proposal;
  s.gate = gateReport(DELIVERY, 'red');
  const pkg = {
    spec: { id: 'WP-MAIN', version: 1, acceptance: [] },
    status: 'red',
    attempts: 1,
    submission: { commit: DELIVERY },
    gate: s.gate,
  };
  s.packages = { 'WP-MAIN': pkg as never };
  expect(requirementEvidence(s)[0]?.status).toBe('fail');
  pkg.attempts = 2;
  expect(requirementEvidence(s)[0]?.status).toBe('stale');
  pkg.attempts = 1;
  pkg.submission.commit = 'c'.repeat(40);
  expect(requirementEvidence(s)[0]?.status).toBe('stale');
  pkg.submission.commit = DELIVERY;
  pkg.gate = { ...pkg.gate, gateId: 'OTHER' };
  expect(requirementEvidence(s)[0]?.status).toBe('stale');
});
it('requires every explicit check alongside close proof, and exact successful metric names', () => {
  const s = state();
  s.verifiedCommit = DELIVERY;
  s.spec = {
    ...spec,
    acceptance: [
      {
        ...spec.acceptance[0]!,
        proof: 'benchmark',
        benchmark: { tool: 'app.L5.bench', metric: 'p95', op: '<=', value: 100 },
      },
    ],
  };
  s.closeGate = {
    ...gateReport(),
    phase: 'close',
    checks: [{ ...gateReport().checks[0]!, checkId: 'app.L5.bench', metric: { name: 'p95', value: 90 } }],
  };
  expect(requirementEvidence(s)[0]?.status).toBe('pass');
  s.gate!.checks[0]!.status = 'fail';
  expect(requirementEvidence(s)[0]?.status).toBe('fail');
  s.gate!.checks = [];
  expect(requirementEvidence(s)[0]?.status).toBe('missing');
  s.gate = gateReport();
  s.closeGate.checks[0]!.metric!.name = 'other';
  expect(requirementEvidence(s)[0]?.status).toBe('missing');
});
it('retains raw fail/manual details while stale aggregate wins', () => {
  for (const status of ['fail', 'manual-pending'] as const) {
    const s = state();
    s.gate!.sourceSha256 = '0'.repeat(64);
    s.gate!.checks[0]!.status = status;
    s.gate!.checks[0]!.reason = 'exact actionable detail';
    expect(requirementEvidence(s)[0]?.criteria[0]?.checks[0]).toMatchObject({
      status: 'stale',
      freshness: 'stale',
      recordedStatus: status,
      reason: 'exact actionable detail',
    });
  }
});
it('preserves empty nested paths, zero, null and malformed text', () => {
  const rows = runInNewContext(READABLE + ';summarizeRecord(input,"notice").rows', {
    input: { nested: { empty: {}, list: [] }, zero: 0, nil: null, broken: '{broken' },
  });
  expect(rows).toEqual([
    ['nested', ['empty: {}', 'list: []']],
    ['zero', ['0']],
    ['nil', ['null']],
    ['broken', ['{broken']],
  ]);
});
it('does not remove natural source semantics from readable titles', () => {
  const original = [
    'Support 24/7 access',
    'Offer read/write access',
    'Choose A/B testing',
    'Keep package.json valid',
    'Never run apos reset without approval',
  ];
  const result = original.map(input => {
    const shown = runInNewContext(READABLE + ';humanText(input)', { input });
    return shown;
  });
  expect(result).toEqual(original);
});
it('native LayerGate metric ordering does not misattribute a setup-only failure to the passed criterion', () => {
  const s = state();
  s.verifiedCommit = DELIVERY;
  s.spec = {
    ...spec,
    acceptance: [
      {
        ...spec.acceptance[0]!,
        checkIds: [],
        proof: 'benchmark',
        benchmark: { tool: 'app.L5.bench', metric: 'p95', op: '<=', value: 100 },
      },
    ],
  };
  const parsed = parseSetupObject({
    schemaVersion: 2,
    parts: {
      app: {
        root: '.',
        layers: {
          L5: [
            {
              id: 'bench',
              command: 'benchmark {report}',
              format: 'metric',
              runs: 1,
              metric: 'throughput',
              threshold: { op: '>=', value: 1000 },
            },
          ],
        },
      },
    },
    floor: { close: ['L5'] },
  });
  if (parsed.version !== 2) throw new Error('fixture setup');
  const runner = new ToolRunner('/tmp', { artifactRoot: '/tmp/apos-fix-review-unused' });
  vi.spyOn(runner, 'run').mockImplementation((_head, tool) => ({
    exec: { exitCode: 0, timedOut: false, output: '' },
    report: readMetric(JSON.stringify({ p95: 90 }), tool.metric),
  }));
  const checks = new LayerGate({ runner, loadSetup: () => parsed.setup }).run(s, {
    stage: 'close',
    scope: spec.id,
    head: DELIVERY,
    base: 'b'.repeat(40),
    changed: [],
  }).checks;
  expect(checks.map(c => [c.checkId, c.status, c.metric?.name])).toEqual([
    ['app.L5.bench', 'unverifiable', undefined],
    ['app.L5.bench:p95', 'pass', 'p95'],
  ]);
  s.closeGate = { ...gateReport(), phase: 'close', result: 'red', checks };
  expect(requirementEvidence(s)[0]?.status).toBe('pass');
  expect(requirementEvidence(s)[0]?.criteria[0]?.relatedToolChecks).toContainEqual(
    expect.objectContaining({ id: 'app.L5.bench', recordedStatus: 'unverifiable', reason: checks[0]!.reason }),
  );
  expect(s.closeGate.result).toBe('red');
});
it('prefers exact metric evidence over a premeasurement failure of the setup-only metric', () => {
  const s = state();
  s.verifiedCommit = DELIVERY;
  s.spec = {
    ...spec,
    acceptance: [
      {
        ...spec.acceptance[0]!,
        checkIds: [],
        proof: 'benchmark',
        benchmark: { tool: 'app.L5.bench', metric: 'p95', op: '<=', value: 100 },
      },
    ],
  };
  // Native LayerGate prepends setup's own metric when it has a separate threshold.
  s.closeGate = {
    ...gateReport(),
    phase: 'close',
    result: 'red',
    checks: [
      {
        ...gateReport().checks[0]!,
        checkId: 'app.L5.bench',
        status: 'fail',
        reason: 'setup-only throughput command exited 2',
      },
      {
        ...gateReport().checks[0]!,
        checkId: 'app.L5.bench:p95',
        metric: { name: 'p95', value: 90 },
        reason: 'p95 passed',
      },
    ],
  };
  expect(requirementEvidence(s)[0]?.criteria[0]?.checks[0]).toMatchObject({
    id: 'app.L5.bench:p95',
    status: 'pass',
    reason: 'p95 passed',
  });
  expect(requirementEvidence(s)[0]?.criteria[0]?.relatedToolChecks).toContainEqual(
    expect.objectContaining({ id: 'app.L5.bench', status: 'fail', reason: 'setup-only throughput command exited 2' }),
  );
});
