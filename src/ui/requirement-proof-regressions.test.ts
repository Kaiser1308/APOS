import { afterEach, expect, it } from 'vitest';
import { requirementEvidence } from './requirement-evidence.js';
import { spec, gateReport, DELIVERY, proposal } from '../domain/fixtures.test-support.js';
import type { GoalState } from '../domain/transitions.js';
import { applyEvent } from '../domain/transitions.js';
import { removalProject } from '../app/removal.test-support.js';
import { cleanProjects } from '../app/test-lock.test-support.js';
import { newEvent } from '../app/events.js';
afterEach(cleanProjects);
it('does not pass a removed requirement when its real locked absence test fails', async () => {
  const p = await removalProject();
  await p.submit(p.commit({ 'tests/unit/old.t': null }, 'tests gone but feature stays'));
  const s = p.state();
  expect(s.gate?.checks.find(c => c.checkId === 'CHK-1')?.status).toBe('pass');
  expect(s.gate?.checks.find(c => c.checkId === 'APOS-LOCKED')?.status).toBe('fail');
  expect(requirementEvidence(s)[0]?.status).toBe('fail');
  expect(requirementEvidence(s)[0]?.criteria[0]?.checks.some(c => c.id === 'APOS-LOCKED')).toBe(true);
}, 60000);
it('passes the complete real removal proof after the feature and declared old tests are gone', async () => {
  const p = await removalProject();
  await p.submit(
    p.commit({ 'tests/unit/old.t': null, 'src/impl.txt': 'no feature\n' }, 'remove feature and declared tests'),
  );
  expect(p.state().gate?.result).toBe('green');
  expect(requirementEvidence(p.state())[0]?.status).toBe('pass');
}, 60000);
it('stales old red Multi-WP evidence after a valid later package retry', () => {
  const submission = { commit: 'c'.repeat(40), base: 'b'.repeat(40), by: 'fixture' };
  const pkg = {
    spec: {
      id: 'WP-A',
      goalId: spec.id,
      goalVersion: 1,
      version: 1,
      owner: 'fixture',
      outcome: 'fixture',
      scope: ['x'],
      exclusions: [],
      dependencies: [],
      interfaces: ['x@v1'],
      acceptance: [{ id: 'PA-1', text: 'criterion', goalAcceptanceId: 'AC-1', checkIds: ['CHK-1'] }],
      integration: 'fixture',
    },
    status: 'submitted' as const,
    attempts: 0,
    submission,
  };
  let s: GoalState = {
    spec,
    status: 'executing',
    selected: true,
    evidence: [],
    reviews: [],
    proposal: { ...proposal, mode: 'multi-wp' },
    packages: { 'WP-A': pkg, 'WP-B': { ...pkg, spec: { ...pkg.spec, id: 'WP-B' }, status: 'green' } },
  };
  const old = gateReport(DELIVERY, 'red', spec, 'WP-A@1:0|WP-B@1:0');
  old.checks[0]!.status = 'pass';
  old.checks.push({ ...old.checks[0]!, checkId: 'OTHER', status: 'fail' });
  s = applyEvent(s, newEvent(spec.id, 'gate-recorded', old));
  s = applyEvent(
    s,
    newEvent(spec.id, 'package-gate-recorded', {
      packageId: 'WP-A',
      report: gateReport(submission.commit, 'red', spec, 'WP-A@1:0'),
    }),
  );
  expect(requirementEvidence(s)[0]?.status).toBe('stale');
});
it('does not turn a combined lock failure into a false failure of an unrelated criterion', () => {
  const goal = { ...spec, acceptance: [...spec.acceptance, { ...spec.acceptance[0]!, id: 'AC-2' }] };
  const gate = gateReport(DELIVERY, 'red', goal);
  gate.checks[0]!.status = 'pass';
  gate.checks.push({ ...gate.checks[0]!, checkId: 'APOS-LOCKED', status: 'fail', reason: 'A locked test failed' });
  const s: GoalState = {
    spec: goal,
    status: 'executing',
    selected: true,
    evidence: [],
    reviews: [],
    gate,
    testLock: {
      commit: DELIVERY,
      files: {},
      asserts: {},
      by: 'synthetic',
      map: [
        { acceptanceId: 'AC-1', part: 'app', layer: 'L2', testIds: ['first'] },
        { acceptanceId: 'AC-2', part: 'app', layer: 'L2', testIds: ['second'] },
      ],
    },
  };
  expect(requirementEvidence(s)[0]?.criteria.map(c => c.status)).toEqual(['unverifiable', 'unverifiable']);
  gate.checks[1]!.status = 'pass';
  gate.checks.push({ ...gate.checks[0]!, checkId: 'UNRELATED', status: 'fail' });
  expect(requirementEvidence(s)[0]?.status).toBe('pass');
});
it('retains stale recorded failure and manual outcome with the original reason', () => {
  for (const outcome of ['fail', 'manual-pending'] as const) {
    const gate = { ...gateReport(DELIVERY, 'red'), sourceSha256: '0'.repeat(64) };
    gate.checks[0] = { ...gate.checks[0]!, status: outcome, reason: 'Actual actionable reason' };
    const s: GoalState = { spec, status: 'executing', selected: true, evidence: [], reviews: [], gate };
    expect(requirementEvidence(s)[0]?.criteria[0]?.checks[0]).toMatchObject({
      status: 'stale',
      freshness: 'stale',
      recordedStatus: outcome,
      reason: 'Actual actionable reason',
    });
  }
});
it('keeps all declared checks and resolves premeasurement tool failures in demand order', () => {
  const goal = {
    ...spec,
    acceptance: [
      {
        ...spec.acceptance[0]!,
        proof: 'benchmark' as const,
        benchmark: { tool: 'app.L5.bench', metric: 'p95', op: '<=' as const, value: 100 },
      },
      {
        ...spec.acceptance[0]!,
        id: 'AC-2',
        checkIds: [],
        proof: 'benchmark' as const,
        benchmark: { tool: 'app.L5.bench', metric: 'p99', op: '<=' as const, value: 200 },
      },
    ],
  };
  const s: GoalState = {
    spec: goal,
    status: 'verified',
    selected: true,
    evidence: [],
    reviews: [],
    verifiedCommit: DELIVERY,
    gate: gateReport(DELIVERY, 'red', goal),
  };
  s.closeGate = {
    ...gateReport(),
    phase: 'close',
    checks: [
      { checkId: 'app.L5.bench', status: 'fail', reason: 'exit 2', base: [], delivery: [], newFailures: [] },
      {
        checkId: 'app.L5.bench:p99',
        status: 'unverifiable',
        reason: 'timeout',
        base: [],
        delivery: [],
        newFailures: [],
      },
    ],
  };
  const result = requirementEvidence(s)[0]!;
  expect(result.criteria[0]?.checks.map(c => c.id)).toEqual(['CHK-1', 'app.L5.bench']);
  expect(result.criteria[0]?.checks[1]).toMatchObject({ status: 'fail', reason: 'exit 2' });
  expect(result.criteria[1]?.checks[0]).toMatchObject({ status: 'unverifiable', reason: 'timeout' });
});
