import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { runCli } from '../cli.js';
import { newEvent } from './events.js';
import { initProject } from './init-project.js';
import { ToolRunner } from './layer-runner.js';
import { ShellExecutor, type CommandExecutor } from './shell-executor.js';
import { AssuranceService } from './assurance-service.js';
import { GateService } from './gate-service.js';
import { GitCommitInspector, IntegrationService } from './integration.js';
import { PackageService } from './package-service.js';
import { loadPinnedSetup } from './pinned-setup.js';
import { cleanProjects, lockedProject, RUNNER, setupDocument, testingProject } from './test-lock.test-support.js';
import { jsonCodec } from '../domain/setup-codec.js';
import { setupSha256, type ProjectSetup } from '../domain/project-setup.js';
import { approval, proposal, sourceText, spec } from '../domain/fixtures.test-support.js';
import type { CheckResult, GateReport } from '../domain/gate.js';
import type { GoalState } from '../domain/transitions.js';
import { ProjectJournal } from '../store/journal.js';

/**
 * Synthetic projects for gate run sharing (GOAL-PERF-001). Nothing here reads the setup or the journal of the APOS repo.
 *
 * Every tool is the fake runner of the lock fixtures. Its command names no file outside the checkout and is the same in
 * every project. To be counted, each process writes `trace.json` next to its own report, in the `runs/<uuid>` directory
 * the controller made for that execution. The tool only writes that file; it never reads it or any other trace, so the
 * instrumentation is not an input of the command and decides no verdict.
 *
 * What a tool reports follows from the commit and the environment. A delivery commit steers it with a one-line file in
 * the directory it runs in: `drop.txt` = `<tool>` (its report loses every test), `hang.txt` = `<tool>` (it never ends),
 * `noreport.txt` = `<tool>` (it writes no report), `exit.txt` = `<tool>` (its report passes but the process exits 1).
 * These files are inside the paths of every fixture, so APOS-SCOPE stays green. APOS_SHARING_FAIL=<tool>@<commit> fails
 * that tool on that commit. One independent sample that fails is injected by the harness, not by the tool: see `harness`.
 */
const PRELUDE = `
const sharing = (() => {
  const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
  const [report, , tool, mode] = process.argv.slice(2);
  const says = file => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : '');
  const git = arg => execFileSync('git', ['rev-parse', arg], { encoding: 'utf8' }).trim();
  if (mode !== 'untraced') {
    const run = { tool, commit: git('HEAD'), prefix: git('--show-prefix'), id: path.basename(path.dirname(report)) };
    const dependency = process.env.APOS_SHARING_DEPENDENCY;
    fs.writeFileSync(path.join(path.dirname(report), 'trace.json'), JSON.stringify({ ...run, dependency }));
  }
  if (says('hang.txt') === tool) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  return () => {
    let xml = fs.readFileSync(report, 'utf8');
    if (says('drop.txt') === tool) xml = '<testsuite name="s"><testcase classname="other" name="kept"></testcase></testsuite>';
    if (process.env.APOS_SHARING_FAIL && process.env.APOS_SHARING_FAIL === tool + '@' + git('HEAD'))
      xml = xml.replace('"></testcase>', '"><failure message="AssertionError: this sample fails"/></testcase>');
    fs.writeFileSync(report, xml);
    if (says('noreport.txt') === tool) fs.rmSync(report);
    if (says('exit.txt') === tool) process.exitCode = 1;
  };
})();
`;
const TRACED_RUNNER = `${PRELUDE}\n${RUNNER}\nsharing();\n`;

export type Run = { tool: string; commit: string; prefix: string; id: string; dependency?: string };
type ToolOptions = { shareInGate?: boolean; runs?: number; up?: string };
type Layers = Record<string, object[]>;

