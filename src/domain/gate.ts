import { createHash } from 'node:crypto';
import type { CommandCheck, GoalCheck, GoalSpec } from './contracts.js';
import type { GoalState } from './transitions.js';
import type { LayerId } from './layers.js';
import type { LayerWhy, Stage } from './layer-plan.js';
import type { RiskEvidence } from './risk-evidence.js';
import type { HistoricalSource } from './historical-lock.js';
import type { HistoricalGitProof } from './historical-git-proof.js';

export type HistoricalViolation =
  | {
      kind: 'modified' | 'deleted' | 'shallow';
      path: string;
      originGoal: string;
      lockCommit: string;
      expected: string;
      actual: string;
    }
  | { kind: 'conflict'; path: string; sources: HistoricalSource[] };

/** One execution of one check on one commit, in a fresh workspace. */
export type CheckRun = {
  commit: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs?: number;
  logRef: string;
  logSha256: string;
  failures: string[];
  /** The kind of a readable standard report, when a check declared one. */
  reportKind?: 'tests' | 'findings';
  /** Set when the check reads a standard report and that report was missing, empty or broken. */
  reportProblem?: string;
};
/** `needs-human` is a decision only a person (or an agent the Human lets) can make, such as a sensitive file changed. */
export type CheckStatus = 'pass' | 'fail' | 'unverifiable' | 'manual-pending' | 'needs-human';
export type ExecutionSource = {
  runId: string;
  tool: string;
  commit: string;
  side: 'base' | 'delivery';
  slot: number;
  reason: string;
};
export type CheckResult = {
  executions?: ExecutionSource[];
  checkId: string;
  status: CheckStatus;
  reason: string;
  base: CheckRun[];
  delivery: CheckRun[];
  newFailures: string[];
  /** A SARIF layer: how many findings it blocked on and how many were lower, so the table can show them. */
  findings?: { blocking: number; lower: number };
  /**
   * A SARIF layer of a maintenance Goal, measured against the base by fingerprint: the findings the delivery added (at
   * the blocking level, and below it) and which base findings are gone (`fixed`) or still there (`remaining`).
   */
  scan?: {
    baseCommit: string;
    baseTotal: number;
    newBlocking: number;
    newLower: number;
    fixed: string[];
    remaining: string[];
  };
  /** A test layer of a maintenance Goal: how many tests were already failing on the base (they are not new failures). */
  baseFailing?: number;
  /** A metric layer: the measured value (the median of the runs). */
  metric?: { name: string; value: number };
  /** A Goal with `removed` criteria: the old tests the delivery dropped, as declared, and which of them other Goals had locked. */
  removal?: { tests: string[]; locked: { goalId: string; tests: string[] }[] };
  /** A refactor: how many captured tests it kept green, and which characterize Goals they come from. */
  preserved?: { tests: number; from: string[] };
};
/** What a gate decided to run at its stage: kept with the report so the assurance table can be rebuilt from the log. */
export type LayerPlanRecord = {
  stage: Stage;
  runs: { part: string; layer: LayerId; tool: string; format: string; why: LayerWhy; reduced?: boolean }[];
  /** Floor layers and flag-gated tools that did not run, and why. */
  skipped: string[];
};
export type GateResult = 'green' | 'red' | 'unverifiable' | 'needs-human' | 'pending';
export type GateEnvironment = { platform: string; shell: string; node: string };
export type GateReport = {
  historicalViolations?: HistoricalViolation[];
  historicalDigest?: string;
  historicalUsed?: string[];
  historicalGit?: HistoricalGitProof;
  gateId: string;
  goalId: string;
  goalVersion: number;
  sourceSha256: string;
  baseCommit: string;
  deliveryCommit: string;
  /** Package attempt(s) the gate was started for; a gate that finishes after one moved on is rejected. */
  attemptKey: string;
  /** Files changed from base to delivery. */
  changedFiles?: string[];
  /** Things in the diff that deserve a human look (changed tests, shared paths, build files); they do not block. */
  warnings?: string[];
  /** The setup version the Goal was pinned to when this gate ran; absent = the Goal has no setup. */
  setupVersion?: number;
  /** `post-merge` reruns the checks on the merge commit at the target branch; `close` runs the close-stage layers on the verified commit. */
  phase?: 'delivery' | 'post-merge' | 'close';
  /** The layers this gate planned (absent for a Goal without a setup, and for gates recorded before layers existed). */
  layers?: LayerPlanRecord;
  riskAssessment?: RiskEvidence;
  environment: GateEnvironment;
  checks: CheckResult[];
  result: GateResult;
  at: string;
};
export type ManualConfirmation = { checkId: string; deliveryCommit: string; by: string; note: string };

