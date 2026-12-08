import { describe, expect, it } from 'vitest';
import { buildAssuranceReport, renderAssuranceText } from './assurance-report.js';
import { BASE, DELIVERY, gateReport, proposal, spec } from './fixtures.test-support.js';
import { riskEvidenceId, type RiskEvidence } from './risk-evidence.js';
import { parseSetupObject } from './project-setup.js';
import type { GoalState, PackageState } from './transitions.js';

const MERGE = 'f'.repeat(40);
const INTEGRATION = 'e'.repeat(40);
const risk = { level: 'high' as const, reason: 'auth impact', tags: ['auth'] };
const evidence = (phase: RiskEvidence['phase'], scope: string, change: Partial<RiskEvidence> = {}): RiskEvidence => {
  const stage = phase === 'post-merge' ? 'close' : phase;
  const body: Omit<RiskEvidence, 'id'> = {
    algorithm: 1,
    pin: { version: 1, commit: 'c'.repeat(40), sha256: 'd'.repeat(64) },
    goalId: spec.id,
    goalVersion: 1,
    sourceSha256: spec.source.sha256,
    phase,
    stage,
    scope,
    executionIdentity: 'EXEC-001@1',
    proposal: risk,
    flags: [],
    pairs: [{ base: BASE, head: DELIVERY }],
    paths: ['src/auth.ts'],
    excluded: [],
    tier: 'high',
    tags: ['auth'],
    ruleHits: ['src/auth/**'],
    tools: ['system.L5.authz'],
    problems: [],
    plan: { stage, runs: [], skipped: [] },
    reductions: [],
    priorEventIds: [],
    ...change,
  };
  return { ...body, id: riskEvidenceId(body) };
};
const pkg = (id: string, gate?: PackageState['gate']): PackageState => ({
  spec: {
    id,
    goalId: spec.id,
    goalVersion: 1,
    version: 1,
    owner: 'lead',
    outcome: 'x',
    scope: [],
    exclusions: [],
    dependencies: [],
    interfaces: [],
    acceptance: [{ id: 'P-1', text: 't', goalAcceptanceId: 'AC-1' }],
    integration: 'solo',
  },
  status: gate ? 'green' : 'pending',
  attempts: 0,
  ...(gate ? { gate } : {}),
});
const base: GoalState = {
  spec,
  status: 'verified',
  selected: true,
  evidence: [],
  reviews: [],
  setupVersion: 1,
  risk,
  proposal: { ...proposal, mode: 'multi-wp' },
};

