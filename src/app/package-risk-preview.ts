import type { GoalState, GoalEvent } from '../domain/transitions.js';
import type { CommitInspector } from '../ports/commit-inspector.js';
import type { AssuranceService } from './assurance-service.js';
import { buildLayerGatePlan } from './layer-gate-plan.js';
import { finishRiskRuntime } from './risk-runtime.js';
import { validRiskEvidence } from './risk-evidence.js';
import { riskPackageExecutionIdentity } from '../domain/risk-evidence.js';
import type { GateReport } from '../domain/gate.js';
import { parseException, type ExceptionRecord } from '../domain/exceptions.js';

export type PackageRiskSnapshot = {
  state: GoalState;
  events: GoalEvent[];
  packageId: string;
  head: string;
  base: string;
  changedFiles: string[];
  risk: ReturnType<AssuranceService['prepareRisk']> | undefined;
};
/** Whether a captured snapshot is of exactly this gate. */
export const snapshotMatches = (
  snapshot: PackageRiskSnapshot,
  goalId: string,
  packageId: string,
  head: string,
  base: string,
): boolean =>
  snapshot.state.spec.id === goalId &&
  snapshot.packageId === packageId &&
  snapshot.head === head &&
  snapshot.base === base;
/**
 * The exceptions still in force that were approved while the latest gate of `packageId` carried this assessment. It
 * only narrows `state.exceptions` (a reopened Solo Goal drops approvals the log still holds): an approval does not
 * carry over to an assessment the approver never saw.
 */
export function exceptionsSeenUnder(
  state: GoalState,
  events: GoalEvent[],
  packageId: string,
  assessmentId: string | undefined,
): ExceptionRecord[] {
  const key = (entry: ExceptionRecord) => JSON.stringify([entry.kind, entry.ref, entry.commit.toLowerCase(), entry.at]);
  const seen = new Set<string>();
  let latest: string | undefined;
  for (const event of events) {
    if (event.type === 'package-gate-recorded') {
      const data = event.data as { packageId?: string; report?: GateReport };
      if (data.packageId === packageId) latest = data.report?.riskAssessment?.id;
    } else if (event.type === 'exception-approved' && assessmentId && latest === assessmentId)
      seen.add(key({ ...parseException(event.data), at: event.at }));
  }
  return (state.exceptions ?? []).filter(entry => seen.has(key(entry)));
}
type CaptureInput = {
  state: GoalState;
  events: GoalEvent[];
  packageId: string;
  head: string;
  base: string;
  repo: string;
  inspector: CommitInspector;
  assurance: Partial<Pick<AssuranceService, 'prepareRisk'>> | undefined;
};
/** The diff and risk assessment of one package gate, read once, before any command runs. */
export function capturePackageRisk(input: CaptureInput): PackageRiskSnapshot {
  const { state, events, packageId, head, base } = input;
  let changedFiles: string[] = [];
  let readable = false;
  try {
    changedFiles = input.inspector.files(input.repo, head, base);
    readable = true;
  } catch (error) {
    if (!state.risk) throw error;
  }
  const risk = state.risk
    ? input.assurance?.prepareRisk?.(state, {
        events,
        phase: 'submit',
        scope: packageId,
        head,
        effectiveBase: base,
        ...(readable ? { knownDiff: { base, head, paths: changedFiles } } : {}),
        executionIdentity: riskPackageExecutionIdentity(state, packageId),
      })
    : undefined;
  return { state, events, packageId, head, base, changedFiles, risk };
}
/**
 * The assessment a gate of this package would record now, without running tools. `id` is absent when the plan cannot
 * be proved; the snapshot still lets the gate that follows reuse the diff and the pinned setup.
 */
export function previewPackageRisk(input: CaptureInput): { id?: string; snapshot: PackageRiskSnapshot } | undefined {
  const { state, packageId, head, base } = input;
  if (!state.risk || !state.packages?.[packageId]) return undefined;
  const snapshot = capturePackageRisk(input);
  const { prepared, problem } = snapshot.risk ?? {};
  if (!prepared || problem) return { snapshot };
  try {
    const layers = buildLayerGatePlan(
      state,
      {
        stage: 'submit',
        scope: packageId,
        head,
        base,
        changed: snapshot.changedFiles,
        riskTools: prepared.assessment.tools,
      },
      prepared.input.setup,
    ).record;
    const { evidence } = finishRiskRuntime(prepared, layers);
    return evidence.problems.length ? { snapshot } : { id: evidence.id, snapshot };
  } catch {
    return { snapshot };
  }
}
/** A report can only be reused when its assessment is valid and every required risk tool passed. */
export function hasPassingRiskEvidence(report: GateReport): boolean {
  const risk = validRiskEvidence(report.riskAssessment);
  return (
    !!risk &&
    risk.tools.every(tool => {
      const matches = report.checks.filter(check => check.checkId === tool || check.checkId.startsWith(`${tool}:`));
      return matches.length > 0 && matches.every(check => check.status === 'pass');
    })
  );
}
