import { riskExecutionIdentity } from '../domain/risk-evidence.js';
import { GateCommandRunner } from './gate-command-runner.js';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { newEvent } from './events.js';
import {
  attemptKey,
  protectedCheck,
  evaluateManualCheck,
  requiredChecks,
  sourceDigest,
  summarizeGate,
  type CheckResult,
  type GateReport,
} from '../domain/gate.js';
import { gateWarnings } from '../domain/reviews.js';
import { UserError } from '../domain/errors.js';
import { assertGitRoot } from '../store/project-history.js';
import { GitCommitInspector } from './integration.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { CommitInspector } from '../ports/commit-inspector.js';
import { untrustedProtectedFiles } from './protected-milestones.js';
import { ShellExecutor, type CommandExecutor } from './shell-executor.js';
import { GitWorktreeFactory, type WorkspaceFactory } from './gate-workspace.js';
import type { AssuranceService } from './assurance-service.js';
import { recordCloseGate } from './close-gate.js';
import {
  capturePackageRisk,
  snapshotMatches,
  previewPackageRisk,
  type PackageRiskSnapshot,
} from './package-risk-preview.js';
import { finishRiskRuntime, riskProblem } from './risk-runtime.js';
import { hotfixCheck } from '../domain/hotfix.js';

export type { CommandExecutor, ExecResult } from './shell-executor.js';
export { ShellExecutor } from './shell-executor.js';
export type { Workspace, WorkspaceFactory } from './gate-workspace.js';
export { GitWorktreeFactory } from './gate-workspace.js';

