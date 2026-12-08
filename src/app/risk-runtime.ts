import { floorReductions } from '../domain/exceptions.js';
import { goalFlagsOf } from '../domain/goal-flags.js';
import type { CheckResult, LayerPlanRecord } from '../domain/gate.js';
import type { ProjectSetup } from '../domain/project-setup.js';
import type { SetupApproved } from '../domain/setup-history.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';
import type { CommitInspector } from '../ports/commit-inspector.js';
import { collectRiskDiff } from './risk-diff.js';
import { finalizeRiskEvidence, prepareRiskEvidence } from './risk-evidence.js';

export const riskProblem = (reason: string): CheckResult => ({
  checkId: 'APOS-RISK',
  status: 'unverifiable',
  reason,
  base: [],
  delivery: [],
  newFailures: [],
});
export type RiskRuntimeInput = {
  state: GoalState;
  events: GoalEvent[];
  setup: ProjectSetup | undefined;
  pin: SetupApproved | undefined;
  repo: string;
  inspector: CommitInspector;
  phase: 'submit' | 'integrate' | 'close' | 'post-merge';
  scope: string;
  head: string;
  effectiveBase?: string;
  verified?: string;
  targetParent?: string;
  knownDiffs?: { base: string; head: string; paths: string[] }[];
  knownDiff?: { base: string; head: string; paths: string[] };
  executionIdentity: string;
};
/** Called before any tools run, using the same state and event snapshot as the enclosing gate. */
export function prepareRiskRuntime(input: RiskRuntimeInput): {
  prepared?: ReturnType<typeof prepareRiskEvidence>;
  problem?: CheckResult;
} {
  const { state, setup, pin } = input;
  if (!state.risk && setup?.schemaVersion !== 3) return {};
  if (!state.risk) return { problem: riskProblem('v3 setup requires an approved risk proposal') };
  if (!setup || setup.schemaVersion !== 3 || !pin || pin.version !== state.setupVersion)
    return { problem: riskProblem('approved risk setup and immutable setup pin are unavailable') };
  const diff = collectRiskDiff({
    repo: input.repo,
    inspector: input.inspector,
    state,
    phase: input.phase,
    head: input.head,
    planBase: state.proposal?.baseCommit,
    effectiveBase: input.effectiveBase,
    verified: input.verified,
    targetParent: input.targetParent,
    knownDiff: input.knownDiff,
    knownDiffs: input.knownDiffs,
  });
  return {
    prepared: prepareRiskEvidence({
      setup,
      pin: { version: pin.version, commit: pin.commit.toLowerCase(), sha256: pin.sha256 },
      state,
      events: input.events,
      phase: input.phase,
      scope: input.scope,
      executionIdentity: input.executionIdentity,
      proposal: state.risk,
      diff,
      flags: goalFlagsOf(state),
    }),
  };
}
export function finishRiskRuntime(prepared: ReturnType<typeof prepareRiskEvidence>, plan: LayerPlanRecord) {
  const { state, scope } = prepared.input;
  const evidence = finalizeRiskEvidence(prepared, plan, floorReductions(state, scope, prepared.stage));
  return { evidence, checks: evidence.problems.length ? [riskProblem(evidence.problems.join('; '))] : [] };
}
