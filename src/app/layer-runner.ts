import { fixedCheckoutInputs, fixedCommandInputs } from './gate-command-inputs.js';
import type { ExecutionSource } from '../domain/gate.js';
import type { SampleRequest } from './gate-samples.js';
import { duplicateLockedTestId } from './close-lock-evidence.js';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { DependencyPreparation, LayerSpec } from '../domain/project-setup.js';
import type { ParsedReport, TestOutcome } from '../domain/results/index.js';
import { GitWorktreeFactory, type Workspace, type WorkspaceFactory } from './gate-workspace.js';
import { readToolReport } from './report-files.js';
import { ShellExecutor, spawnAttested, type CommandExecutor, type ExecResult } from './shell-executor.js';

export type RunnerDeps = {
  /** Reports and logs go here, outside the repo. */
  artifactRoot: string;
  workspaces?: WorkspaceFactory;
  executor?: CommandExecutor;
  timeoutMs?: number;
  dependencyPreparation?: DependencyPreparation;
};

const NOT_FOUND = /command not found|is not recognized as an internal or external command|: not found$/im;
const EXECUTABLE_NOT_FOUND = /executable file not found in (?:\$PATH|%PATH%)/im;
/** Shell quoting before an offset, for substitutions inside a quoted argument or script. */
function quoteAt(command: string, end: number): 'single' | 'double' | undefined {
  let quote: 'single' | 'double' | undefined;
  for (let index = 0; index < end; index++) {
    const char = command[index];
    if (char === '\\' && quote !== 'single') {
      index++;
      continue;
    }
    if (char === "'" && quote !== 'double') quote = quote === 'single' ? undefined : 'single';
    if (char === '"' && quote !== 'single') quote = quote === 'double' ? undefined : 'double';
  }
  return quote;
}
/** Why a command did not run at all (timed out, never exited, not installed), or undefined when it ran. */
export const notRunnable = (result: ExecResult): string | undefined => {
  if (result.output.startsWith('[apos] dependency preparation failed:')) return result.output;
  if (result.output.startsWith('[apos] unsafe template:')) return result.output;
  if (result.timedOut) return 'timed out';
  if (result.exitCode === null) return 'did not exit';
  if (
    result.exitCode === 127 ||
    NOT_FOUND.test(result.output) ||
    (result.exitCode !== 0 && EXECUTABLE_NOT_FOUND.test(result.output))
  )
    return 'command not found';
  return undefined;
};

/** Why a tool's exit code is not one its report may come with (`reportExitCodes`, default 0), or undefined when it is. */
export function reportExitProblem(exitCode: number | null, accepted: number[] | undefined): string | undefined {
  const allowed = accepted ?? [0];
  if (exitCode !== null && allowed.includes(exitCode)) return undefined;
  return `command exited ${exitCode ?? 'without an exit code'}; accepted report exit codes: ${allowed.join(', ')}`;
}

/** Runs tool commands in a clean worktree of a commit. */
export type LayerTestsResult = {
  tests: TestOutcome[];
  problems: string[];
  processFailures: string[];
  executions?: ExecutionSource[];
};
export type LayerTestsObservation = {
  commit: string;
  part: string;
  layer: string;
  tools: LayerSpec[];
  result: LayerTestsResult;
};

export class ToolRunner {
  private observer?: (observation: LayerTestsObservation) => void;

  /** Observe only this synchronous pass; results are never shared between gate invocations. */
  observeLayerTests<T>(observer: (observation: LayerTestsObservation) => void, action: () => T): T {
    const previous = this.observer;
    this.observer = observer;
    try {
      return action();
    } finally {
      this.observer = previous;
    }
  }

  private readonly defaultWorkspaces: boolean;
  private readonly executor: CommandExecutor;
  private readonly workspaces: WorkspaceFactory;
  private readonly timeoutMs: number;
  private readonly artifactRoot: string;
  private readonly dependencyPreparation?: DependencyPreparation;

  constructor(
    private readonly repo: string,
    deps: RunnerDeps,
  ) {
    this.defaultWorkspaces = deps.workspaces === undefined;
    this.executor = deps.executor ?? new ShellExecutor();
    this.workspaces = deps.workspaces ?? new GitWorktreeFactory({ executor: this.executor });
    this.timeoutMs = deps.timeoutMs ?? 600_000;
    this.artifactRoot = deps.artifactRoot;
    this.dependencyPreparation = deps.dependencyPreparation;
  }

