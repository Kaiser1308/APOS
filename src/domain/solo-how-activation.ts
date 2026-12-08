import { z } from 'zod';
import { UserError } from './errors.js';
import { sourceDigest } from './gate.js';
import { buildSoloHowCandidate } from './solo-how-candidate.js';
import { applyTestLockEvent } from './test-lock.js';
import type { GoalEvent, GoalState } from './transitions.js';

const schema = z.object({
  candidateId: z.string().regex(/^[0-9a-f]{64}$/),
  by: z.string().trim().min(1),
  expectedGoalEventsDigest: z.string().regex(/^[0-9a-f]{64}$/),
});

/** Atomically applies the staged plan and test lock; only the journal authorizes an append. */
export function applySoloHowActivation(state: GoalState, event: GoalEvent): GoalState {
  const data = schema.parse(event.data);
  const candidate = state.soloHowCandidate;
  if (!candidate || candidate.candidateId !== data.candidateId)
    throw new UserError('Current HOW candidate identity required');
  if (!state.testLock || sourceDigest(JSON.stringify(state.testLock)) !== candidate.lockDigest)
    throw new UserError('The locked tests changed; discard and inspect again');
  buildSoloHowCandidate(state, candidate.proposal);
  if (
    candidate.weakened.length &&
    (state.soloHowApproval?.candidateId !== candidate.candidateId ||
      state.soloHowApproval.commit.toLowerCase() !== candidate.commit.toLowerCase())
  )
    throw new UserError('The HOW candidate needs a tests-weakened approval');
  const locked = applyTestLockEvent(state, {
    ...event,
    type: 'tests-locked',
    data: {
      ...candidate.inspection,
      commit: candidate.commit,
      unchecked: candidate.unchecked,
      revisionOf: state.testLock.commit,
      reason: candidate.reason,
      by: data.by,
    },
  });
  const planned = buildSoloHowCandidate(locked, candidate.proposal);
  const item = planned.packages!['WP-MAIN']!;
  return {
    ...planned,
    proposalApprovedVersion: candidate.proposal.version,
    packages: { ...planned.packages, 'WP-MAIN': { ...item, spec: { ...item.spec, version: item.spec.version + 1 } } },
    evidence: [],
    reviews: [],
    manualConfirmations: [],
    verifiedCommit: undefined,
    closeGate: undefined,
    postMergeGate: undefined,
    exceptions: state.exceptions?.filter(
      entry => !['needs-human', 'tests-infra', 'tests-weakened'].includes(entry.kind),
    ),
    soloHowCandidate: undefined,
    soloHowApproval: undefined,
  };
}
