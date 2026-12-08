import { expect, it } from 'vitest';
import { approval, BASE, DELIVERY, gateReport, proposal, spec } from './fixtures.test-support.js';
import type { GateReport } from './gate.js';
import type { GoalEvent, GoalState } from './transitions.js';
import type { SetupHistory } from './setup-history.js';
import { assertRiskGateAppend } from './risk-gate-append.js';
import { riskEvidenceId, riskExecutionIdentity, riskPackageExecutionIdentity } from './risk-evidence.js';

const pin = { version: 1, commit: 'c'.repeat(40), sha256: 'd'.repeat(64) };
const goal: GoalState = {
  spec,
  status: 'executing',
  selected: true,
  evidence: [],
  reviews: [],
  approvedGoalVersion: 1,
  appetite: approval.appetite,
  setupVersion: 1,
  risk: { level: 'normal', reason: 'impact' },
  proposal: { ...proposal, baseCommit: BASE },
  packages: {
    'WP-MAIN': {
      spec: {
        id: 'WP-MAIN',
        goalId: spec.id,
        goalVersion: 1,
        version: 1,
        owner: 'lead',
        outcome: 'fix',
        scope: [],
        exclusions: [],
        dependencies: [],
        interfaces: [],
        acceptance: [],
        integration: 'solo',
      },
      status: 'submitted',
      attempts: 0,
      submission: { base: BASE, commit: DELIVERY, by: 'lead' },
    },
  },
};
const history: SetupHistory = { probes: [], approvals: [{ ...pin, confirmation: { by: 'human' } }] };
const plan = {
  stage: 'submit' as const,
  runs: [{ part: 'system', layer: 'L5' as const, tool: 'auth', format: 'exit', why: 'risk' as const }],
  skipped: [],
};
const evidence = () => {
  const body = {
    algorithm: 1 as const,
    pin: { ...pin },
    goalId: spec.id,
    goalVersion: 1,
    sourceSha256: spec.source.sha256,
    phase: 'submit' as const,
    stage: 'submit' as const,
    scope: 'WP-MAIN',
    executionIdentity: riskPackageExecutionIdentity(goal, 'WP-MAIN'),
    proposal: goal.risk!,
    flags: [],
    pairs: [{ base: BASE, head: DELIVERY }],
    paths: [],
    excluded: [],
    tier: 'normal' as const,
    tags: [],
    ruleHits: [],
    tools: ['system.L5.auth'],
    problems: [],
    plan: structuredClone(plan),
    reductions: [],
    priorEventIds: [],
  };
  return { ...body, id: riskEvidenceId(body) };
};
const event = (): GoalEvent => ({
  id: 'gate',
  goalId: spec.id,
  type: 'package-gate-recorded',
  at: '2026-01-01',
  data: {
    packageId: 'WP-MAIN',
    expectedGoalEventsDigest: 'a'.repeat(64),
    report: {
      ...gateReport(DELIVERY, 'green', spec, 'WP-MAIN@1:0'),
      baseCommit: BASE,
      setupVersion: 1,
      phase: 'delivery',
      layers: structuredClone(plan),
      checks: [{ checkId: 'system.L5.auth', status: 'pass', reason: 'ok', base: [], delivery: [], newFailures: [] }],
      riskAssessment: evidence(),
    },
  },
});
const modify = (
  f: (data: { packageId: string; expectedGoalEventsDigest?: string; report: ReturnType<typeof report> }) => void,
  resign = true,
): GoalEvent => {
  const original = event();
  const data = original.data as {
    packageId: string;
    expectedGoalEventsDigest?: string;
    report: ReturnType<typeof report>;
  };
  f(data);
  if (resign) {
    const { id: _id, ...body } = data.report.riskAssessment;
    void _id;
    data.report.riskAssessment.id = riskEvidenceId(body);
  }
  return original;
};
const report = () =>
  (
    event().data as {
      report: {
        riskAssessment: ReturnType<typeof evidence>;
        layers: typeof plan;
        result: string;
        checks: { checkId: string; status: string }[];
        baseCommit: string;
      };
    }
  ).report;

