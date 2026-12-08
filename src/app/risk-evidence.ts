import { assessRisk, type RiskAssessmentInput } from '../domain/risk-assessment.js';
import { riskEvidenceSchema, type RiskEvidence } from '../domain/risk-evidence.js';
import { sourceDigest, type LayerPlanRecord } from '../domain/gate.js';
import type { ProjectSetup } from '../domain/project-setup.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';
import type { LayerId } from '../domain/layers.js';
import type { Stage } from '../domain/layer-plan.js';
import type { RiskDiff, RiskDiffPhase } from './risk-diff.js';

export type RiskEvidenceInput = {
  setup: Extract<ProjectSetup, { schemaVersion: 3 }>;
  pin: RiskEvidence['pin'];
  state: GoalState;
  events: GoalEvent[];
  phase: RiskDiffPhase;
  scope: string;
  executionIdentity: string;
  proposal: RiskAssessmentInput['proposal'];
  diff: RiskDiff;
  flags: string[];
};
const unique = (items: string[]) => [...new Set(items)].sort();
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
export const canonicalRiskValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalRiskValue);
  const object = record(value);
  return object
    ? Object.fromEntries(
        Object.keys(object)
          .sort()
          .map(key => [key, canonicalRiskValue(object[key])]),
      )
    : value;
};
const identity = (evidence: Omit<RiskEvidence, 'id'>): string =>
  sourceDigest(JSON.stringify(canonicalRiskValue({ ...evidence, priorEventIds: undefined })));
const tierRank = { light: 0, normal: 1, high: 2 } as const;

/** Verify stored evidence before it can justify reusing a gate. */
export function validRiskEvidence(value: unknown): RiskEvidence | undefined {
  const parsed = riskEvidenceSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const risk = parsed.data;
  const { id, ...rest } = risk;
  const stage = risk.phase === 'post-merge' ? 'close' : risk.phase;
  if (
    risk.problems.length ||
    identity(rest) !== id ||
    risk.stage !== stage ||
    risk.plan.stage !== stage ||
    !risk.pairs.length ||
    risk.excluded.some(path => !risk.paths.includes(path)) ||
    risk.tools.some(
      tool => !risk.plan.runs.some(run => `${run.part}.${run.layer}.${run.tool}` === tool && !run.reduced),
    )
  )
    return undefined;
  return risk;
}

/** Captures valid prior assessments independently of the tool verdict and package revision. */
export function prepareRiskEvidence(input: RiskEvidenceInput) {
  const stage: Stage = input.phase === 'post-merge' ? 'close' : input.phase;
  const baseline = assessRisk({
    setup: input.setup,
    stage,
    kind: input.state.spec.kind ?? '',
    flags: input.flags,
    paths: input.diff.paths,
    lightExemptPaths: input.diff.excluded,
    proposal: input.proposal,
  });
  let priorTier: 'light' | 'normal' | 'high' = 'light';
  const priorTags = new Set<string>();
  const priorEventIds: string[] = [];
  for (const event of input.events) {
    if (event.goalId !== input.state.spec.id) continue;
    const data = record(event.data);
    const packageEvent = event.type === 'package-gate-recorded';
    if (!packageEvent && event.type !== 'gate-recorded' && event.type !== 'close-gate-recorded') continue;
    const report = packageEvent ? record(data?.report) : data;
    if (
      !report ||
      report.goalId !== input.state.spec.id ||
      report.goalVersion !== input.state.spec.version ||
      report.sourceSha256 !== input.state.spec.source.sha256
    )
      continue;
    const risk = validRiskEvidence(report.riskAssessment);
    if (
      !risk ||
      risk.goalId !== input.state.spec.id ||
      risk.goalVersion !== input.state.spec.version ||
      risk.sourceSha256 !== input.state.spec.source.sha256 ||
      risk.pin.version !== input.pin.version ||
      risk.pin.commit !== input.pin.commit.toLowerCase() ||
      risk.pin.sha256 !== input.pin.sha256
    )
      continue;
    if (packageEvent ? risk.phase !== 'submit' || data?.packageId !== risk.scope : risk.phase === 'submit') continue;
    if (event.type === 'close-gate-recorded' && risk.phase !== 'close') continue;
    if (event.type === 'gate-recorded' && risk.phase !== 'integrate' && risk.phase !== 'post-merge') continue;
    if (input.phase === 'submit' && (!packageEvent || risk.scope !== input.scope)) continue;
    if (tierRank[risk.tier] > tierRank[priorTier]) priorTier = risk.tier;
    for (const tag of risk.tags) priorTags.add(tag);
    if (tierRank[risk.tier] > tierRank[baseline.tier] || risk.tags.some(tag => !baseline.tags.includes(tag)))
      priorEventIds.push(event.id);
  }
  const assessment = assessRisk({
    setup: input.setup,
    stage,
    kind: input.state.spec.kind ?? '',
    flags: input.flags,
    paths: input.diff.paths,
    lightExemptPaths: input.diff.excluded,
    proposal: input.proposal,
    prior: { tier: priorTier, tags: [...priorTags] },
  });
  assessment.problems = unique([
    ...assessment.problems,
    ...input.diff.problems.map(problem => `${problem.kind}: ${problem.detail}`),
    ...(input.state.setupVersion === input.pin.version ? [] : ['setup version does not match approved pin']),
  ]);
  return { input, stage, assessment, priorEventIds: unique(priorEventIds) };
}