const dirs: string[] = [];
const closers: (() => void)[] = [];
const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
export function cleanSharing(): void {
  delete process.env.APOS_SHARING_FAIL;
  delete process.env.APOS_SHARING_SECRET;
  delete process.env.APOS_SHARING_DEPENDENCY;
  for (const close of closers.splice(0))
    try {
      close();
    } catch {
      /* already closed */
    }
  cleanProjects();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

const readRun = (dir: string): Run | undefined => {
  const file = join(dir, 'trace.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Run) : undefined;
};

/**
 * The processes of one project, read from outside the tools: what each left in its own run directory. The search is
 * recursive because the CLI keeps the runs of a gate under `<artifacts>/<goal>/<stage>/runs`.
 */
function observer(artifacts: string) {
  const all = (): Run[] =>
    readdirSync(artifacts, { recursive: true, encoding: 'utf8' })
      .filter(file => basename(file) === 'trace.json')
      .flatMap(file => readRun(dirname(join(artifacts, file))) ?? []);
  const mark = () => new Set(all().map(run => run.id));
  return { all, mark, since: (seen: Set<string>) => all().filter(run => !seen.has(run.id)) };
}

/** The tool definitions of a setup. `traced: false` leaves no trace at all, for uninstrumented wall measurements. */
function toolbox(traced = true) {
  const tool = (id: string, tests: string, options: ToolOptions = {}) => {
    const { up = '', ...rest } = options;
    const command = `node ${up}runner.js {report} ${tests} ${id}${traced ? '' : ' untraced'}`;
    return { id, command, format: 'junit', ...rest };
  };
  return { tool };
}
type Toolbox = ReturnType<typeof toolbox>;

/**
 * The test seam for what one execution sees: the `executor` of a ToolRunner. It starts the real subprocess with the real
 * shell, then, from outside the tool, may fail the report of one chosen sample (the n-th process of a tool on a commit,
 * counted in memory here) or change an environment variable that the setup never declared.
 */
function harness() {
  const real = new ShellExecutor();
  let fault: { tool: string; commit: string; nth: number; seen: number } | undefined;
  let changing = 0;
  const injected: string[] = [];
  const executor: CommandExecutor = {
    shell: real.shell,
    run(command, cwd, env, timeoutMs) {
      const result = real.run(command, cwd, env, timeoutMs);
      const report = /"([^"]+\/report)"/.exec(command)?.[1];
      const run = report ? readRun(dirname(report)) : undefined;
      if (report && run && fault && run.tool === fault.tool && run.commit === fault.commit) {
        if (++fault.seen === fault.nth) {
          const xml = readFileSync(report, 'utf8');
          const failed = xml.replace(
            '"></testcase>',
            '"><failure message="AssertionError: this sample fails"/></testcase>',
          );
          if (failed === xml) throw new Error(`no passing test to fail in the report of ${run.tool}`);
          writeFileSync(report, failed);
          injected.push(run.id);
        }
      }
      if (changing) process.env.APOS_SHARING_DEPENDENCY = `revision-${++changing}`;
      return result;
    },
  };
  return {
    executor,
    /** The ids of the executions whose report was failed. */
    injected,
    failSample: (tool: string, commit: string, nth: number) => {
      fault = { tool, commit, nth, seen: 0 };
    },
    changeDependencyAfterEveryRun: () => {
      changing = 1;
      process.env.APOS_SHARING_DEPENDENCY = 'revision-1';
    },
  };
}
type Harness = ReturnType<typeof harness>;

const app = (layers: Layers) => ({ ...setupDocument.parts.app, layers });
const document = (layers: Layers, parts: Record<string, object> = {}) => ({
  ...setupDocument,
  parts: { app: app(layers), ...parts },
});
const STEERING = ['drop.txt', 'hang.txt', 'noreport.txt', 'exit.txt'];
const eligible = (trace: Toolbox, options: ToolOptions = { shareInGate: true }): Layers => ({
  L1: [trace.tool('unit', 'tests/unit', options)],
  L2: [trace.tool('acceptance', 'tests/acceptance', options)],
});

export const implementation = { 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' };

/** How often `tool` ran on `commit` (in the part at `prefix`, the repo root by default). */
export const count = (runs: Run[], tool: string, commit: string, prefix = '') =>
  runs.filter(run => run.tool === tool && run.commit === commit && run.prefix === prefix).length;

/**
 * The evidence entries of one check for one execution: every object nested in the recorded check that has a property
 * whose value is exactly the execution id (the `runs/<uuid>` directory of the tool's report). The prose `reason` of the
 * check itself is not evidence.
 */
export function entriesFor(check: CheckResult | undefined, id: string): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (typeof value === 'object' && value !== null) {
      if (Object.values(value).includes(id)) found.push(value as Record<string, unknown>);
      Object.values(value).forEach(walk);
    }
  };
  Object.values(check ?? {}).forEach(walk);
  return found;
}
export const checkOf = (report: GateReport | undefined, id: string) => report?.checks.find(item => item.checkId === id);
export const statuses = (report: GateReport | undefined) =>
  Object.fromEntries((report?.checks ?? []).map(item => [item.checkId, item.status]));