it('accepts bound green and red reports and leaves legacy unchanged', () => {
  expect(() => assertRiskGateAppend(goal, event(), () => history)).not.toThrow();
  expect(() =>
    assertRiskGateAppend(
      goal,
      modify(data => {
        data.report.result = 'red';
        data.report.checks[0]!.status = 'fail';
      }),
      () => history,
    ),
  ).not.toThrow();
  expect(() =>
    assertRiskGateAppend(
      goal,
      modify(data => {
        data.report.result = 'unverifiable';
        data.report.riskAssessment.problems = ['diff unavailable'];
        data.report.riskAssessment.pairs = [];
      }),
      () => history,
    ),
  ).not.toThrow();
  expect(() =>
    assertRiskGateAppend({ ...goal, risk: undefined }, { ...event(), data: {} }, () => history),
  ).not.toThrow();
  expect(() =>
    assertRiskGateAppend(
      goal,
      modify(data => {
        data.report.result = 'unverifiable';
        data.report.riskAssessment.problems = ['diff unavailable'];
        data.report.riskAssessment.pairs = [{ base: 'f'.repeat(40), head: DELIVERY }];
      }),
      () => history,
    ),
  ).toThrow(/diff refs/);
});
it('rejects missing digest, changed pin, scope, phase, base or assessment identity', () => {
  const bad = [
    modify(data => {
      delete data.expectedGoalEventsDigest;
    }),
    modify(data => {
      data.report.riskAssessment.pin.sha256 = 'e'.repeat(64);
    }),
    modify(data => {
      data.report.riskAssessment.scope = 'WP-OTHER';
    }),
    modify(data => {
      data.report.riskAssessment.phase = 'close' as 'submit';
    }),
    modify(data => {
      data.report.baseCommit = 'e'.repeat(40);
    }),
    modify(data => {
      data.report.riskAssessment.id = '0'.repeat(64);
    }, false),
  ];
  for (const candidate of bad) expect(() => assertRiskGateAppend(goal, candidate, () => history)).toThrow();
  expect(() =>
    assertRiskGateAppend(
      goal,
      { ...event(), data: { packageId: 'WP-MAIN', expectedGoalEventsDigest: 'a'.repeat(64) } },
      () => history,
    ),
  ).toThrow(/report/);
  expect(() => assertRiskGateAppend({ ...goal, approvedGoalVersion: 2 }, event(), () => history)).toThrow(/WHAT/);
  expect(() =>
    assertRiskGateAppend(
      { ...goal, spec: { ...spec, source: { ...spec.source, sha256: 'e'.repeat(64) } } },
      event(),
      () => history,
    ),
  ).toThrow(/source/);
});
it('rejects green reports missing required passing evidence or matching plan', () => {
  expect(() =>
    assertRiskGateAppend(
      goal,
      modify(data => {
        data.report.checks = [];
      }),
      () => history,
    ),
  ).toThrow();
  expect(() =>
    assertRiskGateAppend(
      goal,
      modify(data => {
        data.report.checks[0]!.status = 'fail';
      }),
      () => history,
    ),
  ).toThrow();
  expect(() =>
    assertRiskGateAppend(
      goal,
      modify(data => {
        data.report.layers = { ...plan, runs: [] };
      }),
      () => history,
    ),
  ).toThrow();
  expect(() =>
    assertRiskGateAppend(
      goal,
      modify(data => {
        data.report.riskAssessment.problems = ['bad path'];
      }),
      () => history,
    ),
  ).toThrow(/classification/);
  expect(() =>
    assertRiskGateAppend(
      goal,
      modify(data => {
        data.report.layers.runs[0] = { ...data.report.layers.runs[0]!, reduced: true };
        data.report.riskAssessment.plan.runs[0] = { ...data.report.riskAssessment.plan.runs[0]!, reduced: true };
      }),
      () => history,
    ),
  ).toThrow(/unreduced/);
});

