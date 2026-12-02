import { z } from 'zod';
import { parseExecutionProposal, type ExecutionProposal } from './contracts.js';
import { UserError } from './errors.js';
import { sourceDigest } from './gate.js';
import { buildSoloHowCandidate } from './solo-how-candidate.js';
import { testMapSchema } from './test-lock.js';
import type { GoalState } from './transitions.js';

const schema = z.object({
  proposal: z.unknown(),
  commit: z.string().regex(/^[0-9a-fA-F]{40,64}$/),
  reason: z.string().trim().min(1),
  by: z.string().trim().min(1),
  weakened: z.array(z.string()),
  unchecked: z.array(z.string()),
  expectedGoalEventsDigest: z.string().regex(/^[0-9a-f]{64}$/),
  lockDigest: z.string().regex(/^[0-9a-f]{64}$/),
  candidateId: z.string().regex(/^[0-9a-f]{64}$/),
  inspection: z.object({
    files: z.record(z.string(), z.string()),
    asserts: z.record(z.string(), z.number()),
    infra: z.record(z.string(), z.string()),
    map: testMapSchema,
  }),
});
export type SoloHowCandidate = Omit<z.infer<typeof schema>, 'proposal'> & { proposal: ExecutionProposal };
export function soloHowCandidateId(
  state: GoalState,
  data: Pick<
    SoloHowCandidate,
    'proposal' | 'commit' | 'lockDigest' | 'inspection' | 'weakened' | 'unchecked' | 'expectedGoalEventsDigest'
  >,
): string {
  return sourceDigest(
    JSON.stringify({
      goalId: state.spec.id,
      goalVersion: state.spec.version,
      setupVersion: state.setupVersion,
      proposal: data.proposal,
      commit: data.commit.toLowerCase(),
      lockDigest: data.lockDigest,
      inspection: data.inspection,
      weakened: data.weakened,
      unchecked: data.unchecked,
      expectedGoalEventsDigest: data.expectedGoalEventsDigest,
    }),
  );
}
export function parseSoloHowCandidate(state: GoalState, value: unknown): SoloHowCandidate {
  const data = schema.parse(value);
  if (!state.testLock || state.soloHowCandidate)
    throw new UserError('A locked Goal without a pending HOW candidate is required');
  if (data.lockDigest !== sourceDigest(JSON.stringify(state.testLock)))
    throw new UserError('The locked tests changed; inspect again');
  const proposal = parseExecutionProposal(data.proposal);
  buildSoloHowCandidate(state, proposal);
  if (soloHowCandidateId(state, { ...data, proposal }) !== data.candidateId)
    throw new UserError('HOW candidate identity mismatch');
  return { ...data, proposal };
}