/** The ids, among `runs`, that the check `checkId` names as its source. */
export const sourcesOf = (report: GateReport | undefined, checkId: string, runs: Run[]) =>
  runs.filter(run => entriesFor(checkOf(report, checkId), run.id).length).map(run => run.id);
export const idsOf = (runs: Run[], tool?: string, commit?: string, prefix = '') =>
  runs
    .filter(
      run => (!tool || run.tool === tool) && (!commit || run.commit === commit) && (!tool || run.prefix === prefix),
    )
    .map(run => run.id);
export const namesTool = (entry: Record<string, unknown>, tool: string) =>
  Object.values(entry).some(value => typeof value === 'string' && value.split('.').at(-1) === tool);
export const hasReason = (entry: Record<string, unknown>) =>
  typeof entry.reason === 'string' && entry.reason.trim().length > 0;

type Services = { timeoutMs?: number; harness?: Harness; loadSetup?: (state: GoalState) => ProjectSetup };
type Base = Awaited<ReturnType<typeof testingProject>>;
function services(p: Pick<Base, 'dir' | 'artifacts' | 'journal' | 'loadSetup'>, options: Services = {}) {
  const runner = new ToolRunner(p.dir, {
    artifactRoot: p.artifacts,
    timeoutMs: options.timeoutMs,
    ...(options.harness ? { executor: options.harness.executor } : {}),
  });
  const assurance = new AssuranceService({
    repo: p.dir,
    runner,
    inspector: new GitCommitInspector(),
    loadSetup: options.loadSetup ?? p.loadSetup,
    goals: () => p.journal.listGoals(),
  });
  const gate = new GateService(p.journal, { artifactRoot: p.artifacts, assurance });
  const packages = new PackageService(p.journal, { gate, repoPath: p.dir });
  return { gate, packages };
}

/** A second writer on the same journal changes the Goal history (and puts the state back). */
function touchJournal(p: Pick<Base, 'dir' | 'home' | 'goalId'>): void {
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    const appetite = other.journal.getGoal(p.goalId)!.appetite!;
    for (const minutes of [appetite.maxWallMinutes + 1, appetite.maxWallMinutes])
      other.journal.append(
        newEvent(p.goalId, 'appetite-set', {
          appetite: { ...appetite, maxWallMinutes: minutes },
          reason: 'fixture',
        }),
      );
  } finally {
    other.close();
  }
}

/** A Solo Goal with locked tests, ready for `package submit` through the real services. */
export async function soloProject(
  options: {
    layers?: (trace: Toolbox) => Layers;
    parts?: (trace: Toolbox) => Record<string, object>;
    files?: Record<string, string>;
    paths?: string[];
    timeoutMs?: number;
    traced?: boolean;
    /** Run the tools through the test seam, to fail one sample or change a dependency. */
    faults?: boolean;
  } = {},
) {
  const trace = toolbox(options.traced);
  const p = await lockedProject({
    setup: document(options.layers?.(trace) ?? eligible(trace), options.parts?.(trace)),
    files: { 'runner.js': TRACED_RUNNER, ...options.files },
    paths: [...(options.paths ?? ['src/**', 'tests/unit/**']), ...STEERING],
  });
  const seam = options.faults ? harness() : undefined;
  const { gate, packages } = services(p, { timeoutMs: options.timeoutMs, harness: seam });
  const observed = observer(p.artifacts);
  const gateOf = () => p.state().packages?.['WP-MAIN']?.gate;
  /** One `package submit`, with the processes it started. */
  const submit = async (head: string) => {
    const mark = observed.mark();
    const outcome = await packages.submit(p.goalId, 'WP-MAIN', head, 'worker');
    return { ...outcome, report: gateOf(), runs: observed.since(mark) };
  };
  /** The same gate without recording it, so one commit can be gated again. */
  const gateOnly = (head: string) => {
    const mark = observed.mark();
    const report = gate.runPackage(p.goalId, 'WP-MAIN', p.dir, head, p.lockCommit);
    return { report, runs: observed.since(mark) };
  };
  const touch = () => touchJournal(p);
  return { ...p, trace: observed, seam: seam!, gate, packages, gateOf, submit, gateOnly, touchJournal: touch };
}