/** Bind the selection to the actual layer plan and effective reductions without re-planning. */
export function finalizeRiskEvidence(
  prepared: ReturnType<typeof prepareRiskEvidence>,
  plan: LayerPlanRecord,
  reductions: { stage: Stage; layer: LayerId }[],
): RiskEvidence {
  const { input, assessment, stage } = prepared;
  const pairs = [
    ...new Map(
      input.diff.pairs.map(pair => [
        `${pair.base.toLowerCase()}:${pair.head.toLowerCase()}`,
        { base: pair.base.toLowerCase(), head: pair.head.toLowerCase() },
      ]),
    ).values(),
  ].sort((a, b) => `${a.base}:${a.head}`.localeCompare(`${b.base}:${b.head}`));
  const runs = plan.runs
    .map(run => ({ ...run }))
    .sort((a, b) => `${a.part}.${a.layer}.${a.tool}`.localeCompare(`${b.part}.${b.layer}.${b.tool}`));
  const orderedReductions = [
    ...new Map(reductions.map(item => [`${item.stage}.${item.layer}`, { ...item }])).values(),
  ].sort((a, b) => `${a.stage}.${a.layer}`.localeCompare(`${b.stage}.${b.layer}`));
  const missing = assessment.tools.filter(
    tool => !runs.some(run => `${run.part}.${run.layer}.${run.tool}` === tool && !run.reduced),
  );
  const body: Omit<RiskEvidence, 'id'> = {
    algorithm: 1,
    pin: { ...input.pin, commit: input.pin.commit.toLowerCase() },
    goalId: input.state.spec.id,
    goalVersion: input.state.spec.version,
    sourceSha256: input.state.spec.source.sha256,
    phase: input.phase,
    stage,
    scope: input.scope,
    executionIdentity: input.executionIdentity,
    proposal: { ...input.proposal, ...(input.proposal.tags ? { tags: unique(input.proposal.tags) } : {}) },
    flags: unique(input.flags),
    pairs,
    paths: unique(input.diff.paths),
    excluded: unique(input.diff.excluded),
    ...assessment,
    problems: unique([
      ...assessment.problems,
      ...missing.map(tool => `required risk tool ${tool} absent from executable plan`),
      ...(plan.stage === stage ? [] : ['layer plan stage does not match risk stage']),
      ...(pairs.length ? [] : ['risk diff has no commit pairs']),
      ...(new Set(pairs.map(pair => pair.head)).size <= 1 ? [] : ['risk diff pairs have different heads']),
      ...(input.diff.excluded.every(path => input.diff.paths.includes(path))
        ? []
        : ['excluded metadata is absent from risk diff']),
    ]),
    plan: { stage: plan.stage, runs, skipped: unique(plan.skipped) },
    reductions: orderedReductions,
    priorEventIds: prepared.priorEventIds,
  };
  return riskEvidenceSchema.parse({ ...body, id: identity(body) });
}
