import { UserError } from '../domain/errors.js';
import { assertTestInfraUnchanged } from './test-infra-guard.js';
import type { SoloHowCandidate } from '../domain/solo-how-stage.js';
import type { TestLock } from '../domain/test-lock.js';
import type { GoalEvent } from '../domain/transitions.js';

/** An activation can only follow the exact staged candidate or its weakening approval. */
export function assertSoloHowActivationHistory(
  goalId: string,
  candidate: SoloHowCandidate | undefined,
  last: GoalEvent | undefined,
  lock: TestLock | undefined,
): void {
  const expected = candidate?.weakened.length ? 'solo-how-weakening-approved' : 'solo-how-candidate';
  const ref =
    expected === 'solo-how-candidate'
      ? (last?.data as { candidateId?: unknown } | undefined)?.candidateId
      : (last?.data as { ref?: unknown } | undefined)?.ref;
  if (!candidate || last?.type !== expected || ref !== candidate.candidateId)
    throw new UserError(
      `Goal history changed since the HOW candidate was staged for ${goalId}; discard and inspect again`,
    );
  if (!lock) throw new UserError('The locked test infrastructure baseline is missing');
  assertTestInfraUnchanged(lock, candidate.inspection.infra);
}