/** A maintenance Goal: no tests of its own, and each side of the comparison needs two independent samples. */
export async function maintenanceProject(options: { faults?: boolean } = {}) {
  const trace = toolbox();
  const dir = temp('apos-share-maint-');
  const home = temp('apos-share-home-');
  const artifacts = temp('apos-share-art-');
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@local.invalid', ...args], {
      encoding: 'utf8',
    }).trim();
  const commit = (files: Record<string, string>, message = 'work') => {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), content);
    }
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  await initProject(dir);
  const setupText = jsonCodec.stringify({
    schemaVersion: 2,
    parts: {
      app: {
        root: '.',
        layers: { L1: [trace.tool('unit', 'tests/unit', { shareInGate: true })] },
        needsHuman: [],
        forbid: [],
        manifests: ['deps.json'],
      },
    },
  });
  const base = commit(
    {
      'runner.js': TRACED_RUNNER,
      '.apos/project.yaml': setupText,
      'deps.json': '{"fmt":"1.0.0"}\n',
      'tests/unit/u.t': 'case one pass\n',
    },
    'base',
  );
  const { journal, close } = ProjectJournal.open(dir, home, newEvent);
  closers.push(close);
  const sha256 = setupSha256(setupText);
  const at = new Date().toISOString();
  journal.appendProjectEvent({
    id: 'P1',
    type: 'setup-probed',
    at,
    data: { sha256, commit: base, ok: true, results: [] },
  });
  journal.appendProjectEvent({
    id: 'A1',
    type: 'setup-approved',
    at,
    data: { sha256, commit: base, version: 1, confirmation: { by: 'human' } },
  });
  const goal = { ...spec, kind: 'maintenance' as const, acceptance: [], checks: [], paths: STEERING };
  journal.appendWithSource(newEvent(goal.id, 'goal-drafted', goal), sourceText);
  journal.append(newEvent(goal.id, 'goal-approved', { ...approval, setupVersion: 1 }));
  journal.append(newEvent(goal.id, 'goal-selected'));
  journal.append(
    newEvent(goal.id, 'proposal-drafted', {
      ...proposal,
      rationale: 'one owner',
      baseCommit: base,
      acceptanceMapping: [],
    }),
  );
  journal.append(newEvent(goal.id, 'proposal-approved', { by: 'lead' }));
  const loadSetup = (state: GoalState) => loadPinnedSetup(dir, journal.setupHistory(), state.setupVersion, jsonCodec)!;
  const seam = options.faults ? harness() : undefined;
  const { packages } = services({ dir, artifacts, journal, loadSetup }, { harness: seam });
  const observed = observer(artifacts);
  const submit = async (head: string) => {
    const mark = observed.mark();
    const outcome = await packages.submit(goal.id, 'WP-MAIN', head, 'worker');
    return { ...outcome, report: journal.getGoal(goal.id)!.packages?.['WP-MAIN']?.gate, runs: observed.since(mark) };
  };
  return { base, commit, submit, seam: seam! };
}

const second = { ...spec.acceptance[0]!, id: 'AC-2', text: 'subtract works' };
const workPackage = (id: string, criterion: string, dependencies: string[]) => ({
  id,
  goalId: spec.id,
  goalVersion: 1,
  version: 1,
  owner: id,
  outcome: `${id} done`,
  scope: [id],
  exclusions: [],
  dependencies,
  interfaces: [`${id}-api@v1`],
  acceptance: [{ id: `${id}-AC`, text: 'works', goalAcceptanceId: criterion, checkIds: ['CHK-1'] }],
  integration: 'the Lead merges the packages',
  paths: ['src/**'],
});

