import { newEvent } from './events.js';
import { SoloHowPreview } from './solo-how-preview.js';
import { sourceDigest } from '../domain/gate.js';
import { soloHowCandidateId } from '../domain/solo-how-stage.js';
import { UserError } from '../domain/errors.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { TestLockDeps } from './test-lock.js';
import type { GoalState } from '../domain/transitions.js';

/** Stages an inspected candidate; it does not activate it or authorize weaker tests. */
export class SoloHowStage {
  constructor(
    private readonly store: GoalRepository,
    private readonly deps: TestLockDeps & { planProblems?: (state: GoalState) => string[] },
  ) {}
  stage(goalId: string, value: unknown, commit: string, reason: string, by: string) {
    if (!reason.trim() || !by.trim()) throw new UserError('Candidate reason and author are required');
    const before = this.store.getGoal(goalId);
    if (!before?.testLock || before.soloHowCandidate)
      throw new UserError('A locked Goal without a pending HOW candidate is required');
    const preview = new SoloHowPreview(this.store, this.deps).inspect(goalId, value, commit);
    if (preview.problems.length) return { ok: false as const, problems: preview.problems };
    const identity = {
      proposal: preview.candidate.proposal!,
      commit,
      lockDigest: sourceDigest(JSON.stringify(before.testLock)),
      inspection: { files: preview.files, asserts: preview.asserts, infra: preview.infra, map: preview.map },
      weakened: preview.weakened,
      unchecked: preview.unchecked,
      expectedGoalEventsDigest: preview.expectedGoalEventsDigest,
    };
    const candidateId = soloHowCandidateId(before, identity);
    this.store.append(
      newEvent(goalId, 'solo-how-candidate', {
        ...identity,
        candidateId,
        reason,
        by,
      }),
    );
    return { ok: true as const, problems: [], weakened: preview.weakened, unchecked: preview.unchecked, candidateId };
  }
  discard(goalId: string, candidateId: string, by: string): void {
    const events = this.store.events(goalId);
    this.store.append(
      newEvent(goalId, 'solo-how-discarded', {
        candidateId,
        by,
        expectedGoalEventsDigest: sourceDigest(JSON.stringify(events.map(event => event.id))),
      }),
    );
  }
}
