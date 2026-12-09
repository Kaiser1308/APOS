import { parseWorkPackage, type WorkPackageSpec } from '../domain/packages.js';
import { assertPackageCheckCoverage } from '../domain/package-check-coverage.js';
import { newEvent } from './events.js';
import { applyEvent, minutesOverBudget, type GoalEventType, type GoalState } from '../domain/transitions.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { CommitInspector } from '../ports/commit-inspector.js';
import { sourceDigest, summarizeGate, type GateReport, type GateResult } from '../domain/gate.js';
import { INFRA_CHECK, SCOPE_CHECK } from '../domain/assurance.js';
import { randomUUID } from 'node:crypto';
import { reviewOverrideBy, reviewRef } from '../domain/review-tests.js';
import { UserError } from '../domain/errors.js';
import type { GateService } from './gate-service.js';
import { GitCommitInspector } from './integration.js';
import { exceptionsSeenUnder, hasPassingRiskEvidence } from './package-risk-preview.js';
import type { HistoricalCheck, HistoricalViolation } from './historical-gate.js';

export type SubmitResult = {
  result: GateResult;
  reasons: string[];
  warnings: string[];
  historicalViolations?: HistoricalViolation[];
};
type Delivery = { gate: GateService; repoPath: string; inspector?: CommitInspector; historical?: HistoricalCheck };

/** The Lead's plan edits (which packages a Goal has) and the delivery of a package: `submit`. */
export class PackageService {
  constructor(
    private readonly store: GoalRepository,
    private readonly delivery?: Delivery,
  ) {}

  private record(goalId: string, type: GoalEventType, data: unknown): void {
    this.store.append(newEvent(goalId, type, data));
  }

  /** A Goal pinned to a setup scopes every package: a package without `paths` would run with no scope check. */
  private requirePaths(goalId: string, spec: WorkPackageSpec): void {
    if (this.store.getGoal(goalId)?.setupVersion !== undefined && !spec.paths?.length)
      throw new UserError(`${spec.id} has no paths: the gate needs to know which files the package may change`);
  }

  add(goalId: string, value: unknown, reason?: string, by = 'lead'): WorkPackageSpec {
    const spec = parseWorkPackage(value);
    this.requirePaths(goalId, spec);
    const state = this.store.getGoal(goalId);
    const drafting = state?.status === 'planned' && reason === undefined;
    this.record(goalId, drafting ? 'package-added' : 'package-plan-added', drafting ? spec : { spec, reason, by });
    return spec;
  }

  remove(goalId: string, packageId: string, reason: string, by = 'lead'): void {
    this.record(goalId, 'package-removed', { packageId, reason, by });
  }

  revise(goalId: string, value: unknown, reason: string, by = 'lead'): WorkPackageSpec {
    const spec = parseWorkPackage(value);
    this.requirePaths(goalId, spec);
    assertPackageCheckCoverage(this.store.getGoal(goalId), spec);
    this.record(goalId, 'package-revised', { spec, reason, by });
    return spec;
  }

  /**
   * Past the approved minutes nothing more is gated. `ask` blocks the Goal so the Human sees it in the inbox; `stop`
   * only refuses (and writes nothing): ending a Goal stays the Human's decision, and raising the budget
   * (`goal appetite`) lets submissions continue.
   */
  private enforceTimeBudget(goalId: string, state: GoalState, at: string, eventIds: string[]): void {
    const over = minutesOverBudget(state, at);
    if (!over) return;
    if ((state.appetite?.overrun ?? 'ask') === 'stop')
      throw new UserError(
        `${goalId}: time budget exhausted (${over}) and the overrun policy is stop: no more submissions. Raise the budget with \`apos goal appetite\` or stop the Goal`,
      );
    this.store.append(
      newEvent(goalId, 'blocked', {
        kind: 'external',
        note: `time budget exhausted: ${over}`,
        expectedGoalEventsDigest: sourceDigest(JSON.stringify(eventIds)),
      }),
    );
    throw new UserError(
      `${goalId} is blocked: time budget exhausted (${over}). Raise it with \`apos goal appetite\` and resolve the blocker, or stop the Goal`,
    );
  }