/** A Multi-WP Goal with both packages green through `package submit`, ready for the real integration gate. */
export async function multiProject() {
  const trace = toolbox();
  const goal = {
    ...spec,
    acceptance: [spec.acceptance[0]!, second],
    checks: [{ ...spec.checks[0]!, command: 'node -e "process.exit(0)"' }],
  };
  const p = await testingProject({
    goal,
    setup: document(eligible(trace)),
    files: { 'runner.js': TRACED_RUNNER },
    plan: { mode: 'multi-wp', paths: ['src/**'] },
    packages: [workPackage('WP-A', 'AC-1', []), workPackage('WP-B', 'AC-2', ['WP-A'])],
  });
  const lockCommit = p.commit(
    {
      'tests/acceptance/calc.t': 'case add needs add\ncase sub needs sub\n',
      'src/stub.txt': 'stub\n',
      [`.apos/goals/${p.goalId}/tests.json`]: JSON.stringify([
        { acceptanceId: 'AC-1', part: 'app', layer: 'L2', testIds: ['tests.acceptance.calc::add'] },
        { acceptanceId: 'AC-2', part: 'app', layer: 'L2', testIds: ['tests.acceptance.calc::sub'] },
      ]),
    },
    'tests',
  );
  const locked = await p.service.submit(p.goalId, lockCommit, 'tester');
  if (!locked.ok) throw new Error(`fixture tests were refused: ${locked.problems.join('; ')}`);
  const { gate, packages } = services(p);
  const observed = observer(p.artifacts);
  p.git('checkout', '-qb', 'worker');
  const first = p.commit({ 'src/impl.txt': 'add\n' }, 'WP-A');
  const deliveredA = await packages.submit(p.goalId, 'WP-A', first, 'a');
  const head = p.commit({ 'src/impl.txt': 'add\nsub\n' }, 'WP-B');
  const deliveredB = await packages.submit(p.goalId, 'WP-B', head, 'b');
  if (deliveredA.result !== 'green' || deliveredB.result !== 'green')
    throw new Error(`fixture packages are not green: ${[...deliveredA.reasons, ...deliveredB.reasons].join('; ')}`);

  const integrate = () => {
    const mark = observed.mark();
    const report = gate.run(p.goalId, p.dir, { deliveryCommit: head });
    return { report, runs: observed.since(mark) };
  };
  const complete = () =>
    new IntegrationService(p.journal).complete(p.goalId, p.dir, {
      commitRef: head,
      conflictResolution: 'the lines of both packages are kept',
    });
  /** The Human close with a merge: a close gate on the verified commit, then a post-merge gate on the merge. */
  const closeAndMerge = async () => {
    p.close();
    p.git('checkout', '-q', 'main');
    p.git('merge', '-q', '--ff-only', lockCommit);
    p.commit({ 'notes.txt': 'the target moved\n' }, 'target change');
    const mark = observed.mark();
    const output: string[] = [];
    await runCli(
      ['--repo', p.dir, 'outcome', 'close', p.goalId, '--merge-to', 'main', '--on-behalf', 'fixture', '--json'],
      {
        home: p.home,
        gate: { artifactRoot: p.artifacts },
        write: line => output.push(line),
        writeError: line => output.push(line),
        io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
      },
    );
    const opened = ProjectJournal.open(p.dir, p.home, newEvent);
    try {
      const state = opened.journal.getGoal(p.goalId)!;
      return { state, output, runs: observed.since(mark), verified: head };
    } finally {
      opened.close();
    }
  };
  return { ...p, lockCommit, head, integrate, complete, closeAndMerge };
}

/**
 * Representative deliveries for a paired before and after measurement. The two sides use one repo, one commit, one
 * runner and one pinned setup; the only difference is `shareInGate` on every tool. `runPackage` records nothing, so the
 * same commit can be gated in ABBA order. Pass `traced: false` for wall times without the trace instrumentation; the
 * wall numbers are diagnostic only.
 */
export const scenarios = {
  'two layers green': { delivery: implementation, extra: false },
  'two layers with a new failure': {
    delivery: { ...implementation, 'tests/unit/u.t': 'case one fail broken\n' },
    extra: false,
  },
  'two tools in one layer': { delivery: implementation, extra: true },
} as const;

export async function abba(name: keyof typeof scenarios, options: { traced?: boolean } = {}) {
  const scenario = scenarios[name];
  const p = await soloProject({
    traced: options.traced,
    layers: trace => ({
      L1: [trace.tool('unit', 'tests/unit'), ...(scenario.extra ? [trace.tool('more', 'tests/more')] : [])],
      L2: [trace.tool('acceptance', 'tests/acceptance')],
    }),
    files: { 'tests/more/m.t': 'case two pass\n' },
  });
  const head = p.commit(scenario.delivery);
  const side = (share: boolean) => {
    const loadSetup = (state: GoalState): ProjectSetup => {
      const setup = p.loadSetup(state);
      const part = setup.parts.app!;
      const layers = Object.fromEntries(
        Object.entries(part.layers).map(([layer, tools]) => [
          layer,
          tools.map(tool => ({ ...tool, ...(share ? { shareInGate: true } : {}) })),
        ]),
      );
      return { ...setup, parts: { app: { ...part, layers } } };
    };
    const mark = p.trace.mark();
    const started = performance.now();
    const report = services(p, { loadSetup }).gate.runPackage(p.goalId, 'WP-MAIN', p.dir, head, p.lockCommit);
    return { report, runs: p.trace.since(mark), wallMs: performance.now() - started };
  };
  const sides = [side(false), side(true), side(true), side(false)] as const;
  return { head, base: p.lockCommit, sides };
}
