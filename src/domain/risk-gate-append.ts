import { UserError } from './errors.js';
import {
  riskEvidenceId,
  riskEvidenceSchema,
  riskExecutionIdentity,
  riskPackageExecutionIdentity,
} from './risk-evidence.js';
import { summarizeGate, type GateReport, type LayerPlanRecord } from './gate.js';
import type { GoalEvent, GoalState } from './transitions.js';
import type { SetupHistory } from './setup-history.js';
import { goalFlagsOf } from './goal-flags.js';

const object = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
const same = (a: string | undefined, b: string | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const sameSet = (a: string[], b: string[]) =>
  JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());
const canonicalPlan = (plan: LayerPlanRecord) =>
  JSON.stringify({
    stage: plan.stage,
    runs: plan.runs
      .map(run => [run.part, run.layer, run.tool, run.format, run.why, !!run.reduced])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    skipped: [...plan.skipped].sort(),
  });

/** Validates persisted report identity and known refs without reading Git or running tools. Journal checks digest equality. */
export function assertRiskGateAppend(
  state: GoalState | undefined,
  event: GoalEvent,
  loadHistory: () => SetupHistory,
): void {
  if (!state?.risk || !['package-gate-recorded', 'gate-recorded', 'close-gate-recorded'].includes(event.type)) return;
  const fail = (reason: string): never => {
    throw new UserError(`Risk gate ${event.goalId}: ${reason}`);
  };
  const data = object(event.data);
  if (
    !data ||
    typeof data.expectedGoalEventsDigest !== 'string' ||
    !/^[0-9a-f]{64}$/.test(data.expectedGoalEventsDigest)
  )
    return fail('expectedGoalEventsDigest is required');
  const isPackage = event.type === 'package-gate-recorded';
  const raw = object(isPackage ? data.report : data);
  if (!raw) return fail('report is required');
  const report = raw as Partial<GateReport>;
  if (!['green', 'red', 'unverifiable', 'needs-human', 'pending'].includes(report.result ?? ''))
    return fail('report result is invalid');
  const parsed = riskEvidenceSchema.safeParse(report.riskAssessment);
  if (!parsed.success) return fail('risk assessment is missing or invalid');
  const risk = parsed.data;
  const { id, ...body } = risk;
  if (id !== riskEvidenceId(body)) return fail('risk assessment identity does not match');
  if (
    event.goalId !== state.spec.id ||
    report.goalId !== state.spec.id ||
    risk.goalId !== state.spec.id ||
    report.goalVersion !== state.spec.version ||
    state.approvedGoalVersion !== state.spec.version ||
    risk.goalVersion !== state.spec.version ||
    report.sourceSha256 !== state.spec.source.sha256 ||
    risk.sourceSha256 !== state.spec.source.sha256
  )
    return fail('Goal, approved WHAT or source does not match');
  const pin = loadHistory().approvals.find(item => item.version === state.setupVersion);
  if (
    !pin ||
    report.setupVersion !== state.setupVersion ||
    risk.pin.version !== state.setupVersion ||
    !same(pin.commit, risk.pin.commit) ||
    pin.sha256 !== risk.pin.sha256
  )
    return fail('approved setup pin does not match');
  const phase = isPackage
    ? 'submit'
    : event.type === 'close-gate-recorded'
      ? 'close'
      : report.phase === 'post-merge'
        ? 'post-merge'
        : 'integrate';
  const stage = phase === 'post-merge' ? 'close' : phase;
  if (
    risk.phase !== phase ||
    risk.stage !== stage ||
    risk.plan.stage !== stage ||
    (phase === 'submit' && report.phase !== 'delivery') ||
    (phase === 'close' && report.phase !== 'close') ||
    (phase === 'integrate' && (report.phase !== 'delivery' || state.proposal?.mode !== 'multi-wp'))
  )
    return fail('phase or stage does not match');
  const scope = isPackage ? data.packageId : state.spec.id;
  if (typeof scope !== 'string' || risk.scope !== scope) return fail('scope does not match');
  const pkg = isPackage ? state.packages?.[scope]?.spec : undefined;
  if (
    !state.proposal ||
    (isPackage && (!pkg || pkg.id !== scope)) ||
    risk.executionIdentity !==
      (isPackage ? riskPackageExecutionIdentity(state, scope) : riskExecutionIdentity(state.proposal))
  )
    return fail('execution identity does not match');
  const plan = riskEvidenceSchema.shape.plan.safeParse(report.layers);
  if (!plan.success || canonicalPlan(plan.data) !== canonicalPlan(risk.plan))
    return fail('recorded layer plan does not match assessment');
  const head = report.deliveryCommit;
  const planBase = state.proposal?.baseCommit;
  const bases: (string | undefined)[] = [planBase];
  if (phase === 'submit') {
    const submission = state.packages?.[scope]?.submission;
    if (!submission || !same(head, submission.commit) || !same(report.baseCommit, submission.base))
      return fail('package submission base or head does not match');
    bases.push(submission.base);
  } else if (phase === 'close') {
    if (!same(head, state.verifiedCommit) || !same(report.baseCommit, state.testLock?.commit ?? planBase ?? head))
      return fail('verified close base or head does not match');
  } else if (phase === 'post-merge') {
    if (!same(head, state.merge?.mergeCommit) || !same(state.merge?.sourceRef, state.verifiedCommit))
      return fail('merge or verified commit does not match');
    bases.push(state.verifiedCommit, report.baseCommit);
  } else if (!same(report.baseCommit, planBase)) return fail('integration base does not match');
  if (
    risk.proposal.reason !== state.risk.reason ||
    risk.proposal.level !== state.risk.level ||
    !sameSet(risk.proposal.tags ?? [], state.risk.tags ?? [])
  )
    return fail('approved risk proposal does not match');
  if (!sameSet(risk.flags, goalFlagsOf(state))) return fail('approved flags do not match');
  const incomplete = risk.problems.length > 0 && report.result !== 'green';
  if (
    risk.pairs.some(pair => !same(pair.head, head) || !bases.some(base => same(pair.base, base))) ||
    (!incomplete &&
      (!head || bases.some(base => !base || !risk.pairs.some(pair => same(pair.base, base) && same(pair.head, head)))))
  )
    return fail('risk diff refs do not match');
  if (risk.excluded.some(path => !risk.paths.includes(path))) return fail('excluded paths are not in the diff');
  if (report.result === 'green') {
    if (risk.problems.length) return fail('green report has classification problems');
    if (!Array.isArray(report.checks)) return fail('green report has no checks');
    if (
      report.checks.some(
        check => !check || !['pass', 'fail', 'unverifiable', 'needs-human', 'manual-pending'].includes(check.status),
      ) ||
      summarizeGate(report.checks) !== 'green'
    )
      return fail('green report has non-passing checks');
    for (const tool of risk.tools) {
      const runs = risk.plan.runs.filter(run => `${run.part}.${run.layer}.${run.tool}` === tool);
      const checks = report.checks.filter(check => check.checkId === tool);
      if (
        !runs.length ||
        runs.some(run => run.reduced || run.why !== 'risk') ||
        !checks.length ||
        checks.some(check => check.status !== 'pass')
      )
        return fail(`required risk tool ${tool} has no passing unreduced result`);
    }
  }
}