/** Source snapshots are hashed with line endings normalised so Git's autocrlf cannot fake a change. */
export function sourceDigest(text: string): string {
  return createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

/** Identifies the package attempts a Goal gate judges: a gate that finishes after one of them moved on is stale. */
export function attemptKey(state: GoalState): string {
  return Object.values(state.packages ?? {})
    .map(item => `${item.spec.id}@${item.spec.version}:${item.attempts}`)
    .sort()
    .join('|');
}

export function extractFailures(output: string, pattern: string | undefined): string[] {
  if (!pattern) return [];
  const found = new Set<string>();
  for (const match of output.matchAll(new RegExp(pattern, 'gm'))) {
    const value = (match[1] ?? match[0]).trim();
    if (value) found.add(value);
  }
  return [...found].sort();
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((item, index) => item === b[index]);

/** Repeated runs of the same commit must agree, otherwise the result is flaky and proves nothing. */
function consistent(runs: CheckRun[], timeoutMs: number): string | undefined {
  const timedOut = runs.find(run => run.timedOut);
  if (timedOut)
    return `timed out: timeoutMs ${timeoutMs}${timedOut.durationMs === undefined ? '' : `, ran ${timedOut.durationMs}ms`}`;
  const [first, ...rest] = runs;
  if (rest.some(run => (run.exitCode === 0) !== (first.exitCode === 0) || !same(run.failures, first.failures)))
    return 'flaky: repeated runs disagree';
  return undefined;
}

export function evaluateCommandCheck(check: CommandCheck, base: CheckRun[], delivery: CheckRun[]): CheckResult {
  const result = (status: CheckStatus, reason: string, newFailures: string[] = []): CheckResult => ({
    checkId: check.id,
    status,
    reason,
    base,
    delivery,
    newFailures,
  });
  if (!delivery.length) return result('unverifiable', 'delivery was not run');
  const deliveryProblem = consistent(delivery, check.timeoutMs);
  if (deliveryProblem) return result('unverifiable', `delivery ${deliveryProblem}`);
  const reportProblem = delivery.find(run => run.reportProblem)?.reportProblem;
  if (reportProblem) return result('unverifiable', `delivery report unusable: ${reportProblem}`);
  const head = delivery[0];
  if (check.expect === 'pass') {
    if (check.format && delivery.some(run => run.reportKind !== head.reportKind))
      return result('unverifiable', 'delivery report kinds disagree');
    if (check.format && head.reportKind === 'tests' && head.exitCode === 0 && head.failures.length)
      return result('unverifiable', 'delivery exited 0 but the test report contains failures');
    return head.exitCode === 0
      ? result('pass', 'exit 0 on delivery')
      : result('fail', `exit ${head.exitCode} on delivery`);
  }

  if (!base.length) return result('unverifiable', 'baseline was not run');
  const baseReportProblem = base.find(run => run.reportProblem)?.reportProblem;
  if (baseReportProblem) return result('unverifiable', `baseline report unusable: ${baseReportProblem}`);
  const baseProblem = consistent(base, check.timeoutMs);
  if (baseProblem) return result('unverifiable', `baseline ${baseProblem}`);
  if (base[0].exitCode !== 0 && !base[0].failures.length)
    return result('unverifiable', `baseline exit ${base[0].exitCode} without identifiable failures`);
  if (head.exitCode !== 0 && !head.failures.length)
    return result('fail', `delivery exit ${head.exitCode} without identifiable failures`);
  const known = new Set(base[0].failures);
  const fresh = head.failures.filter(item => !known.has(item));
  if (fresh.length) return result('fail', `${fresh.length} new failure(s) vs base`, fresh);
  return result(
    'pass',
    head.failures.length ? `${head.failures.length} failure(s) already present on base` : 'no failures',
  );
}

export function evaluateManualCheck(
  check: Extract<GoalCheck, { kind: 'manual' }>,
  deliveryCommit: string,
  confirmations: ManualConfirmation[],
): CheckResult {
  const confirmed = confirmations.find(item => item.checkId === check.id && item.deliveryCommit === deliveryCommit);
  return {
    checkId: check.id,
    status: confirmed ? 'pass' : 'manual-pending',
    reason: confirmed
      ? `confirmed by ${confirmed.by}: ${confirmed.note}`
      : 'awaiting manual confirmation on this commit',
    base: [],
    delivery: [],
    newFailures: [],
  };
}

/**
 * Files under `.apos/` are the controller's contract and skills; a delivery may add only its own
 * evidence and review files. Anything else in the diff fails the gate, so an owner cannot rewrite the
 * skills, Goal documents or sources that the Lead and reviewers trust.
 */
export function protectedChanges(goalId: string, changedFiles: string[]): string[] {
  return changedFiles.filter(
    file =>
      file.startsWith('.apos/') &&
      !file.startsWith(`.apos/goals/${goalId}/evidence/`) &&
      !file.startsWith(`.apos/goals/${goalId}/reviews/`),
  );
}
export const PROTECTED_CHECK = 'APOS-PROTECTED';
export function protectedCheck(goalId: string, changedFiles: string[]): CheckResult | undefined {
  const touched = protectedChanges(goalId, changedFiles);
  return touched.length
    ? {
        checkId: PROTECTED_CHECK,
        status: 'fail',
        reason: `delivery modifies APOS-managed files: ${touched.join(', ')}`,
        base: [],
        delivery: [],
        newFailures: [],
      }
    : undefined;
}

export function summarizeGate(checks: CheckResult[]): GateResult {
  if (checks.some(item => item.status === 'fail')) return 'red';
  if (checks.some(item => item.status === 'unverifiable')) return 'unverifiable';
  if (checks.some(item => item.status === 'needs-human')) return 'needs-human';
  if (checks.some(item => item.status === 'manual-pending')) return 'pending';
  return 'green';
}

/** Checks that some acceptance criterion depends on; only these gate the Goal. */
export function requiredChecks(goal: GoalSpec): GoalCheck[] {
  const wanted = new Set(goal.acceptance.flatMap(item => item.checkIds));
  return goal.checks.filter(item => wanted.has(item.id));
}

/** Why a recorded gate does not prove this Goal at this commit; empty when it does. */
export function gateShortfalls(goal: GoalSpec, gate: GateReport | undefined, deliveryCommit?: string): string[] {
  if (!gate) return ['no controller gate has run'];
  const problems: string[] = [];
  if (gate.goalVersion !== goal.version)
    problems.push(`gate ran for Goal v${gate.goalVersion}, current is v${goal.version}`);
  if (goal.source.sha256 !== gate.sourceSha256) problems.push('gate ran against a different source snapshot');
  if (deliveryCommit && deliveryCommit.toLowerCase() !== gate.deliveryCommit.toLowerCase())
    problems.push(`gate ran on ${gate.deliveryCommit}, not ${deliveryCommit}`);
  if (gate.result !== 'green') problems.push(`gate is ${gate.result}`);
  const passed = new Set(gate.checks.filter(item => item.status === 'pass').map(item => item.checkId));
  for (const item of goal.acceptance) {
    const missing = item.checkIds.filter(checkId => !passed.has(checkId));
    if (missing.length) problems.push(`${item.id} lacks passing check(s): ${missing.join(', ')}`);
  }
  return problems;
}
