import { expect, it } from 'vitest';
import { spec, gateReport, DELIVERY } from '../domain/fixtures.test-support.js';
import type { GoalState } from '../domain/transitions.js';
import { requirementEvidence } from './requirement-evidence.js';
const state = (): GoalState => ({ spec, status: 'executing', selected: true, evidence: [], reviews: [] });
it('keeps mapped but unrun requirements unverified', () => {
  expect(requirementEvidence(state())[0]).toMatchObject({
    status: 'missing',
    criteria: [{ id: 'AC-1', status: 'missing' }],
  });
});
it('links explicitly mapped package evidence without promoting it to Goal evidence', () => {
  const s = state();
  s.packages = {
    'WP-A': {
      spec: {
        id: 'WP-A',
        goalId: spec.id,
        goalVersion: 1,
        version: 1,
        owner: 'fixture',
        outcome: 'synthetic',
        scope: ['test'],
        exclusions: [],
        dependencies: [],
        interfaces: ['api@v1'],
        integration: 'synthetic',
        acceptance: [{ id: 'PA-1', text: 'Package criterion', goalAcceptanceId: 'AC-1', checkIds: ['CHK-1'] }],
      },
      status: 'green',
      attempts: 0,
      gate: gateReport(),
    },
  };
  expect(requirementEvidence(s)[0]).toMatchObject({
    status: 'missing',
    criteria: [{ packages: [{ id: 'WP-A', commit: DELIVERY, acceptance: [{ text: 'Package criterion' }] }] }],
  });
});
it('requires every bound check and criterion, and retains the exact commit', () => {
  const s = state();
  s.gate = gateReport();
  expect(requirementEvidence(s)[0]).toMatchObject({
    status: 'pass',
    criteria: [{ checks: [{ id: 'CHK-1', commit: DELIVERY, status: 'pass' }] }],
  });
  s.spec = { ...spec, acceptance: [...spec.acceptance, { ...spec.acceptance[0]!, id: 'AC-2', checkIds: ['CHK-2'] }] };
  expect(requirementEvidence(s)[0]?.status).toBe('missing');
});
it('does not reuse stale source, version, setup or commit evidence', () => {
  for (const change of [{ goalVersion: 2 }, { sourceSha256: '0'.repeat(64) }, { setupVersion: 2 }]) {
    const s = state();
    s.gate = { ...gateReport(), ...change };
    expect(requirementEvidence(s)[0]?.status).toBe('stale');
  }
  const s = state();
  s.gate = gateReport();
  s.verifiedCommit = 'c'.repeat(40);
  expect(requirementEvidence(s)[0]?.status).toBe('stale');
});
it('reads benchmark metrics only from matching close-stage evidence and keeps scan missing', () => {
  const s = state();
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
  s.gate = gateReport();
  s.verifiedCommit = DELIVERY;
  expect(requirementEvidence(s)[0]?.status).toBe('missing');
  s.closeGate = {
    ...gateReport(),
    phase: 'close',
    checks: [
      {
        checkId: 'app.L5.bench',
        status: 'pass',
        reason: 'p95 <= 100',
        base: [],
        delivery: [],
        newFailures: [],
        metric: { name: 'p95', value: 90 },
      },
    ],
  };
  expect(requirementEvidence(s)[0]).toMatchObject({
    status: 'pass',
    criteria: [{ checks: [{ id: 'app.L5.bench', scope: 'close' }] }],
  });
  s.closeGate.checks[0]!.metric!.name = 'other';
  expect(requirementEvidence(s)[0]?.status).toBe('missing');
  s.spec = {
    ...spec,
    acceptance: [
      { ...spec.acceptance[0]!, checkIds: [], proof: 'scan', scan: { tool: 'app.L5.scan', failOn: 'error' } },
    ],
  };
  expect(requirementEvidence(s)[0]?.status).toBe('missing');
});
it('keeps failed, manual, unverifiable, excluded and removed evidence distinct', () => {
  const s = state();
  s.gate = gateReport(DELIVERY, 'red');
  expect(requirementEvidence(s)[0]?.status).toBe('fail');
  s.gate = gateReport();
  s.gate.checks[0]!.status = 'unverifiable';
  expect(requirementEvidence(s)[0]?.status).toBe('unverifiable');
  s.gate.checks[0]!.status = 'manual-pending';
  expect(requirementEvidence(s)[0]?.status).toBe('manual');
  s.spec = {
    ...spec,
    requirements: [{ ...spec.requirements[0]!, disposition: 'excluded', exclusion: { kind: 'out-of-scope' } }],
  };
  expect(requirementEvidence(s)[0]?.status).toBe('out-of-scope');
  s.spec = { ...spec, acceptance: [{ ...spec.acceptance[0]!, proof: 'removed' }] };
  expect(requirementEvidence(s)[0]?.criteria[0]?.proof).toBe('removed');
});
