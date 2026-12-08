import {
  closeLockTools,
  closeLockOwnershipChecks,
  recordLockOwners,
  closeLockAmbiguity,
  closeLockApplies,
} from './close-lock-evidence.js';
import { loadFailure } from '../domain/results/load-errors.js';
import { MUTATION_FLAG } from '../domain/goal-flags.js';
import { floorReductions } from '../domain/exceptions.js';
import type { CheckResult, LayerPlanRecord } from '../domain/gate.js';
import {
  baseDisagreement,
  lostTests,
  judgeFindings,
  judgeMetric,
  judgeTests,
  type Verdict,
} from '../domain/layer-verdict.js';
import { planLayers, skippedLayers, type LayerRun, type PlanInput, type Stage } from '../domain/layer-plan.js';
import { proofDemands, stricter, type FailOn, type ProofDemand } from '../domain/proof-tools.js';
import type { LayerSpec, ProjectSetup } from '../domain/project-setup.js';
import type { Threshold } from '../domain/threshold.js';
import type { TestOutcome } from '../domain/results/index.js';
import { goalFlagsOf } from '../domain/goal-flags.js';
import type { GoalState } from '../domain/transitions.js';
import { sourceFilesOf } from './source-files.js';
import { notRunnable, reportExitProblem, type ToolRunner } from './layer-runner.js';
import { maintenanceScan, sameProject } from './maintenance-gate.js';
import { scanTools, securityCheck } from '../domain/maintenance.js';
export type LayerGateDeps = {
  runner: ToolRunner;
  /** The repo, for a maintenance Goal to tell whether its recorded base scan still stands for the plan's base. */
  repo?: string;
  /** The setup the Goal is pinned to, or undefined when it has none (then no layer runs). */
  loadSetup: (state: GoalState) => ProjectSetup | undefined;
};
export type LayerGateInput = {
  stage: Stage;
  /** The verified delivery being merged; present only for the post-merge close policy. */
  postMergeVerified?: string;
  /** A package id at `submit`; the Goal id at `integrate` and `close`. Picks the exceptions that reduce the floor. */
  scope: string;
  head: string;
  /** The commit the tests were locked on (or the plan's base): what "new failure" is measured against. */
  base: string | undefined;
  changed: string[];
  riskTools?: string[];
};
const DEFAULT_MIN_MUTATION_SCORE = 70;
const MAX_MUTATION_SPREAD = 1;
const result = (checkId: string, verdict: Verdict, extra: Partial<CheckResult> = {}): CheckResult => ({
  checkId,
  status: verdict.status,
  reason: verdict.reason,
  base: [],
  delivery: [],
  newFailures: [],
  ...extra,
});
const unverifiable = (checkId: string, reason: string): CheckResult =>
  result(checkId, { status: 'unverifiable', reason });

/**
 * Runs the layers a stage plans, each in a clean worktree, and reads each result by its tool's format: `junit` and
 * `apos-json` for no new failure against the base (and every locked test passing), `exit` for the exit code, `sarif`
 * for findings from the blocking level up, `metric` against thresholds. A layer in which no test ran is
 * `unverifiable`, never green.
 */
