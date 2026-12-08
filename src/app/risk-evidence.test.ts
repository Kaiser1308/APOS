import { expect, it } from 'vitest';
import { parseSetupObject } from '../domain/project-setup.js';
import { spec } from '../domain/fixtures.test-support.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';
import { prepareRiskEvidence, finalizeRiskEvidence } from './risk-evidence.js';

const parsed = parseSetupObject({
  schemaVersion: 3,
  parts: { app: { root: '.', layers: {} } },
  system: { L5: [{ id: 'auth', command: 'true', format: 'exit' }] },
  riskPolicy: {
    lightPaths: ['docs/**'],
    minimums: {},
    tags: { auth: { tier: 'high', checks: { submit: ['system.L5.auth'], close: ['system.L5.auth'] } } },
    rules: [{ id: 'auth', tags: ['auth'], when: { paths: ['auth/**'] } }],
    signals: {},
  },
});
if (parsed.version !== 3) throw new Error('fixture');
const setup = parsed.setup;
const state: GoalState = { spec, status: 'executing', selected: true, reviews: [], setupVersion: 2 };
const a = 'a'.repeat(40),
  b = 'b'.repeat(40),
  c = 'c'.repeat(40);
const pin = { version: 2, commit: a, sha256: 'd'.repeat(64) };
const input = {
  setup,
  pin,
  state,
  events: [] as GoalEvent[],
  phase: 'submit' as const,
  scope: 'WP-A',
  executionIdentity: 'execution-1',
  proposal: { level: 'light' as const, reason: 'docs' },
  diff: { pairs: [{ base: a, head: b }], paths: ['auth/key'], excluded: [], problems: [] },
  flags: [],
};
const plan = {
  stage: 'submit' as const,
  runs: [{ part: 'system', layer: 'L5' as const, tool: 'auth', format: 'exit', why: 'risk' as const }],
  skipped: [],
};
const redEvent = (risk: ReturnType<typeof finalizeRiskEvidence>, changes: Record<string, unknown> = {}): GoalEvent => ({
  id: 'event-red',
  goalId: spec.id,
  type: 'package-gate-recorded',
  at: 't',
  data: {
    packageId: 'WP-A',
    report: {
      goalId: spec.id,
      goalVersion: spec.version,
      sourceSha256: spec.source.sha256,
      result: 'red',
      riskAssessment: risk,
      ...changes,
    },
  },
});

it('inherits a valid red assessment on a narrowed retry, independent of package revision and stable on repetition', () => {
  const first = finalizeRiskEvidence(prepareRiskEvidence(input), plan, []);
  const narrowed = { ...input, diff: { ...input.diff, paths: ['docs/readme'] }, events: [redEvent(first)] };
  const prepared = prepareRiskEvidence(narrowed);
  expect(prepared.assessment).toMatchObject({ tier: 'high', tags: ['auth'], problems: [] });
  expect(prepared.priorEventIds).toEqual(['event-red']);
  const retry = finalizeRiskEvidence(prepared, plan, []);
  const repeated = finalizeRiskEvidence(
    prepareRiskEvidence({ ...narrowed, events: [...narrowed.events, redEvent(retry)] }),
    plan,
    [],
  );
  expect(retry.id).toBe(repeated.id);
  expect(
    finalizeRiskEvidence(
      prepareRiskEvidence({ ...narrowed, diff: { ...narrowed.diff, pairs: [{ base: c, head: b }] } }),
      plan,
      [],
    ).id,
  ).not.toBe(retry.id);
  expect(finalizeRiskEvidence(prepared, { ...plan, runs: [] }, []).id).not.toBe(retry.id);
});

it('ignores unrelated packages, WHAT versions, pins and malformed classification', () => {
  const valid = finalizeRiskEvidence(prepareRiskEvidence(input), plan, []);
  const otherPin = { ...valid, pin: { ...pin, sha256: 'e'.repeat(64) } };
  const otherPackage = finalizeRiskEvidence(prepareRiskEvidence({ ...input, scope: 'WP-B' }), plan, []);
  const events: GoalEvent[] = [
    {
      ...redEvent(valid),
      id: 'other-package',
      data: {
        packageId: 'WP-B',
        report: {
          goalId: spec.id,
          goalVersion: spec.version,
          sourceSha256: spec.source.sha256,
          riskAssessment: otherPackage,
        },
      },
    },
    { ...redEvent(valid, { goalVersion: 2 }), id: 'other-version' },
    { ...redEvent(otherPin), id: 'other-pin' },
    { ...redEvent({ ...valid, problems: ['unclassifiable'] }), id: 'bad' },
    {
      ...redEvent(valid),
      id: 'malformed',
      data: {
        packageId: 'WP-A',
        report: {
          goalId: spec.id,
          goalVersion: spec.version,
          sourceSha256: spec.source.sha256,
          riskAssessment: { tier: 'high' },
        },
      },
    },
  ];
  const narrowed = { ...input, events, diff: { ...input.diff, paths: ['docs/readme'] } };
  expect(prepareRiskEvidence(narrowed).assessment).toMatchObject({ tier: 'light', tags: [] });
  expect(prepareRiskEvidence(narrowed).priorEventIds).toEqual([]);
  expect(prepareRiskEvidence({ ...narrowed, phase: 'integrate', scope: spec.id }).assessment.tags).toEqual(['auth']);
});

