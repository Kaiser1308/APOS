import { loadPinnedSetup } from './pinned-setup.js';
import { yamlCodec } from '../domain/setup-codec.js';
import type { SetupHistory } from '../domain/setup-history.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { DependencyPreparation } from '../domain/project-setup.js';
import type { CommandCheck } from '../domain/contracts.js';
import { evaluateCommandCheck, extractFailures, type CheckResult, type CheckRun } from '../domain/gate.js';
import { reportFailures } from '../domain/results/failures.js';
import { readToolReport } from './report-files.js';
import type { CommandExecutor } from './shell-executor.js';
import type { WorkspaceFactory } from './gate-workspace.js';

/** Executes checks in fresh workspaces and preserves reports/logs, including regression rechecks. */
export class GateCommandRunner {
  constructor(
    private readonly executor: CommandExecutor,
    private readonly workspaces: WorkspaceFactory,
    private readonly preparation?: DependencyPreparation,
    private readonly failureLogRoot?: string,
  ) {}

  /** A new failure must reproduce on a fresh rerun; disagreement leaves the result unverifiable. */
  evaluate(check: CommandCheck, repoPath: string, commit: string, base: CheckRun[], artifacts: string): CheckResult {
    const first = evaluateCommandCheck(check, base, this.runMany(check, repoPath, commit, 'delivery', artifacts));
    if (first.status !== 'fail' || check.expect !== 'no-new-failures' || !first.newFailures.length) return first;
    const [again] = this.runMany({ ...check, runs: 1 }, repoPath, commit, 'recheck', artifacts);
    if (again?.reportProblem)
      return {
        ...first,
        delivery: [...first.delivery, again],
        status: 'unverifiable',
        reason: `the recheck of the new failure(s) has an unusable report: ${again.reportProblem}`,
      };
    const recheck = evaluateCommandCheck(check, base, again ? [again] : []);
    const unexpected = (again?.failures ?? []).filter(item => !first.delivery[0].failures.includes(item));
    const contradictory = again?.exitCode === 0 && again.failures.length > 0;
    if (
      recheck.status === 'unverifiable' ||
      (recheck.status === 'fail' && !recheck.newFailures.length) ||
      unexpected.length ||
      contradictory
    )
      return {
        ...first,
        delivery: again ? [...first.delivery, again] : first.delivery,
        status: 'unverifiable',
        reason: `recheck inconclusive: ${unexpected.length ? `different failure(s): ${unexpected.join(', ')}` : contradictory ? 'exit 0 with failures' : recheck.reason}`,
      };
    const seen = new Set(again?.failures ?? []);
    const delivery = again ? [...first.delivery, again] : first.delivery;
    const missing = first.newFailures.filter(item => !seen.has(item));
    if (missing.length)
      return {
        ...first,
        delivery,
        status: 'unverifiable',
        reason: `flaky: new failure(s) did not reproduce on recheck: ${missing.join(', ')}`,
      };
    return { ...first, delivery, reason: `${first.newFailures.length} new failure(s) vs base, reproduced on recheck` };
  }

  runMany(
    check: CommandCheck,
    repoPath: string,
    commit: string,
    role: 'base' | 'delivery' | 'recheck',
    artifacts: string,
  ): CheckRun[] {
    const runs: CheckRun[] = [];
    for (let n = 1; n <= check.runs; n++) {
      const workspace = this.workspaces.checkout(repoPath, commit, this.preparation);
      try {
        const tempReport = join(artifacts, `${check.id}-${role}-${n}.report`).replaceAll('\\', '/');
        const command = check.command.replaceAll('{report}', tempReport);
        const started = performance.now();
        const result =
          workspace.preparationFailure ?? this.executor.run(command, workspace.path, check.env, check.timeoutMs);
        const durationMs = Math.round(performance.now() - started);
        const log = `$ ${command}\n# commit ${commit} (${role} run ${n}), shell ${this.executor.shell}\n${workspace.preparation ? `${workspace.preparation}\n` : ''}${result.output}\n# exit ${result.exitCode}${result.timedOut ? ` (timed out: timeoutMs ${check.timeoutMs}, ran ${durationMs}ms)` : ''}\n`;
        const logDir =
          workspace.preparationFailure && this.failureLogRoot ? join(this.failureLogRoot, randomUUID()) : artifacts;
        mkdirSync(logDir, { recursive: true });
        const logRef = join(logDir, `${check.id}-${role}-${n}.log`);
        writeFileSync(logRef, log);
        runs.push({
          commit,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          ...(result.timedOut ? { durationMs } : {}),
          logRef,
          logSha256: createHash('sha256').update(log).digest('hex'),
          ...this.failuresOf(check, result.output, workspace.path, tempReport),
          ...(workspace.preparationFailure ? { reportProblem: workspace.preparationFailure.output } : {}),
        });
      } finally {
        workspace.dispose();
      }
    }
    return runs;
  }

  /** Failures from the standard report when the check has a `format`, else from the output by `failurePattern`. */
  private failuresOf(
    check: CommandCheck,
    output: string,
    workspace: string,
    tempReport: string,
  ): Pick<CheckRun, 'failures' | 'reportProblem' | 'reportKind'> {
    if (!check.format) return { failures: extractFailures(output, check.failurePattern) };
    const report = readToolReport({
      format: check.format,
      command: check.command,
      report: check.report,
      cwd: workspace,
      tempReport,
    });
    const outcome = reportFailures(report);
    return 'problem' in outcome
      ? { failures: [], reportProblem: outcome.problem }
      : {
          failures: outcome.failures,
          ...(report.kind === 'tests' || report.kind === 'findings' ? { reportKind: report.kind } : {}),
        };
  }
}

/** Resolve the Goal's immutable setup before creating command workspaces. */
export function gateCommandRunner(
  store: GoalRepository,
  repo: string,
  version: number | undefined,
  goalId: string,
  executor: CommandExecutor,
  workspaces: WorkspaceFactory,
): GateCommandRunner {
  const journal = store as GoalRepository & { setupHistory?: () => SetupHistory };
  const preparation = journal.setupHistory
    ? loadPinnedSetup(repo, journal.setupHistory(), version, yamlCodec)?.dependencyPreparation
    : undefined;
  const root = store.artifactRoot?.();
  return new GateCommandRunner(executor, workspaces, preparation, root ? join(root, goalId) : undefined);
}