it.each(['integrate', 'close', 'post-merge'] as const)('binds %s phase and known refs', phase => {
  const base = event().data as { report: GateReport };
  const report = structuredClone(base.report);
  const risk = report.riskAssessment!;
  const stage = phase === 'integrate' ? 'integrate' : 'close';
  const verified = phase === 'post-merge' ? 'e'.repeat(40) : DELIVERY;
  const state: GoalState = {
    ...goal,
    proposal: { ...goal.proposal!, mode: phase === 'integrate' ? 'multi-wp' : 'solo-direct' },
    ...(phase === 'integrate' ? {} : { status: 'verified' as const, verifiedCommit: verified }),
    ...(phase === 'post-merge' ? { merge: { sourceRef: verified, targetBranch: 'main', mergeCommit: DELIVERY } } : {}),
  };
  report.phase = phase === 'integrate' ? 'delivery' : phase;
  report.layers!.stage = stage;
  risk.executionIdentity = riskExecutionIdentity(state.proposal!);
  risk.phase = phase;
  risk.stage = stage;
  risk.plan.stage = stage;
  risk.scope = spec.id;
  risk.pairs = [...new Set([BASE, ...(phase === 'post-merge' ? [verified] : [])])].map(base => ({
    base,
    head: DELIVERY,
  }));
  const resign = () => {
    const { id: _id, ...body } = risk;
    void _id;
    risk.id = riskEvidenceId(body);
  };
  resign();
  const candidate: GoalEvent = {
    id: 'evt',
    goalId: spec.id,
    type: phase === 'close' ? 'close-gate-recorded' : 'gate-recorded',
    at: '2026-01-01',
    data: { ...report, expectedGoalEventsDigest: 'a'.repeat(64) },
  };
  expect(() => assertRiskGateAppend(state, candidate, () => history)).not.toThrow();
  risk.scope = 'WP-MAIN';
  resign();
  expect(() => assertRiskGateAppend(state, candidate, () => history)).toThrow(/scope/);
  risk.scope = spec.id;
  risk.pairs = [{ base: 'f'.repeat(40), head: DELIVERY }];
  resign();
  expect(() => assertRiskGateAppend(state, candidate, () => history)).toThrow(/diff refs/);
});

it('hashes recursively sorted keys and excludes inherited event ids', () => {
  const { id, ...original } = evidence();
  void id;
  const reordered = {
    ...original,
    pin: { sha256: original.pin.sha256, commit: original.pin.commit, version: original.pin.version },
    plan: {
      skipped: [],
      runs: original.plan.runs.map(run => ({
        why: run.why,
        format: run.format,
        tool: run.tool,
        layer: run.layer,
        part: run.part,
      })),
      stage: original.plan.stage,
    },
    priorEventIds: ['new-prior'],
  };
  expect(riskEvidenceId(reordered)).toBe(riskEvidenceId(original));
});
it('requires the current execution proposal and package identity', () => {
  expect(() =>
    assertRiskGateAppend(
      goal,
      modify(data => {
        data.report.riskAssessment.executionIdentity = 'wrong@1:WP-MAIN@1';
      }),
      () => history,
    ),
  ).toThrow(/execution identity/i);
  expect(() =>
    assertRiskGateAppend({ ...goal, proposal: { ...goal.proposal!, version: 2 } }, event(), () => history),
  ).toThrow(/execution identity/i);
  const pkg = goal.packages!['WP-MAIN']!;
  expect(() =>
    assertRiskGateAppend(
      { ...goal, packages: { 'WP-MAIN': { ...pkg, spec: { ...pkg.spec, version: 2 } } } },
      event(),
      () => history,
    ),
  ).toThrow(/execution identity/i);
  expect(() => assertRiskGateAppend({ ...goal, proposal: undefined }, event(), () => history)).toThrow(
    /execution identity/i,
  );
});
it('compares approved tags and flags as sets', () => {
  const duplicate = { ...goal, risk: { ...goal.risk!, tags: ['auth', 'auth'] }, flags: ['check', 'check'] };
  const candidate = modify(data => {
    data.report.riskAssessment.proposal.tags = ['auth'];
    data.report.riskAssessment.flags = ['check', 'check'];
  });
  expect(() => assertRiskGateAppend(duplicate, candidate, () => history)).not.toThrow();
});
it.each(['fail', 'unverifiable', 'manual-pending', 'needs-human'])('rejects green reports hiding %s checks', status => {
  const candidate = modify(data => {
    data.report.checks.push({ checkId: 'locked-test', status });
  });
  expect(() => assertRiskGateAppend(goal, candidate, () => history)).toThrow(/green.*check/i);
});