it('reads integration, close and post-merge events and retains valid unverifiable outcomes', () => {
  const first = finalizeRiskEvidence(prepareRiskEvidence(input), plan, []);
  const packageEvent = redEvent(first);
  const make = (phase: 'integrate' | 'close' | 'post-merge', events: GoalEvent[]) => {
    const prepared = prepareRiskEvidence({
      ...input,
      phase,
      scope: spec.id,
      events,
      diff: { ...input.diff, paths: ['docs/readme'] },
    });
    const stage = phase === 'integrate' ? ('integrate' as const) : ('close' as const);
    return finalizeRiskEvidence(prepared, { stage, runs: stage === 'close' ? plan.runs : [], skipped: [] }, []);
  };
  const integration = make('integrate', [packageEvent]);
  const integrationEvent: GoalEvent = {
    id: 'integration',
    goalId: spec.id,
    type: 'gate-recorded',
    at: 't',
    data: {
      goalId: spec.id,
      goalVersion: spec.version,
      sourceSha256: spec.source.sha256,
      result: 'unverifiable',
      riskAssessment: integration,
    },
  };
  const close = make('close', [integrationEvent]);
  const closeEvent: GoalEvent = {
    id: 'close',
    goalId: spec.id,
    type: 'close-gate-recorded',
    at: 't',
    data: {
      goalId: spec.id,
      goalVersion: spec.version,
      sourceSha256: spec.source.sha256,
      result: 'red',
      riskAssessment: close,
    },
  };
  const post = make('post-merge', [closeEvent]);
  const postEvent: GoalEvent = {
    id: 'post',
    goalId: spec.id,
    type: 'gate-recorded',
    at: 't',
    data: {
      goalId: spec.id,
      goalVersion: spec.version,
      sourceSha256: spec.source.sha256,
      result: 'red',
      riskAssessment: post,
    },
  };
  const resumed = prepareRiskEvidence({
    ...input,
    phase: 'close',
    scope: spec.id,
    events: [postEvent],
    diff: { ...input.diff, paths: ['docs/readme'] },
  });
  expect(resumed.assessment).toMatchObject({ tier: 'high', tags: ['auth'] });
  expect(resumed.priorEventIds).toEqual(['post']);
});

it('marks missing pairs and absent selected tools as classification problems', () => {
  const prepared = prepareRiskEvidence({ ...input, diff: { ...input.diff, pairs: [] } });
  const evidence = finalizeRiskEvidence(prepared, { ...plan, runs: [] }, []);
  expect(evidence.problems).toContain('risk diff has no commit pairs');
  expect(evidence.problems).toContain('required risk tool system.L5.auth absent from executable plan');
});

it('computes identity from field values independently of property insertion order', () => {
  const first = finalizeRiskEvidence(prepareRiskEvidence(input), plan, []);
  const reordered = { sha256: pin.sha256, commit: pin.commit, version: pin.version };
  expect(finalizeRiskEvidence(prepareRiskEvidence({ ...input, pin: reordered }), plan, []).id).toBe(first.id);
});

it('keeps the tier and tags of a verifiable assessment that had problems, so a retry cannot narrow them', () => {
  const troubled = finalizeRiskEvidence(
    prepareRiskEvidence({
      ...input,
      diff: { ...input.diff, problems: [{ kind: 'scope', detail: 'outside/x is outside the package' }] },
    }),
    plan,
    [],
  );
  expect(troubled).toMatchObject({ tier: 'high', tags: ['auth'] });
  expect(troubled.problems.length).toBeGreaterThan(0);
  const narrowed = { ...input, diff: { ...input.diff, paths: ['docs/readme'] }, events: [redEvent(troubled)] };
  const prepared = prepareRiskEvidence(narrowed);
  expect(prepared.assessment).toMatchObject({ tier: 'high', tags: ['auth'] });
  expect(prepared.priorEventIds).toEqual(['event-red']);
  // A tampered assessment is still ignored: its identity no longer matches.
  const tampered = { ...narrowed, events: [redEvent({ ...troubled, tags: ['auth', 'extra'] })] };
  expect(prepareRiskEvidence(tampered).assessment).toMatchObject({ tier: 'light', tags: [] });
});