/** sha256 of the committed source snapshot, or undefined when none is committed. */
export function committedSourceDigest(repoPath: string, goalId: string): string | undefined {
  try {
    const text = execFileSync('git', ['-C', assertGitRoot(repoPath), 'show', `HEAD:.apos/goals/${goalId}/source.md`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return sourceDigest(text);
  } catch {
    return undefined;
  }
}

export type GateOptions = {
  inspector?: CommitInspector;
  workspaces?: WorkspaceFactory;
  executor?: CommandExecutor;
  /** Logs live outside the managed repo so owners cannot edit or commit them. */
  artifactRoot?: string;
  sourceDigest?: (repoPath: string, goalId: string) => string | undefined;
  /** The locked-tests, inventory and scope checks of a package gate; without it a gate runs the Goal's checks only. */
  assurance?: Pick<AssuranceService, 'checks' | 'layerChecks'> & Partial<Pick<AssuranceService, 'prepareRisk'>>;
  now?: () => string;
};

export class GateService {
  private readonly inspector: CommitInspector;
  private readonly commands: GateCommandRunner;
  private readonly executor: CommandExecutor;
  private readonly artifactRoot: string;
  private readonly digest: (repoPath: string, goalId: string) => string | undefined;
  private readonly now: () => string;
  private readonly assurance?: Pick<AssuranceService, 'checks' | 'layerChecks'> &
    Partial<Pick<AssuranceService, 'prepareRisk'>>;

  constructor(
    private readonly store: GoalRepository,
    options: GateOptions = {},
  ) {
    this.inspector = options.inspector ?? new GitCommitInspector();
    this.executor = options.executor ?? new ShellExecutor();
    this.commands = new GateCommandRunner(
      this.executor,
      options.workspaces ?? new GitWorktreeFactory({ executor: this.executor }),
    );
    this.artifactRoot =
      options.artifactRoot ??
      process.env.APOS_ARTIFACTS ??
      store.artifactRoot?.() ??
      join(homedir(), '.apos', 'artifacts');
    this.digest =
      options.sourceDigest ??
      (store.currentSourceDigest
        ? (_repo: string, goalId: string) => store.currentSourceDigest!(goalId)
        : committedSourceDigest);
    this.now = options.now ?? (() => new Date().toISOString());
    this.assurance = options.assurance;
  }
  /** Reruns the Goal's checks on the merge commit, against the target head the merge was made on. */
  runPostMerge(goalId: string, repoPath: string): GateReport {
    const initial = this.store.getGoal(goalId);
    const events = initial?.risk ? this.store.events(goalId) : [];
    const state = initial?.risk ? this.store.getGoal(goalId) : initial;
    if (state?.status !== 'verified' || !state.merge)
      throw new Error('Merged, verified Goal required for the post-merge gate');
    const parent = execFileSync('git', ['-C', assertGitRoot(repoPath), 'rev-parse', `${state.merge.mergeCommit}^1`], {
      encoding: 'utf8',
    }).trim();
    return this.execute(
      goalId,
      repoPath,
      { deliveryCommit: state.merge.mergeCommit, baseCommit: parent },
      'post-merge',
      state,
      events,
    );
  }
  /** The command-free half of `runPackage` for a risk-active Goal, on the caller's captured state and events. */
  previewPackageRisk(
    state: NonNullable<ReturnType<GoalRepository['getGoal']>>,
    events: ReturnType<GoalRepository['events']>,
    packageId: string,
    repo: string,
    head: string,
    base: string,
  ) {
    if (this.digest(repo, state.spec.id) !== state.spec.source.sha256) return undefined;
    const { inspector, assurance } = this;
    return previewPackageRisk({ state, events, packageId, head, base, repo, inspector, assurance });
  }
  /**
   * Runs the Goal checks a package's acceptance names, on the submitted commit against the package base. Pure: it
   * records nothing, so a gate that is interrupted leaves no trace and the package can simply be submitted again.
   */
  runPackage(
    goalId: string,
    packageId: string,
    repoPath: string,
    head: string,
    base: string,
    snapshot?: PackageRiskSnapshot,
  ): GateReport {
    const reuse = snapshot && snapshotMatches(snapshot, goalId, packageId, head, base) ? snapshot : undefined;
    const initial = reuse?.state ?? this.store.getGoal(goalId);
    const events = reuse?.events ?? (initial?.risk ? this.store.events(goalId) : []);
    const state = reuse?.state ?? (initial?.risk ? this.store.getGoal(goalId) : initial);
    const item = state?.packages?.[packageId];
    if (!state || !item) throw new UserError(`Unknown package ${packageId} of ${goalId}`);
    if (this.digest(repoPath, goalId) !== state.spec.source.sha256)
      throw new UserError('Source snapshot changed or missing since approval; revise the Goal before gating');
    const { inspector, assurance } = this;
    const { changedFiles, risk } =
      reuse ?? capturePackageRisk({ state, events, packageId, head, base, repo: repoPath, inspector, assurance });
    const missingRisk = state.risk && !risk ? riskProblem('risk assessment machinery unavailable') : undefined;
    const wanted = new Set(item.spec.acceptance.flatMap(criterion => criterion.checkIds ?? []));
    const artifacts = join(this.artifactRoot, goalId, `${packageId}-${randomUUID()}`);
    mkdirSync(artifacts, { recursive: true });
    const checks: CheckResult[] = state.spec.checks
      .filter(check => wanted.has(check.id))
      .map(check => {
        if (check.kind === 'manual') return evaluateManualCheck(check, head, state.manualConfirmations ?? []);
        const baseRuns =
          check.expect === 'no-new-failures' ? this.commands.runMany(check, repoPath, base, 'base', artifacts) : [];
        return this.commands.evaluate(check, repoPath, head, baseRuns, artifacts);
      });
    const missingDependencies = item.spec.dependencies.filter(dep => {
      const commit = state.packages?.[dep]?.gate?.deliveryCommit;
      return state.packages?.[dep]?.status !== 'green' || !commit || !this.inspector.contains(repoPath, commit, head);
    });
    if (missingDependencies.length)
      checks.push({
        checkId: 'APOS-DEPENDENCIES',
        status: 'fail',
        reason: `delivery does not contain green dependency commits: ${missingDependencies.join(', ')}`,
        base: [],
        delivery: [],
        newFailures: [],
      });
    if (state.hotfix)
      checks.push(
        hotfixCheck({ hotfix: state.hotfix, contains: this.inspector.contains(repoPath, state.hotfix.commit, head) }),
      );
    const guard = protectedCheck(goalId, untrustedProtectedFiles(this.store, goalId, repoPath, head, changedFiles));
    if (guard) checks.push(guard);
    if (!risk?.problem)
      checks.push(
        ...(this.assurance?.checks(state, item, head, base, changedFiles, risk?.prepared?.input.setup) ?? []),
      );
    const layered = risk?.problem
      ? undefined
      : this.assurance?.layerChecks(state, {
          stage: 'submit',
          scope: packageId,
          head,
          base,
          changed: changedFiles,
          riskTools: risk?.prepared?.assessment.tools,
          setupSnapshot: risk?.prepared?.input.setup,
        });
    checks.push(...(layered?.checks ?? []));
    const finished = risk?.prepared && layered?.layers ? finishRiskRuntime(risk.prepared, layered.layers) : undefined;
    if (missingRisk) checks.push(missingRisk);
    if (risk?.problem) checks.push(risk.problem);
    if (risk?.prepared && !finished) checks.push(riskProblem('risk layer plan unavailable'));
    checks.push(...(finished?.checks ?? []));
    const report: GateReport = {
      gateId: `GATE-${randomUUID()}`,
      goalId,
      goalVersion: state.spec.version,
      sourceSha256: state.spec.source.sha256,
      baseCommit: base,
      deliveryCommit: head,
      attemptKey: `${item.spec.id}@${item.spec.version}:${item.attempts}`,
      ...(state.setupVersion === undefined ? {} : { setupVersion: state.setupVersion }),
      phase: 'delivery',
      ...(layered?.layers ? { layers: layered.layers } : {}),
      ...(finished ? { riskAssessment: finished.evidence } : {}),
      changedFiles,
      warnings: gateWarnings({
        spec: state.spec,
        proposal: state.proposal,
        changedFiles,
        testLocked: Boolean(state.testLock),
      }),
      environment: { platform: process.platform, shell: this.executor.shell, node: process.version },
      checks,
      result: summarizeGate(checks),
      at: this.now(),
    };
    writeFileSync(join(artifacts, 'report.json'), JSON.stringify(report, null, 2));
    return report;
  }
  run(goalId: string, repoPath: string, input: { deliveryCommit: string; baseCommit?: string }): GateReport {
    const initial = this.store.getGoal(goalId);
    const events = initial?.risk ? this.store.events(goalId) : [];
    const state = initial?.risk ? this.store.getGoal(goalId) : initial;
    if (!state || state.status !== 'executing') throw new Error('Executing Goal required for gate');
    if (state.risk && state.proposal?.mode !== 'multi-wp')
      throw new UserError('Risk solo delivery must use package submit');
    return this.execute(goalId, repoPath, input, 'delivery', state, events);
  }
  private execute(
    goalId: string,
    repoPath: string,
    input: { deliveryCommit: string; baseCommit?: string },
    phase: 'delivery' | 'post-merge',
    state: NonNullable<ReturnType<GoalRepository['getGoal']>>,
    events: ReturnType<GoalRepository['events']>,
  ): GateReport {
    const current = this.digest(repoPath, goalId);
    if (current !== state.spec.source.sha256)
      throw new Error('Source snapshot changed or missing since approval; revise the Goal before gating');
    if (
      phase === 'delivery' &&
      state.proposal?.mode === 'multi-wp' &&
      input.baseCommit &&
      input.baseCommit.toLowerCase() !== state.proposal.baseCommit?.toLowerCase()
    )
      throw new Error('Multi-WP integration gate must use the proposal base commit');
    const baseCommit = input.baseCommit ?? state.proposal?.baseCommit;
    if (!baseCommit) throw new Error('Base commit unknown; record it in the proposal or pass --base');
    for (const [label, ref] of [
      ['base', baseCommit],
      ['delivery', input.deliveryCommit],
    ] as const) {
      if (!this.inspector.exists(repoPath, ref))
        throw new Error(`Full ${label} commit required and must exist: ${ref}`);
    }
    if (!this.inspector.contains(repoPath, baseCommit, input.deliveryCommit))
      throw new Error('Delivery commit does not descend from the base commit');

    const attempt = attemptKey(state);
    const gateId = `GATE-${randomUUID()}`;
    const artifacts = join(this.artifactRoot, goalId, gateId);
    mkdirSync(artifacts, { recursive: true });
    let changedFiles: string[] = [];
    let changedReadable = false;
    try {
      changedFiles = this.inspector.files(repoPath, input.deliveryCommit, baseCommit);
      changedReadable = true;
    } catch (error) {
      if (!state.risk) throw error;
    }
    let layerChanged = changedFiles;
    let planReadable = changedReadable;
    const planBase = state.proposal?.baseCommit;
    if (phase === 'post-merge' && planBase && planBase.toLowerCase() !== baseCommit.toLowerCase()) {
      try {
        layerChanged = this.inspector.files(repoPath, input.deliveryCommit, planBase);
        planReadable = true;
      } catch (error) {
        if (!state.risk) throw error;
        layerChanged = [];
        planReadable = false;
      }
    }
    const knownDiffs = [
      ...(changedReadable ? [{ base: baseCommit, head: input.deliveryCommit, paths: changedFiles }] : []),
      ...(phase === 'post-merge' && planBase && planReadable
        ? [{ base: planBase, head: input.deliveryCommit, paths: layerChanged }]
        : []),
    ];
    const risk = state.risk
      ? this.assurance?.prepareRisk?.(state, {
          events,
          phase: phase === 'post-merge' ? 'post-merge' : 'integrate',
          scope: goalId,
          head: input.deliveryCommit,
          verified: state.verifiedCommit,
          targetParent: phase === 'post-merge' ? baseCommit : undefined,
          knownDiffs,
          executionIdentity: riskExecutionIdentity(state.proposal ?? { id: 'unknown', version: 0 }),
        })
      : undefined;
    const checks: CheckResult[] = requiredChecks(state.spec).map(check => {
      if (check.kind === 'manual')
        return evaluateManualCheck(check, input.deliveryCommit, state.manualConfirmations ?? []);
      const base =
        check.expect === 'no-new-failures' ? this.commands.runMany(check, repoPath, baseCommit, 'base', artifacts) : [];
      return this.commands.evaluate(check, repoPath, input.deliveryCommit, base, artifacts);
    });
    const guard =
      phase === 'delivery'
        ? protectedCheck(
            goalId,
            untrustedProtectedFiles(this.store, goalId, repoPath, input.deliveryCommit, changedFiles),
          )
        : undefined;
    if (guard) checks.push(guard);
    if (phase === 'post-merge' && state.setupVersion !== undefined && (!this.assurance || !state.verifiedCommit))
      throw new UserError('Pinned setup assurance and verified commit are required for the post-merge gate');
    const layered =
      !risk?.problem && (phase === 'post-merge' || (phase === 'delivery' && state.proposal?.mode === 'multi-wp'))
        ? this.assurance?.layerChecks(state, {
            stage: phase === 'post-merge' ? 'close' : 'integrate',
            ...(phase === 'post-merge' && state.verifiedCommit ? { postMergeVerified: state.verifiedCommit } : {}),
            scope: goalId,
            head: input.deliveryCommit,
            base: state.testLock?.commit ?? (phase === 'post-merge' ? (planBase ?? baseCommit) : baseCommit),
            changed: layerChanged,
            riskTools: risk?.prepared?.assessment.tools,
          })
        : undefined;
    if (phase === 'post-merge' && state.setupVersion !== undefined && !layered?.layers && !state.risk)
      throw new UserError('Pinned setup layers are unavailable for the post-merge gate');
    checks.push(...(layered?.checks ?? []));
    const finished = risk?.prepared && layered?.layers ? finishRiskRuntime(risk.prepared, layered.layers) : undefined;
    if (state.risk && !risk) checks.push(riskProblem('risk assessment machinery unavailable'));
    if (risk?.problem) checks.push(risk.problem);
    if (risk?.prepared && !finished) checks.push(riskProblem('risk layer plan unavailable'));
    checks.push(...(finished?.checks ?? []));
    const report: GateReport = {
      gateId,
      goalId,
      goalVersion: state.spec.version,
      sourceSha256: state.spec.source.sha256,
      baseCommit,
      deliveryCommit: input.deliveryCommit,
      attemptKey: attempt,
      ...(state.setupVersion === undefined ? {} : { setupVersion: state.setupVersion }),
      phase,
      ...(layered?.layers ? { layers: layered.layers } : {}),
      ...(finished ? { riskAssessment: finished.evidence } : {}),
      changedFiles,
      warnings:
        phase === 'delivery'
          ? gateWarnings({
              spec: state.spec,
              proposal: state.proposal,
              changedFiles,
              testLocked: Boolean(state.testLock),
            })
          : [],
      environment: { platform: process.platform, shell: this.executor.shell, node: process.version },
      checks,
      result: summarizeGate(checks),
      at: this.now(),
    };
    writeFileSync(join(artifacts, 'report.json'), JSON.stringify(report, null, 2));
    this.store.append(
      newEvent(
        goalId,
        'gate-recorded',
        state.risk
          ? { ...report, expectedGoalEventsDigest: sourceDigest(JSON.stringify(events.map(event => event.id))) }
          : report,
        this.now(),
      ),
    );
    return report;
  }
  /** The close-stage layers on the verified commit, recorded as their own gate (see `recordCloseGate`). */
  runClose(goalId: string, repoPath: string, expectedGoalEventsDigest?: string): GateReport | undefined {
    return recordCloseGate(this.store, goalId, repoPath, {
      assurance: this.assurance,
      expectedGoalEventsDigest,
      inspector: this.inspector,
      shell: this.executor.shell,
      artifactRoot: this.artifactRoot,
      now: this.now,
    });
  }
  confirmManual(
    goalId: string,
    input: { checkId: string; deliveryCommit: string; by: string; note: string; confirmation?: unknown },
  ): void {
    const state = this.store.getGoal(goalId);
    const submitters = Object.values(state?.packages ?? {}).map(item => item.submission?.by.trim().toLowerCase());
    if (submitters.includes(input.by.trim().toLowerCase()))
      throw new UserError('A manual check must be confirmed by someone other than whoever submitted the work');
    this.store.append(newEvent(goalId, 'check-confirmed', input, this.now()));
  }
}
