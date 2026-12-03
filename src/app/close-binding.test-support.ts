import { sourceDigest } from '../domain/gate.js';
import type { GoalRepository } from '../ports/goal-repository.js';

/** Synthetic confirmation input captured before a test makes its close decision. */
export function closeBindingFixture(store: GoalRepository, goalId: string) {
  const confirmedEvents = store.events(goalId).map(event => event.id);
  const state = store.getGoal(goalId);
  return {
    confirmedEvents,
    expectedGoalEventsDigest: sourceDigest(JSON.stringify(confirmedEvents)),
    deliveryGateId: state?.gate?.gateId,
    verifiedCommit: state?.verifiedCommit,
    closeGateId: state?.closeGate?.gateId,
    postMergeGateId: state?.postMergeGate?.gateId,
  };
}
