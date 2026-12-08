import { describe, expect, it } from 'vitest';
import { applyEvent, SOLO_PACKAGE_ID, type GoalEvent, type GoalState } from './transitions.js';
import { approval, BASE, DELIVERY, gateReport, proposal, spec } from './fixtures.test-support.js';
import { riskEvidenceId, riskExecutionIdentity, type RiskEvidence } from './risk-evidence.js';
import type { TestLock } from './test-lock.js';

let counter = 0;
const event = (type: string, data?: unknown): GoalEvent => ({
  id: `EV-${++counter}`,
  goalId: spec.id,
  type: type as GoalEvent['type'],
  data,
  at: '2026-11-07T00:00:00.000Z',
});
const risk = { level: 'normal' as const, reason: 'impact' };
const manualSpec = { ...spec, acceptance: [{ ...spec.acceptance[0]!, proof: 'manual' as const }] };
const planned = (extra: Partial<GoalState> = {}): GoalState => ({
  spec,
  status: 'planned',
  selected: true,
  evidence: [],
  reviews: [],
  approvedGoalVersion: 1,
  setupVersion: 1,
  appetite: approval.appetite,
  proposal: { ...proposal, baseCommit: BASE },
  risk,
  ...extra,
});
const lock: TestLock = {
  commit: BASE,
  files: {},
  asserts: {},
  map: [{ acceptanceId: 'AC-1', part: 'app', layer: 'L2', testIds: ['one'] }],
  by: 'tester',
};
const submit = (state: GoalState, base = BASE) =>
  applyEvent(
    state,
    event('package-submitted', { packageId: SOLO_PACKAGE_ID, version: 1, commit: DELIVERY, base, by: 'lead' }),
  );
const record = (state: GoalState, result: 'green' | 'red') =>
  applyEvent(
    state,
    event('package-gate-recorded', {
      packageId: SOLO_PACKAGE_ID,
      report: gateReport(
        DELIVERY,
        result,
        state.spec,
        `${SOLO_PACKAGE_ID}@1:${state.packages![SOLO_PACKAGE_ID]!.attempts}`,
      ),
    }),
  );
const executing = (state: GoalState) => ({ ...state, status: 'executing' as const });

describe('a risk Goal that needs locked tests', () => {
  it('must enter testing at proposal approval', () => {
    expect(() => applyEvent(planned(), event('proposal-approved'))).toThrow(/testing/);
    expect(applyEvent(planned(), event('proposal-approved', { testing: true })).status).toBe('testing');
  });
  it('cannot go green on a package without the applicable lock', () => {
    const approved = executing(applyEvent(planned(), event('proposal-approved', { testing: true })));
    expect(() => record(submit(approved), 'green')).toThrow(/locked tests/);
    expect(record(submit(approved), 'red').packages![SOLO_PACKAGE_ID]!.status).toBe('red');
    const locked = { ...approved, testLock: lock };
    expect(() => record(submit(locked, 'c'.repeat(40)), 'green')).toThrow(/lock commit/);
    expect(() => record(submit({ ...locked, testLock: { ...lock, map: [] } }), 'green')).toThrow(
      /does not cover: AC-1/,
    );
    const green = record(submit(locked), 'green');
    expect(green).toMatchObject({ status: 'verified', verifiedCommit: DELIVERY });
  });
});

describe('legacy and manual-only Goals keep their behaviour', () => {
  it('a Goal without risk approves without testing and goes green without a lock', () => {
    const approved = applyEvent(planned({ risk: undefined }), event('proposal-approved'));
    expect(approved.status).toBe('executing');
    expect(record(submit(approved), 'green').status).toBe('verified');
  });
  it('a risk Goal whose criteria are all manual needs no testing phase or lock', () => {
    const approved = applyEvent(planned({ spec: manualSpec }), event('proposal-approved'));
    expect(approved.status).toBe('executing');
    expect(record(submit(approved), 'green').status).toBe('verified');
  });
});

const INTEGRATION = 'e'.repeat(40);
const multiProposal = { ...proposal, mode: 'multi-wp' as const, baseCommit: BASE };
const assessment = (change: Partial<Omit<RiskEvidence, 'id'>> = {}): RiskEvidence => {
  const body: Omit<RiskEvidence, 'id'> = {
    algorithm: 1,
    pin: { version: 1, commit: 'c'.repeat(40), sha256: 'd'.repeat(64) },
    goalId: spec.id,
    goalVersion: 1,
    sourceSha256: spec.source.sha256,
    phase: 'integrate',
    stage: 'integrate',
    scope: spec.id,
    executionIdentity: riskExecutionIdentity(multiProposal),
    proposal: risk,
    flags: [],
    pairs: [{ base: BASE, head: INTEGRATION }],
    paths: ['src/a.ts'],
    excluded: [],
    tier: 'normal',
    tags: [],
    ruleHits: [],
    tools: [],
    problems: [],
    plan: { stage: 'integrate', runs: [], skipped: [] },
    reductions: [],
    priorEventIds: [],
    ...change,
  };
  return { ...body, id: riskEvidenceId(body) };
};
const integrated = (evidence?: RiskEvidence, result: 'green' | 'red' = 'green', extra: Partial<GoalState> = {}) =>
  planned({
    spec: manualSpec,
    status: 'executing',
    proposal: multiProposal,
    integration: { commitRef: INTEGRATION },
    gate: { ...gateReport(INTEGRATION, result), ...(evidence ? { riskAssessment: evidence } : {}) },
    ...extra,
  });
const verify = (state: GoalState, commit: string | undefined = INTEGRATION) =>
  applyEvent(state, event('verified', commit ? { deliveryCommit: commit } : {}));

describe('a risk Multi-WP Goal verifies only on its integration assessment', () => {
  it('accepts a green assessment for the exact integration commit', () => {
    expect(verify(integrated(assessment()))).toMatchObject({ status: 'verified', verifiedCommit: INTEGRATION });
  });
  it('refuses a missing, mismatched or problematic assessment', () => {
    expect(() => verify(integrated())).toThrow(/no valid risk assessment/);
    expect(() => verify(integrated(assessment()), DELIVERY)).toThrow(/exact integration commit/);
    expect(() => verify(integrated(assessment()), '')).toThrow(/exact integration commit/);
    expect(() => verify(integrated(assessment(), 'red'))).toThrow(/no green integration gate/);
    expect(() => verify(integrated({ ...assessment(), tier: 'high' }))).toThrow(/identity/);
    expect(() =>
      verify(
        integrated(assessment({ phase: 'close', stage: 'close', plan: { stage: 'close', runs: [], skipped: [] } })),
      ),
    ).toThrow(/integration phase/);
    expect(() => verify(integrated(assessment({ problems: ['diff: missing'] })))).toThrow(/problems/);
    expect(() => verify(integrated(assessment({ executionIdentity: 'EXEC-001@2' })))).toThrow(/execution identity/);
    expect(() => verify(integrated(assessment({ pairs: [{ base: BASE, head: DELIVERY }] })))).toThrow(/diff/);
    expect(() => verify(integrated(assessment({ proposal: { level: 'high', reason: 'impact' } })))).toThrow(
      /approved risk/,
    );
    expect(() => verify(integrated(assessment(), 'green', { setupVersion: 2 }))).toThrow(/setup pin/);
  });
  it('leaves a Multi-WP Goal without risk verifying as before', () => {
    expect(verify(integrated(undefined, 'green', { risk: undefined })).status).toBe('verified');
  });
});