describe('risk evidence in the assurance report', () => {
  it('shows the approval and each phase, keeping post-merge distinct and unassessed phases unassessed', () => {
    const state: GoalState = {
      ...base,
      packages: {
        'WP-A': pkg('WP-A', { ...gateReport(DELIVERY), riskAssessment: evidence('submit', 'WP-A') }),
        'WP-B': pkg('WP-B'),
      },
      gate: {
        ...gateReport(INTEGRATION, 'red'),
        riskAssessment: evidence('integrate', spec.id, { problems: ['diff: base missing'], tools: [] }),
      },
      merge: { sourceRef: INTEGRATION, targetBranch: 'main', mergeCommit: MERGE },
      postMergeGate: {
        ...gateReport(MERGE),
        phase: 'post-merge',
        riskAssessment: evidence('post-merge', spec.id, { tier: 'normal', tags: [], ruleHits: [], tools: [] }),
      },
    };
    const report = buildAssuranceReport(state);
    expect(report.risk).toEqual({
      approval: { ...risk, setupVersion: 1 },
      assessments: [
        {
          phase: 'submit',
          scope: 'WP-A',
          assessed: {
            commit: DELIVERY,
            result: 'green',
            tier: 'high',
            ruleHits: ['src/auth/**'],
            tags: ['auth'],
            tools: ['system.L5.authz'],
            problems: [],
          },
        },
        { phase: 'submit', scope: 'WP-B' },
        {
          phase: 'integrate',
          scope: spec.id,
          assessed: {
            commit: INTEGRATION,
            result: 'red',
            tier: 'high',
            ruleHits: ['src/auth/**'],
            tags: ['auth'],
            tools: [],
            problems: ['diff: base missing'],
          },
        },
        { phase: 'close', scope: spec.id },
        {
          phase: 'post-merge',
          scope: spec.id,
          assessed: { commit: MERGE, result: 'green', tier: 'normal', ruleHits: [], tags: [], tools: [], problems: [] },
        },
      ],
    });
    const text = renderAssuranceText(report);
    expect(text).toContain('  Rủi ro duyệt       high · auth impact · tag auth · setup v1');
    expect(text).toContain(
      '  Rủi ro submit      WP-A: high trên aaaaaaa (green) · luật src/auth/** · tag auth · công cụ: system.L5.authz',
    );
    expect(text).toContain('  Rủi ro submit      WP-B: chưa đánh giá');
    expect(text).toContain(
      '  Rủi ro ghép        GOAL-001: high trên eeeeeee (red) · luật src/auth/** · tag auth · vấn đề: diff: base missing',
    );
    expect(text).toContain('  Rủi ro đóng        GOAL-001: chưa đánh giá');
    expect(text).toContain(
      '  Rủi ro sau merge   GOAL-001: normal trên fffffff (green) · luật không · tag không · công cụ: không',
    );
    expect(JSON.parse(JSON.stringify(report)).risk.assessments).toHaveLength(5);
  });

  it('before any proof shows only the approval and unassessed phases, never a computed plan', () => {
    const state: GoalState = { ...base, status: 'executing', proposal: { ...proposal, mode: 'solo-direct' } };
    const report = buildAssuranceReport({ ...state, packages: { 'WP-MAIN': pkg('WP-MAIN') } });
    expect(report.risk?.assessments).toEqual([
      { phase: 'submit', scope: 'WP-MAIN' },
      { phase: 'close', scope: spec.id },
    ]);
    expect(report.risk?.assessments.every(row => !row.assessed)).toBe(true);
  });

  it('does not count a Solo package gate twice and is absent for a Goal without risk', () => {
    const gate = { ...gateReport(DELIVERY), riskAssessment: evidence('submit', 'WP-MAIN') };
    const solo: GoalState = {
      ...base,
      proposal: { ...proposal, mode: 'solo-direct' },
      gate,
      packages: { 'WP-MAIN': pkg('WP-MAIN', gate) },
    };
    expect(buildAssuranceReport(solo).risk?.assessments.map(row => row.phase)).toEqual(['submit', 'close']);
    const legacy = { ...base, risk: undefined, packages: { 'WP-A': pkg('WP-A', gateReport(DELIVERY)) } };
    const report = buildAssuranceReport(legacy);
    expect(report).not.toHaveProperty('risk');
    expect(renderAssuranceText(report)).not.toContain('Rủi ro');
  });
});

describe('risk report edges', () => {
  it('a risk Goal with a setup lists no calculated close floor, only an unassessed close phase', () => {
    const parsed = parseSetupObject({
      schemaVersion: 2,
      parts: { app: { root: '.', layers: { L1: [{ id: 'unit', command: 'x {report}', format: 'junit' }] } } },
    });
    if (parsed.version !== 2) throw new Error('fixture');
    const state: GoalState = { ...base, status: 'executing', packages: { 'WP-A': pkg('WP-A') } };
    const report = buildAssuranceReport(state, parsed.setup);
    expect(report.layers.filter(row => row.stage === 'close')).toEqual([]);
    expect(renderAssuranceText(report)).toContain('  Rủi ro đóng        GOAL-001: chưa đánh giá');
    expect(buildAssuranceReport({ ...state, risk: undefined }, parsed.setup).layers).toHaveLength(1);
  });

  it('never invents a tier for an invalid assessment and flags a scope that is not the package', () => {
    const invalid = { ...gateReport(DELIVERY), riskAssessment: { tier: 'high' } as unknown as RiskEvidence };
    const other = { ...gateReport(DELIVERY), riskAssessment: evidence('submit', 'WP-X') };
    const report = buildAssuranceReport({
      ...base,
      packages: { 'WP-A': pkg('WP-A', invalid), 'WP-B': pkg('WP-B', other) },
    });
    expect(report.risk?.assessments[0]).toEqual({
      phase: 'submit',
      scope: 'WP-A',
      assessed: {
        commit: DELIVERY,
        result: 'green',
        ruleHits: [],
        tags: [],
        tools: [],
        problems: ['đánh giá không hợp lệ'],
      },
    });
    expect(report.risk?.assessments[1]).toMatchObject({
      scope: 'WP-B',
      assessed: { problems: ['phạm vi đánh giá là WP-X'] },
    });
    const text = renderAssuranceText(report);
    expect(text).toContain('  Rủi ro submit      WP-A: đánh giá không hợp lệ trên aaaaaaa (green)');
    expect(text).toContain(
      'WP-B: high trên aaaaaaa (green) · luật src/auth/** · tag auth · vấn đề: phạm vi đánh giá là WP-X',
    );
  });
});
