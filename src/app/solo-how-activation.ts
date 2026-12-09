import { newEvent } from './events.js';
import { SoloHowPreview } from './solo-how-preview.js';
import { UserError } from '../domain/errors.js';
import { sourceDigest } from '../domain/gate.js';
import type { GoalState } from '../domain/transitions.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { TestLockDeps } from './test-lock.js';

/** Rechecks the exact candidate before requesting one atomic journal transition. */
export class SoloHowActivation {
  constructor(
    private readonly store: GoalRepository,
    private readonly deps: TestLockDeps & { planProblems?: (state: GoalState) => string[] },
  ) {}
  activate(goalId: string, candidateId: string, by: string): void {
    if (!by.trim()) throw new UserError('Activation author is required');
    const state = this.store.getGoal(goalId);
    const candidate = state?.soloHowCandidate;
    if (!state || !candidate || candidate.candidateId !== candidateId)
      throw new UserError('Current HOW candidate identity required');
    if (candidate.weakened.length && state.soloHowApproval?.candidateId !== candidateId)
      throw new UserError('The HOW candidate needs a tests-weakened approval');
    const history = this.deps.historical?.(goalId, candidate.commit);
    if (history?.violations.length)
      throw new UserError(history.reasons.map(reason => `APOS-HISTORICAL fail: ${reason}`).join('; '));
    const preview = new SoloHowPreview(this.store, this.deps).inspect(goalId, candidate.proposal, candidate.commit);
    if (preview.problems.length) throw new UserError(`Candidate checks failed: ${preview.problems.join('; ')}`);
    const inspection = { files: preview.files, asserts: preview.asserts, infra: preview.infra, map: preview.map };
    if (
      JSON.stringify(inspection) !== JSON.stringify(candidate.inspection) ||
      JSON.stringify(preview.weakened) !== JSON.stringify(candidate.weakened) ||
      JSON.stringify(preview.unchecked) !== JSON.stringify(candidate.unchecked)
    )
      throw new UserError('Candidate inspection changed; discard and inspect again');
    const events = this.store.events(goalId);
    if (sourceDigest(JSON.stringify(events.map(event => event.id))) !== preview.expectedGoalEventsDigest)
      throw new UserError('Goal history changed while inspecting the candidate');
    this.store.append(
      newEvent(goalId, 'solo-how-activated', {
        candidateId,
        by,
        expectedGoalEventsDigest: preview.expectedGoalEventsDigest,
        ...(history
          ? {
              expectedHistoricalDigest: history.digest,
              expectedHistoricalCommit: history.commit,
              expectedHistoricalGit: history.gitProof,
            }
          : {}),
        ...(history?.used.length ? { historicalUsed: history.used } : {}),
      }),
    );
  }
}
