import { riskEvidenceId, riskEvidenceSchema, riskExecutionIdentity } from './risk-evidence.js';
import { goalNeedsTests, needsTest } from './test-plan.js';
import { requireThat } from './transition-policy.js';
import type { PackageState, GoalState } from './transitions.js';

const same = (a: string | undefined, b: string | undefined) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const sameSet = (a: string[], b: string[]) =>
  JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());

/** A risk Goal with criteria that need locked tests goes through `testing`: no direct jump to `executing`. */
export function assertRiskTestingPhase(state: GoalState, testing: boolean): void {
  if (!state.risk || !goalNeedsTests(state.spec)) return;
  requireThat(testing, 'A risk Goal with criteria that need locked tests must enter testing before execution');
}

/**
 * A green package gate of a risk Goal that needs tests must sit on the lock: the lock exists, the submission is
 * based on the lock commit, and every needsTest criterion the package owns is mapped to a locked test.
 */
export function assertRiskPackageLock(state: GoalState, item: PackageState): void {
  if (!state.risk || !goalNeedsTests(state.spec)) return;
  const lock = state.testLock;
  requireThat(lock, `Risk package ${item.spec.id} cannot go green without locked tests`);
  requireThat(
    same(item.submission?.base, lock.commit),
    `Risk package ${item.spec.id} must be gated on the test lock commit`,
  );
  const owned = new Set(item.spec.acceptance.map(criterion => criterion.goalAcceptanceId).filter(Boolean));
  const missing = state.spec.acceptance
    .filter(criterion => owned.has(criterion.id) && needsTest(criterion))
    .filter(criterion => !lock.map.some(entry => entry.acceptanceId === criterion.id && entry.testIds.length))
    .map(criterion => criterion.id);
  requireThat(!missing.length, `Risk package ${item.spec.id} test lock does not cover: ${missing.join(', ')}`);
}

/**
 * A risk Multi-WP Goal verifies only on a green recorded integration assessment for the exact integration commit.
 * The append guard has already matched the pin commit and digest against the setup history.
 */
export function assertRiskIntegrationEvidence(state: GoalState, commit: string | undefined): void {
  if (!state.risk || state.proposal?.mode !== 'multi-wp') return;
  const fail = (reason: string): never => {
    throw new Error(`Risk integration evidence required: ${reason}`);
  };
  const gate = state.gate;
  if (!commit || !same(commit, state.integration?.commitRef)) return fail('verify the exact integration commit');
  if (!gate || !same(gate.deliveryCommit, commit) || gate.result !== 'green')
    return fail('no green integration gate on that commit');
  const parsed = riskEvidenceSchema.safeParse(gate.riskAssessment);
  if (!parsed.success) return fail('the integration gate has no valid risk assessment');
  const risk = parsed.data;
  const { id, ...body } = risk;
  if (id !== riskEvidenceId(body)) return fail('assessment identity does not match');
  if (risk.phase !== 'integrate' || risk.stage !== 'integrate' || risk.plan.stage !== 'integrate')
    return fail('assessment is not for the integration phase');
  if (
    risk.scope !== state.spec.id ||
    risk.goalId !== state.spec.id ||
    risk.goalVersion !== state.spec.version ||
    risk.sourceSha256 !== state.spec.source.sha256 ||
    risk.pin.version !== state.setupVersion
  )
    return fail('assessment Goal, source or setup pin does not match');
  if (risk.executionIdentity !== riskExecutionIdentity(state.proposal))
    return fail('assessment execution identity does not match');
  if (
    risk.proposal.level !== state.risk.level ||
    risk.proposal.reason !== state.risk.reason ||
    !sameSet(risk.proposal.tags ?? [], state.risk.tags ?? [])
  )
    return fail('assessment approved risk does not match');
  if (risk.problems.length) return fail(`assessment has problems: ${risk.problems.join('; ')}`);
  if (!risk.pairs.length || risk.pairs.some(pair => !same(pair.head, commit)))
    return fail('assessment diff is not for the integration commit');
}