export class LayerGate {
  constructor(private readonly deps: LayerGateDeps) {}
  /** The layers the Lead added, for one package, or for all of them at the stages that look at the Goal as a whole. */
  private packageLayers(state: GoalState, stage: Stage, scope: string): PlanInput['packageLayers'] {
    const packages = state.packages ?? {};
    const mine = packages[scope];
    if (mine) return mine.spec.layers;
    const merged = [...new Set(Object.values(packages).flatMap(item => item.spec.layers?.[stage] ?? []))];
    return merged.length ? { [stage]: merged } : undefined;
  }
  run(state: GoalState, input: LayerGateInput): { checks: CheckResult[]; layers?: LayerPlanRecord } {
    const setup = this.deps.loadSetup(state);
    if (!setup) return { checks: (input.riskTools ?? []).map(key => unverifiable(key, 'risk setup unavailable')) };
    if (setup.schemaVersion === 3 && !state.risk)
      return { checks: [unverifiable('APOS-RISK', 'v3 setup requires an approved risk proposal')] };
    const demands = new Map(proofDemands(state.spec).map(item => [item.tool, item]));
    const lockEntries = input.stage === 'close' ? (state.testLock?.map ?? []) : [];
    const owners = new Map<string, Set<string>>();
    const lockTools = closeLockTools(setup, lockEntries);
    const plan: PlanInput = {
      setup,
      stage: input.stage,
      kind: state.spec.kind,
      changed: input.changed,
      packageLayers: this.packageLayers(state, input.stage, input.scope),
      goalFlags: goalFlagsOf(state),
      reductions: floorReductions(state, input.scope, input.stage),
      riskTools: input.riskTools,
      // A security Goal is proved by the scan whatever the floor of a stage says: the close stage runs it too.
      requiredTools: [
        ...demands.keys(),
        ...lockTools,
        ...(state.spec.kind === 'maintenance' && state.spec.security?.length
          ? scanTools(setup, state.spec.part).map(item => item.key)
          : []),
      ],
    };
    const runs = planLayers(plan);
    const skipped: string[] = [];
    const checks = runs
      .filter(run => !run.reduced)
      .flatMap(run => {
        const key = `${run.part}.${run.layer}.${run.tool.id}`;
        const demand = demands.get(key);
        const root = run.part === 'system' ? '.' : (setup.parts[run.part]?.root ?? '.');
        if (
          run.why !== 'risk' &&
          run.tool.format === 'metric' &&
          run.tool.when === `flag:${MUTATION_FLAG}` &&
          !demand?.metrics.length &&
          run.tool.command.includes('{changed}') &&
          !sourceFilesOf(setup, run.part, root, input.changed).length
        ) {
          skipped.push(`${key}: skipped; no eligible source files changed, mutation was not measured`);
          return [];
        }
        return this.evaluate(state, setup, run, input, demand, owners);
      });
    const planned = new Set(runs.map(run => `${run.part}.${run.layer}.${run.tool.id}`));
    for (const key of new Set(input.riskTools ?? []))
      if (!planned.has(key)) checks.push(unverifiable(key, `required risk tool ${key} is unavailable`));
    checks.push(...closeLockOwnershipChecks(lockEntries, owners));
    // A security Goal names findings: the delivery must be shown to have lost them, by the scans just judged.
    if (state.spec.kind === 'maintenance' && state.spec.security?.length)
      checks.push(securityCheck(state.spec.security, checks));
    return {
      checks,
      layers: {
        stage: input.stage,
        runs: runs.map(run => ({
          part: run.part,
          layer: run.layer,
          tool: run.tool.id,
          format: run.tool.format,
          why: run.why,
          ...(run.reduced ? { reduced: true } : {}),
        })),
        skipped: [...skippedLayers(plan, runs), ...skipped],
      },
    };
  }
  private evaluate(
    state: GoalState,
    setup: ProjectSetup,
    run: LayerRun,
    input: LayerGateInput,
    demand: ProofDemand | undefined,
    owners: Map<string, Set<string>>,
  ): CheckResult[] {
    const { tool } = run;
    const checkId = `${run.part}.${run.layer}.${tool.id}`;
    const root = run.part === 'system' ? '.' : (setup.parts[run.part]?.root ?? '.');
    const label = `${run.part}.${run.layer} ${tool.id}`;
    switch (tool.format) {
      case 'exit':
        return [this.exit(checkId, label, tool, root, input.head)];
      case 'sarif':
        return [this.sarif(state, checkId, label, tool, root, input, demand, run.why)];
      case 'metric':
        return this.metric(checkId, label, tool, root, input, demand, setup, run.part);
      default:
        return [this.tests(state, setup, run, checkId, label, root, input, owners)];
    }
  }
  private exit(checkId: string, label: string, tool: LayerSpec, root: string, head: string): CheckResult {
    const { exec } = this.deps.runner.run(head, tool, tool.command, root);
    const problem = notRunnable(exec);
    if (problem) return unverifiable(checkId, `${label}: ${problem}: ${tool.command}`);
    return exec.exitCode === 0
      ? result(checkId, { status: 'pass', reason: `${label}: exit 0` })
      : result(checkId, { status: 'fail', reason: `${label}: exit ${exec.exitCode}` });
  }
  private sarif(
    state: GoalState,
    checkId: string,
    label: string,
    tool: LayerSpec,
    root: string,
    input: LayerGateInput,
    demand: ProofDemand | undefined,
    runWhy: LayerRun['why'],
  ): CheckResult {
    const head = input.head;
    // A maintenance Goal answers for what it adds: the findings the base already had are not its.
    if (state.spec.kind === 'maintenance' && input.base && runWhy !== 'risk') {
      let failOn: FailOn = tool.failOn ?? 'error';
      if (demand?.failOn) failOn = stricter(failOn, demand.failOn);
      return maintenanceScan({
        runner: this.deps.runner,
        goal: state.spec,
        checkId,
        label,
        tool,
        root,
        head,
        base: input.base,
        failOn,
        recordedIsBase:
          state.spec.baseline !== undefined &&
          this.deps.repo !== undefined &&
          sameProject(this.deps.repo, state.spec.baseline.commit, input.base),
      });
    }
    const { exec, report } = this.deps.runner.run(head, tool, tool.command, root);
    const problem = notRunnable(exec);
    if (problem) return unverifiable(checkId, `${label}: ${problem}: ${tool.command}`);
    const exitProblem = reportExitProblem(exec.exitCode, tool.reportExitCodes);
    if (exitProblem) return result(checkId, { status: 'fail', reason: `${label}: ${exitProblem}` });
    if (report?.kind !== 'findings')
      return unverifiable(
        checkId,
        `${label}: report unreadable: ${report?.kind === 'unreadable' ? report.reason : 'no findings report'}`,
      );
    let failOn: FailOn = tool.failOn ?? 'error';
    if (demand?.failOn) failOn = stricter(failOn, demand.failOn);
    const verdict = judgeFindings(report.findings, failOn);
    return result(checkId, { ...verdict, reason: `${label}: ${verdict.reason}` }, { findings: verdict.findings });
  }
  private metric(
    checkId: string,
    label: string,
    tool: LayerSpec,
    root: string,
    input: LayerGateInput,
    demand: ProofDemand | undefined,
    setup: ProjectSetup,
    part: string,
  ): CheckResult[] {
    const head = input.head;
    // Mutation is the tool a Goal switches on with its flag: its floor is the setup's `mutation.minScore` (70 when the
    // setup says nothing), a Goal criterion can only raise it, and two runs that differ by more than a point prove nothing.
    const mutation = tool.when === `flag:${MUTATION_FLAG}`;
    const needsChanged = tool.command.includes('{changed}');
    const changed = needsChanged ? sourceFilesOf(setup, part, root, input.changed) : [];
    // The setup's threshold belongs to the metric the tool is configured with: the Goal's numbers for that same metric
    // come on top of it (every one must hold), and a criterion on another metric is judged by its own numbers only.
    const own: Threshold[] = [
      ...(mutation ? [{ op: '>=' as const, value: setup.mutation?.minScore ?? DEFAULT_MIN_MUTATION_SCORE }] : []),
      ...(tool.threshold ? [tool.threshold] : []),
    ];
    const asked: { name: string; thresholds: Threshold[] }[] = (demand?.metrics ?? []).map(item => ({
      name: item.name,
      thresholds: item.thresholds,
    }));
    if (!asked.length || (own.length && tool.metric && !asked.some(item => item.name === tool.metric)))
      asked.unshift({ name: tool.metric ?? '', thresholds: [] });
    return asked.map((wanted, index) => {
      const id = index === 0 ? checkId : `${checkId}:${wanted.name}`;
      // `value` is the display name for a scalar report, not an object path to look up.
      const metricPath = wanted.name && (tool.metric || wanted.name !== 'value') ? { metric: wanted.name } : {};
      const measured = { ...tool, ...metricPath };
      if (needsChanged && !changed.length)
        return unverifiable(
          id,
          `${label}: no eligible source files changed, so ${wanted.name || 'the metric'} was not measured`,
        );
      const values: number[] = [];
      for (let n = 0; n < (tool.runs ?? (mutation ? 2 : 3)); n++) {
        const { exec, report } = this.deps.runner.run(head, measured, tool.command, root, { changed });
        const problem = notRunnable(exec);
        if (problem) return unverifiable(id, `${label}: ${problem}: ${tool.command}`);
        const exitProblem = reportExitProblem(exec.exitCode, tool.reportExitCodes);
        if (exitProblem) return result(id, { status: 'fail', reason: `${label}: ${exitProblem}` });
        if (report?.kind !== 'metric')
          return unverifiable(
            id,
            `${label}: report unreadable: ${report?.kind === 'unreadable' ? report.reason : 'no metric report'}`,
          );
        values.push(report.value);
      }
      if (mutation && Math.max(...values) - Math.min(...values) > MAX_MUTATION_SPREAD)
        return unverifiable(
          id,
          `${label}: ${wanted.name || tool.metric} differs by more than ${MAX_MUTATION_SPREAD} point between two runs (${values.join(', ')}): nothing is proved`,
        );
      const verdict = judgeMetric({
        name: wanted.name || tool.metric || 'value',
        values,
        thresholds: [...(!tool.metric || wanted.name === tool.metric ? own : []), ...wanted.thresholds],
      });
      return result(
        id,
        { ...verdict, reason: `${label}: ${verdict.reason}` },
        verdict.metric ? { metric: verdict.metric } : {},
      );
    });
  }
  private tests(
    state: GoalState,
    setup: ProjectSetup,
    run: LayerRun,
    checkId: string,
    label: string,
    root: string,
    input: LayerGateInput,
    owners: Map<string, Set<string>>,
  ): CheckResult {
    const { runner } = this.deps;
    const { tool } = run;
    const head: TestOutcome[][] = [];
    // A maintenance Goal compares two worlds, so a layer is run at least twice on each: a result that differs is not a result.
    const maintenance = state.spec.kind === 'maintenance';
    for (let n = 0; n < Math.max(tool.runs ?? 1, maintenance ? 2 : 1); n++) {
      const got = runner.layerTests(input.head, run.part, root, run.layer, [tool]);
      if (got.problems.length) return unverifiable(checkId, `the layer did not run: ${got.problems.join('; ')}`);
      if (got.processFailures.length)
        return result(checkId, { status: 'fail', reason: got.processFailures.join('; ') });
      const ambiguous = closeLockAmbiguity(state, input, run, got.tests);
      if (ambiguous) return unverifiable(checkId, ambiguous);
      head.push(got.tests);
    }
    const atBase = input.base ? runner.layerTests(input.base, run.part, root, run.layer, [tool]) : undefined;
    if (!maintenance && atBase?.processFailures.length)
      return unverifiable(checkId, `${label}: base process failed: ${atBase.processFailures.join('; ')}`);
    if (atBase?.problems.length && closeLockApplies(state, input, run))
      return unverifiable(checkId, `${label}: lock-commit report unreadable: ${atBase.problems.join('; ')}`);
    const ambiguousBase = atBase && closeLockAmbiguity(state, input, run, atBase.tests);
    if (ambiguousBase) return unverifiable(checkId, ambiguousBase);
    if (atBase && !atBase.problems.length && !atBase.processFailures.length) {
      recordLockOwners(owners, run.part, run.layer, atBase.tests);
    }
    // The base is the yardstick: a base run that did not give a readable result leaves nothing to measure against, and the
    // delivery's failures would all look new.
    if (maintenance && atBase && (atBase.problems.length || atBase.processFailures.length))
      return unverifiable(
        checkId,
        `${label}: the base did not give a readable result, so there is nothing to compare with: ${[...atBase.problems, ...atBase.processFailures].join('; ')}`,
      );
    if (maintenance && atBase) {
      const again = runner.layerTests(input.base!, run.part, root, run.layer, [tool]);
      // A base whose tests never loaded (a collection or import error) is no yardstick either, however readable its report.
      const patterns = setup.parts[run.part]?.tests?.loadErrorPatterns;
      const notLoaded = [atBase.tests, again.tests].map(tests => loadFailure(tests, patterns)).find(Boolean);
      if (notLoaded)
        return unverifiable(
          checkId,
          `${label}: the base did not load its tests (${notLoaded}), so there is nothing to compare with`,
        );
      const unreadable = [...again.problems, ...again.processFailures];
      const split = unreadable.length ? [] : baseDisagreement(atBase.tests, again.tests);
      if (unreadable.length || split.length)
        return unverifiable(
          checkId,
          `${label}: two runs on the base disagree${split.length ? ` (${split.slice(0, 5).join(', ')})` : ` (${unreadable.join('; ')})`}, so nothing is proved`,
        );
    }
    // With two tools in one layer a locked test belongs to the tool that reported it when the tests were locked (the base),
    // not to whichever report it shows up in now: a locked test that vanishes from its own tool's report is red.
    const shared = (setup.parts[run.part]?.layers[run.layer]?.length ?? 0) > 1;
    const owned = atBase && !atBase.problems.length ? new Set(atBase.tests.map(test => test.id)) : undefined;
    // A package answers for the locked tests of its own criteria; at the later stages the Goal answers for all of them.
    const mine = state.packages?.[input.scope];
    const answersFor = (acceptanceId: string) =>
      !mine || mine.spec.acceptance.some(criterion => criterion.goalAcceptanceId === acceptanceId);
    const locked = (state.testLock?.map ?? [])
      .filter(entry => entry.part === run.part && entry.layer === run.layer && answersFor(entry.acceptanceId))
      .flatMap(entry => entry.testIds)
      .filter(id => !shared || !owned || owned.has(id));
    const verdict = judgeTests({
      label,
      head,
      base: run.why !== 'risk' && atBase && !atBase.problems.length ? atBase.tests : undefined,
      locked,
      loadErrorPatterns: setup.parts[run.part]?.tests?.loadErrorPatterns,
    });
    if (run.why === 'risk' && verdict.status === 'pass' && head.some(run => run.some(test => test.status === 'skip')))
      return unverifiable(checkId, `${label}: risk-required tests include skipped cases`);
    const baseFailing =
      maintenance && atBase && !atBase.problems.length
        ? atBase.tests.filter(test => test.status === 'fail' || test.status === 'error').length
        : undefined;
    // A maintenance Goal answers for the tests it had: one the delivery no longer runs (gone, or skipped) is lost coverage.
    // Judged after the runs were found to agree and to have loaded, so an inconclusive delivery stays `unverifiable`.
    const lost =
      maintenance && atBase && verdict.status !== 'unverifiable' && head[0] ? lostTests(atBase.tests, head[0]) : [];
    const lostNote = `${lost.length} test(s) of the base are not run any more: ${lost.slice(0, 5).join(', ')}${lost.length > 5 ? ', ...' : ''}`;
    return result(
      checkId,
      lost.length
        ? {
            status: 'fail',
            reason: verdict.status === 'fail' ? `${verdict.reason}; ${lostNote}` : `${label}: ${lostNote}`,
          }
        : verdict,
      {
        newFailures: verdict.newFailures,
        ...(baseFailing === undefined ? {} : { baseFailing }),
      },
    );
  }
}