  /**
   * A package that needed a human on this very commit and has an approved exception for it is judged again from the
   * gate that already ran, with the sensitive-file decision marked approved: nothing is run twice for the same commit.
   * `submit` also requires a risk-active Goal to prove that the risk assessment is unchanged.
   */
  private approvedReport(state: GoalState, packageId: string, commit: string, base: string): GateReport | undefined {
    const item = state.packages?.[packageId];
    const prior = item?.gate;
    if (!item || item.status !== 'needs-human' || prior?.result !== 'needs-human') return undefined;
    if (prior.goalId !== state.spec.id) return undefined;
    if (prior.deliveryCommit.toLowerCase() !== commit.toLowerCase()) return undefined;
    if (prior.baseCommit.toLowerCase() !== base.toLowerCase()) return undefined;
    // Every check that waits for a decision needs its own approval (a sensitive file, test infrastructure).
    const kindOf: Record<string, 'needs-human' | 'tests-infra'> = {
      [SCOPE_CHECK]: 'needs-human',
      [INFRA_CHECK]: 'tests-infra',
    };
    const waiting = prior.checks.filter(check => check.status === 'needs-human');
    const approvals = waiting.map(check =>
      [...(state.exceptions ?? [])]
        .reverse()
        .find(
          entry =>
            entry.kind === kindOf[check.checkId] &&
            entry.ref === packageId &&
            entry.commit.toLowerCase() === commit.toLowerCase(),
        ),
    );
    if (!waiting.length || approvals.some(entry => !entry)) return undefined;
    const checks = prior.checks.map(check => {
      const approval = approvals[waiting.indexOf(check)];
      return approval
        ? { ...check, status: 'pass' as const, reason: `${check.reason}, duyệt bởi ${approval.by}: ${approval.reason}` }
        : check;
    });
    return {
      ...prior,
      gateId: `GATE-${randomUUID()}`,
      checks,
      result: summarizeGate(checks),
      at: new Date().toISOString(),
    };
  }

