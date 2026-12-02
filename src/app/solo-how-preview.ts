import { buildSoloHowCandidate } from '../domain/solo-how-candidate.js';
import { UserError } from '../domain/errors.js';
import { sourceDigest } from '../domain/gate.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import { GitCommitInspector } from './integration.js';
import { inspectTests } from './test-lock-checks.js';
import type { TestLockDeps } from './test-lock.js';

/** Inspects a proposed HOW and successor tests without writing any journal events. */
export class SoloHowPreview {
  constructor(
    private readonly store: GoalRepository,
    private readonly deps: TestLockDeps,
  ) {}
  inspect(goalId: string, value: unknown, commit: string) {
    const head = sourceDigest(JSON.stringify(this.store.events(goalId).map(event => event.id)));
    const state = this.store.getGoal(goalId);
    if (!state) throw new UserError(`Goal not found: ${goalId}`);
    if (!state.testLock) throw new UserError(`${goalId} has no locked tests`);
    const candidate = buildSoloHowCandidate(state, value);
    const inspector = this.deps.inspector ?? new GitCommitInspector();
    if (!/^[0-9a-fA-F]{40,64}$/.test(commit) || !inspector.exists(this.deps.repoPath, commit))
      throw new UserError('Candidate tests need the full sha of an existing commit');
    const seen = inspectTests({
      store: this.store,
      repo: this.deps.repoPath,
      state: candidate,
      setup: this.deps.loadSetup(state),
      commit,
      from: state.testLock.commit,
      inspector,
      runner: this.deps.runner,
      revising: state.testLock,
    });
    if (head !== sourceDigest(JSON.stringify(this.store.events(goalId).map(event => event.id))))
      throw new UserError(`Goal history changed while inspecting ${goalId}; rerun the preview`);
    return { ...seen, candidate, expectedGoalEventsDigest: head };
  }
}