  /** One command of `tool` (its own, or a filled-in `runOne`) at `commit`, in the part's `root`. */
  run(
    commit: string,
    tool: LayerSpec,
    command: string,
    root: string,
    vars: { changed?: string[]; context?: string; dependencies?: string } = {},
    /** A checkout the caller already prepared, owned and disposed by the caller. */
    prepared?: Workspace,
  ): { exec: ExecResult; report?: ParsedReport; reusable?: boolean; runId?: string } {
    const runId = randomUUID();
    // cmd.exe does not treat apostrophes as argument quotes. A single-quoted placeholder outside a
    // double-quoted script would reach the tool with literal apostrophes or split on spaces.
    if (
      process.platform === 'win32' &&
      [...command.matchAll(/\{(?:changed|report|apos)\}/g)].some(match => quoteAt(command, match.index) === 'single')
    )
      return {
        runId,
        exec: { exitCode: null, timedOut: false, output: '[apos] unsafe template: single quotes on Windows' },
      };
    // The legacy template contract is a comma-delimited shell string, not an argv or manifest.
    // Reject characters that either the shell or that format cannot represent unambiguously.
    if (command.includes('{changed}') && (vars.changed ?? []).some(file => !/^[\p{L}\p{N}._/ -]+$/u.test(file)))
      return {
        runId,
        exec: { exitCode: null, timedOut: false, output: '[apos] unsafe template: unsupported changed filename' },
      };
    if (
      [...command.matchAll(/\{changed\}/g)].some(match => {
        const index = match.index;
        const quote = command[index - 1];
        return (quote !== '"' && quote !== "'") || command[index + match[0].length] !== quote;
      })
    )
      return { runId, exec: { exitCode: null, timedOut: false, output: '[apos] unsafe template: quote {changed}' } };
    const workspace = prepared ?? this.workspaces.checkout(this.repo, commit, this.dependencyPreparation);
    try {
      if (workspace.preparationFailure) return { runId, exec: workspace.preparationFailure };
      const dir = join(this.artifactRoot, 'runs', runId);
      mkdirSync(dir, { recursive: true });
      const tempReport = join(dir, 'report').replaceAll('\\', '/');
      const apos = fileURLToPath(new URL('../../', import.meta.url)).replaceAll('\\', '/');
      const safePath = /^[\p{L}\p{N}._/: $`{}~\-]+$/u;
      if (
        (command.includes('{report}') && !safePath.test(tempReport)) ||
        (command.includes('{apos}') && !safePath.test(apos))
      )
        return {
          runId,
          exec: { exitCode: null, timedOut: false, output: '[apos] unsafe template: unsupported substitution path' },
        };
      const shellValue = (value: string) =>
        process.platform === 'win32' ? value.replaceAll('"', '\\"') : value.replace(/["\\$`]/g, '\\$&');
      const final = command.replace(
        /"\{report\}"|'\{report\}'|\{report\}|\{changed\}|\{apos\}/g,
        (token, offset: number) => {
          if (token === '"{report}"') return `"${shellValue(tempReport)}"`;
          if (token === "'{report}'")
            return `'${quoteAt(command, offset) === 'double' ? shellValue(tempReport) : tempReport}'`;
          if (token === '{report}') {
            const context = quoteAt(command, offset);
            return context === 'single'
              ? tempReport
              : context === 'double'
                ? shellValue(tempReport)
                : `"${shellValue(tempReport)}"`;
          }
          if (token === '{changed}') return (vars.changed ?? []).join(',');
          const context = quoteAt(command, offset);
          return context === 'single' ? apos : context === 'double' ? shellValue(apos) : `"${shellValue(apos)}"`;
        },
      );
      const cwd = join(workspace.path, root);
      const attestable =
        (!workspace.externalPreparation || (prepared !== undefined && vars.dependencies !== undefined)) &&
        fixedCheckoutInputs(workspace.path);
      const exec = this.executor.run(final, cwd, {}, this.timeoutMs);
      // Declaring a context is not enough: ShellExecutor.run must attest that it spawned exactly this invocation.
      const reusable = vars.context !== undefined && attestable && spawnAttested(exec, final, cwd, vars.context);
      if (!tool.format || tool.format === 'exit' || notRunnable(exec)) return { exec, runId, reusable };
      const report = readToolReport({
        format: tool.format,
        command,
        report: tool.report,
        metric: tool.metric,
        cwd,
        tempReport,
      });
      return { exec, report, runId, reusable };
    } finally {
      if (!prepared) workspace.dispose();
    }
  }

  private sample(commit: string, part: string, layer: string, root: string, tool: LayerSpec, request: SampleRequest) {
    const eligible =
      request.gate &&
      tool.shareInGate &&
      (tool.format === 'junit' || tool.format === 'apos-json') &&
      this.defaultWorkspaces &&
      this.executor.shell &&
      Number.isSafeInteger(this.timeoutMs) &&
      this.timeoutMs > 0 &&
      request.setup &&
      root &&
      part &&
      layer &&
      this.repo &&
      /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit) &&
      fixedCommandInputs(tool.command, root);
    const context = eligible ? this.executor.executionContext?.({}) : undefined;
    // Prepared dependencies are part of what a sample saw, so an eligible read checks out first and identifies the
    // tree it received before any tool runs in it. Unattested preparation means an independent run in this checkout.
    const workspace = context ? this.workspaces.checkout(this.repo, commit, this.dependencyPreparation) : undefined;
    try {
      return this.obtain(commit, part, layer, root, tool, request, context, workspace);
    } finally {
      workspace?.dispose();
    }
  }

  private obtain(
    commit: string,
    part: string,
    layer: string,
    root: string,
    tool: LayerSpec,
    request: SampleRequest,
    eligibleContext: string | undefined,
    workspace: Workspace | undefined,
  ) {
    const dependencies = workspace?.externalPreparation ? workspace.dependencies?.() : undefined;
    const context = workspace?.externalPreparation && dependencies === undefined ? undefined : eligibleContext;
    const key =
      context &&
      JSON.stringify([
        resolve(this.repo),
        this.executor.shell,
        request.setup,
        request.side,
        commit,
        part,
        root,
        layer,
        tool,
        this.timeoutMs,
        context,
        dependencies ?? null,
      ]);
    const execute = () => this.run(commit, tool, tool.command, root, { context, dependencies }, workspace);
    const { sample, shared } = request.gate?.obtain(
      key || undefined,
      request.slot,
      execute,
      sample => sample.reusable === true,
    ) ?? { sample: execute(), shared: false };
    if (sample.runId)
      request.evidence.push({
        runId: sample.runId,
        tool: `${part}.${layer}.${tool.id}`,
        commit,
        side: request.side,
        slot: request.slot,
        reason: shared ? 'same full-layer execution inputs and sample' : 'independent tool attempt',
      });
    return sample;
  }

  /**
   * Every tool of one layer of one part at `commit`, their tests merged. A tool that did not run, or whose report is
   * not a test report, is a problem: a missing run must never look like fewer tests.
   */
  layerTests(
    commit: string,
    part: string,
    root: string,
    layer: string,
    tools: LayerSpec[],
    lockedIds?: ReadonlySet<string>,
    request?: SampleRequest,
  ): LayerTestsResult {
    const tests: TestOutcome[] = [];
    const problems: string[] = [];
    const processFailures: string[] = [];
    const from = request?.evidence.length ?? 0;
    for (const tool of tools) {
      const { exec, report } = request
        ? this.sample(commit, part, layer, root, tool, request)
        : this.run(commit, tool, tool.command, root);
      const label = `${part}.${layer} ${tool.id}`;
      const unrunnable = notRunnable(exec);
      if (unrunnable) problems.push(`${label}: ${unrunnable}: ${tool.command}`);
      else if (!report || report.kind === 'unreadable')
        problems.push(`${label}: report unreadable: ${report?.kind === 'unreadable' ? report.reason : 'no report'}`);
      else if (report.kind !== 'tests') problems.push(`${label}: the tool does not report tests`);
      else {
        const duplicate = lockedIds && duplicateLockedTestId(report.tests, lockedIds);
        if (duplicate) {
          problems.push(`${label}: duplicate locked test ID ${duplicate} in report`);
          continue;
        }
        const reportedFailure = report.tests.some(test => test.status === 'fail' || test.status === 'error');
        if (exec.exitCode !== 0 && !reportedFailure)
          processFailures.push(`${label}: command exited ${exec.exitCode} without test failures in its report`);
        tests.push(...report.tests);
      }
    }
    const result = { tests, problems, processFailures, ...(request && { executions: request.evidence.slice(from) }) };
    this.observer?.({ commit, part, layer, tools, result });
    return result;
  }
}