  /**
   * Runs the gate on `commit` right now and records the outcome. The commit is checked first and the gate runs
   * before anything is written, so an invalid commit or an interrupted gate leaves the log as it was. A solo
   * package that goes green also verifies the Goal.
   */
  async submit(goalId: string, packageId: string, commit: string, by: string): Promise<SubmitResult> {
    if (!this.delivery) throw new Error('Submitting a package needs a gate and the repository path');
    const { gate, repoPath } = this.delivery;
    const inspector = this.delivery.inspector ?? new GitCommitInspector();
    const events = this.store.events(goalId);
    const eventIds = events.map(event => event.id);
    const state = this.store.getGoal(goalId);
    if (!state) throw new UserError(`Goal not found: ${goalId}`);
    if (state.status === 'legacy')
      throw new UserError(`${goalId} is a legacy Goal recorded by an older APOS: it is read-only`);
    if (state.status !== 'executing')
      throw new UserError(
        `${goalId} is ${state.status}${state.blocker ? ` (${state.blocker.note})` : ''}: only an executing Goal takes a submission${state.status === 'planned' ? '; run `apos lead commit` first' : state.status === 'testing' ? '; the acceptance tests are not locked yet: run `apos tests submit` first' : ''}`,
      );
    const item = state.packages?.[packageId];
    if (!item) throw new UserError(`Unknown package ${packageId} of ${goalId}`);
    if (!['pending', 'red', 'needs-human', 'submitted'].includes(item.status))
      throw new UserError(
        `${packageId} is ${item.status}: only a pending, red or needs-human package can be submitted`,
      );
    if (!/^[0-9a-fA-F]{40,64}$/.test(commit)) throw new UserError('Submit the full commit sha');
    // With locked tests every package is gated on top of the commit that locked them.
    const planBase = state.proposal?.baseCommit;
    const base = state.testLock?.commit ?? planBase;
    if (!base) throw new UserError(`${goalId} has no proposal.baseCommit to gate against`);
    if (!inspector.exists(repoPath, commit)) throw new UserError(`Commit ${commit} does not exist in this repository`);
    const history = this.delivery.historical?.(goalId, commit);
    if (history?.violations.some(item => item.kind === 'shallow'))
      return {
        result: 'red',
        reasons: history.reasons.map(reason => `APOS-HISTORICAL fail: ${reason}`),
        warnings: [],
        historicalViolations: history.violations,
      };
    if (!inspector.contains(repoPath, base, commit))
      throw new UserError(
        state.testLock
          ? `Commit ${commit} does not contain the commit that locked the tests (${base}): rebase ${packageId} onto it, then submit again`
          : state.spec.kind === 'maintenance'
            ? `Commit ${commit} does not contain the base ${base} of ${packageId}: rebase the change onto it (a pull request opened before the base moved), then submit again`
            : `Commit ${commit} does not contain the base ${base} of ${packageId}`,
      );

    // What a review added is locked into the next delivery: build on the review commit (unless the Lead overrode the block).
    for (const review of state.reviewTests ?? [])
      if (
        review.packageId === packageId &&
        !reviewOverrideBy(state, review) &&
        !inspector.contains(repoPath, review.reviewCommit, commit)
      )
        throw new UserError(
          `Commit ${commit} does not contain the review commit ${review.reviewCommit}, whose tests are locked into the next delivery of ${packageId}: build on it, or ask for an exception \`review-overridden\` (--ref ${reviewRef(review, goalId)})`,
        );

    const notGreen = item.spec.dependencies.filter(dep => state.packages?.[dep]?.status !== 'green');
    if (notGreen.length)
      throw new UserError(`${packageId} depends on ${notGreen.join(', ')}, which must be green first`);
    const checkedAt = new Date().toISOString();
    this.enforceTimeBudget(goalId, state, checkedAt, eventIds);

    // A risk-active Goal accepts only approvals given for the assessment that is about to be reused.
    let approved = this.approvedReport(
      state.risk
        ? { ...state, exceptions: exceptionsSeenUnder(state, events, packageId, item.gate?.riskAssessment?.id) }
        : state,
      packageId,
      commit,
      base,
    );
    let preview: ReturnType<GateService['previewPackageRisk']>;
    if (approved && state.risk) {
      if (hasPassingRiskEvidence(approved))
        preview = gate.previewPackageRisk(state, events, packageId, repoPath, commit, base);
      if (!preview?.id || approved.riskAssessment?.id !== preview.id) approved = undefined;
    }
    const original = approved ?? gate.runPackage(goalId, packageId, repoPath, commit, base, preview?.snapshot, history);
    const checks = history
      ? [
          ...original.checks.filter(check => check.checkId !== 'APOS-HISTORICAL'),
          {
            checkId: 'APOS-HISTORICAL',
            status: history.violations.length ? ('fail' as const) : ('pass' as const),
            reason: history.reasons.join('; ') || 'historical locked bytes match',
            base: [],
            delivery: [],
            newFailures: [],
          },
        ]
      : original.checks;
    const report = {
      ...original,
      checks,
      result: summarizeGate(checks),
      ...(history
        ? {
            historicalViolations: history.violations,
            historicalDigest: history.digest,
            historicalUsed: history.used,
            historicalGit: history.gitProof,
          }
        : {}),
    };
    const submissionId = randomUUID();
    // Stamped with the time of the budget check above, so a long gate cannot push the submission past the budget.
    const submitted = newEvent(
      goalId,
      'package-submitted',
      {
        packageId,
        version: item.spec.version,
        commit,
        base,
        by,
        submissionId,
        expectedGoalStateDigest: sourceDigest(JSON.stringify(state)),
        expectedGoalEventsDigest: sourceDigest(JSON.stringify(eventIds)),
        ...(history
          ? {
              expectedHistoricalDigest: history.digest,
              expectedHistoricalCommit: history.commit,
              expectedHistoricalGit: history.gitProof,
            }
          : {}),
      },
      checkedAt,
    );
    this.store.append(submitted);
    this.store.append(
      newEvent(goalId, 'package-gate-recorded', {
        packageId,
        submissionId,
        expectedGoalStateDigest: sourceDigest(JSON.stringify(applyEvent(state, submitted))),
        expectedGoalEventsDigest: sourceDigest(JSON.stringify([...eventIds, submitted.id])),
        ...(history
          ? {
              expectedHistoricalDigest: history.digest,
              expectedHistoricalCommit: history.commit,
              expectedHistoricalGit: history.gitProof,
            }
          : {}),
        report: { ...report, attemptKey: `${packageId}@${item.spec.version}:${item.attempts}` },
        signature: report.checks
          .filter(check => check.status !== 'pass')
          .map(check => `${check.checkId}[${check.newFailures.join(',')}]`)
          .sort()
          .join('|'),
      }),
    );
    return {
      result: report.result,
      reasons: report.checks
        .filter(check => check.status !== 'pass')
        .map(check => `${check.checkId} ${check.status}: ${check.reason}`),
      warnings: report.warnings ?? [],
      ...(history ? { historicalViolations: history.violations } : {}),
    };
  }
}
