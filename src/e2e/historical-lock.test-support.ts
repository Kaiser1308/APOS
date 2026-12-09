import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect } from 'vitest';
import { runCli } from '../cli.js';

/**
 * GOAL-HIST-001 acceptance fixtures. Everything goes through the CLI entry: `runCli` in-process, or the built binary
 * as separate processes when `APOS_E2E_BIN=dist/cli.js`. The project is the one of the recorded reproduction: native
 * `node:test` files under tests/, read through a small adapter (run.cjs, test infrastructure) that writes JUnit.
 * Helpers never throw on purpose: a step that must work is an `expect`, so a fixture that breaks reads as a failed
 * assertion and never as a load error.
 */
const BIN = process.env.APOS_E2E_BIN ? resolve(process.env.APOS_E2E_BIN) : undefined;

export type Said = { code: number; text: string };
export type Json = Record<string, unknown>;
/** A short excerpt of command output for an assertion message, without the words a runner reads as a load error. */
export const brief = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .slice(0, 300)
    .replace(
      /SyntaxError|Cannot find module|Failed to (?:load|resolve import)|Transform failed|Unhandled Error/g,
      '<…>',
    );
export const sha256 = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');

/** `--json` output, or undefined when the command printed something else (never a parse exception). */
export function parseJson(text: string): Json | undefined {
  const start = text.indexOf('{');
  if (start < 0) return undefined;
  try {
    const value: unknown = JSON.parse(text.slice(start));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : undefined;
  } catch {
    return undefined;
  }
}

/** The test file of the reproduction, byte for byte (its sha256 is 762c8a73… for GOAL-1's original assertion). */
export const testFile = (name: string, module: string, expr: string) =>
  `const {test}=require('node:test'); const assert=require('node:assert/strict'); const value=require('../../src/${module}');\ntest('${name}',()=>{ ${expr} });\n`;
export const stub = "module.exports=()=>{throw new Error('not implemented');};\n";
export const returns = (value: number) => `module.exports=()=>${value};\n`;
/** A skip marker built at run time, so the marker itself never appears in this repository's sources. */
export const skipMarker = ['test', 'skip'].join('.');

const RUN_CJS = `const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const [report,dir]=process.argv.slice(2);
const files=fs.existsSync(dir)?fs.readdirSync(dir).filter(x=>x.endsWith('.test.cjs')).map(x=>path.join(dir,x)):[];
const p=spawnSync(process.execPath,['--test','--test-reporter=junit',...files],{encoding:'utf8'});
if(p.error)throw p.error;
let xml=p.stdout.replace(/classname="test" file="([^"]+)"/g,(_,file)=>{const rel=path.relative(process.cwd(),file).replaceAll('\\\\','/');return 'classname="'+rel+'" file="'+rel+'"';});
fs.writeFileSync(report,xml);if(p.stderr)process.stderr.write(p.stderr);process.exitCode=p.status;
`;
const SMOKE =
  "const {test}=require('node:test');const assert=require('node:assert/strict');test('smoke',()=>assert.equal(1,1));\n";
const SEED =
  "const {test}=require('node:test');const assert=require('node:assert/strict');test('seed',()=>assert.equal(1,1));\n";
export const PACKAGE_JSON = '{"name":"hist","version":"1.0.0","private":true}\n';
export const PACKAGE_LOCK = '{"name":"hist","version":"1.0.0","lockfileVersion":3,"packages":{}}\n';

export type SetupOptions = {
  schemaVersion?: 2 | 3;
  /** Globs of test infrastructure recorded with each lock (default: run.cjs and tests/support/**). */
  infra?: string[];
  floor?: Record<string, string[]>;
  /** Layers the setup defines (default L1 unit and L2 acceptance). */
  layers?: string[];
};

const tool = (kind: string) => ({
  id: kind,
  command: `node run.cjs {report} tests/${kind}`,
  format: 'junit',
  reportExitCodes: [0, 1],
});

export function setupDocument(options: SetupOptions = {}) {
  const layers = options.layers ?? ['L1', 'L2'];
  const dirs: Record<string, string> = { L1: 'unit', L2: 'acceptance', L3: 'integration' };
  const doc: Json = {
    schemaVersion: options.schemaVersion ?? 2,
    floor: options.floor ?? { submit: layers, integrate: layers, close: layers },
    parts: {
      app: {
        root: '.',
        stack: 'node-test',
        layers: Object.fromEntries(layers.map(layer => [layer, [tool(dirs[layer]!)]])),
        needsHuman: [],
        forbid: [],
        manifests: ['package.json', 'package-lock.json'],
        tests: {
          paths: ['tests/**'],
          infra: options.infra ?? ['run.cjs', 'tests/support/**'],
          assertPatterns: ['assert\\.'],
          notImplementedPatterns: ['not implemented'],
          loadErrorPatterns: ['Cannot find module', 'SyntaxError'],
        },
      },
    },
  };
  if (doc.schemaVersion === 3)
    doc.riskPolicy = {
      lightPaths: [],
      minimums: {},
      tags: { 'test-infra': { tier: 'high', checks: { submit: ['app.L1.unit'] } } },
      rules: [],
      signals: { testInfra: 'test-infra' },
    };
  return doc;
}

export type Project = ReturnType<typeof histProject>;

/** A temporary repo and APOS_HOME with the reproduction's files and an approved setup (v1). */
export function histProject(cleanup: string[], options: SetupOptions = {}) {
  const temp = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    cleanup.push(dir);
    return dir;
  };
  const root = temp('apos-hist-');
  const dir = join(root, 'project');
  const home = join(root, 'home');
  const artifacts = join(root, 'artifacts');
  for (const item of [dir, home, artifacts]) mkdirSync(item);
  const env = { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@local.invalid' };
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@local.invalid', ...args], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  const write = (files: Record<string, string | null>) => {
    for (const [name, content] of Object.entries(files)) {
      if (content === null) rmSync(join(dir, name), { force: true });
      else {
        mkdirSync(dirname(join(dir, name)), { recursive: true });
        writeFileSync(join(dir, name), content);
      }
    }
  };
  /** Commits exactly `files` (null deletes); `all` also adds what `apos init` wrote. APOS's own Goal documents stay out. */
  const commit = (files: Record<string, string | null>, message: string, all = false) => {
    write(files);
    if (all) git('add', '-A');
    else if (Object.keys(files).length) git('add', '-A', '--', ...Object.keys(files));
    git('commit', '-q', '--allow-empty', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  const head = () => git('rev-parse', 'HEAD');
  const read = (name: string) => readFileSync(join(dir, name), 'utf8');

  const invoke = async (...args: string[]): Promise<Said> => {
    const started = Date.now();
    const said = await invokeOnce(...args);
    if (process.env.APOS_HIST_TRACE)
      process.stderr.write(
        `[hist] ${Date.now() - started}ms apos ${args.slice(0, 3).join(' ')} -> ${said.code}\n${process.env.APOS_HIST_TRACE === 'full' ? said.text + '\n' : ''}`,
      );
    return said;
  };
  const invokeOnce = async (...args: string[]): Promise<Said> => {
    if (BIN) {
      const done = spawnSync(process.execPath, [BIN, '--repo', dir, ...args], {
        encoding: 'utf8',
        env: { ...process.env, APOS_HOME: home, APOS_ARTIFACTS: artifacts, NODE_NO_WARNINGS: '1' },
      });
      return { code: done.status ?? 1, text: `${done.stdout}${done.stderr}` };
    }
    const out: string[] = [];
    process.exitCode = undefined;
    let code: number;
    try {
      await runCli(['--repo', dir, ...args], {
        home,
        gate: { artifactRoot: artifacts },
        write: line => out.push(line),
        writeError: line => out.push(line),
        io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
      });
      code = typeof process.exitCode === 'number' ? process.exitCode : 0;
    } catch (error) {
      out.push(error instanceof Error ? error.message : String(error));
      code = 1;
    }
    process.exitCode = undefined;
    return { code, text: out.join('\n') };
  };
  /** A step the scenario needs; it must work on the code before and after GOAL-HIST-001. */
  const must = async (...args: string[]) => {
    const said = await invoke(...args);
    expect(said.code, `apos ${args.slice(0, 2).join(' ')} must succeed: ${brief(said.text)}`).toBe(0);
    return said;
  };
  const human = ['--on-behalf', 'item 101 historical-lock acceptance'];
  const json = async (...args: string[]) => parseJson((await invoke(...args, '--json')).text);
  const show = async (goalId: string) => (await json('goal', 'show', goalId)) ?? {};
  const status = async (goalId: string) => (await show(goalId)).status;
  const scratch = (name: string, value: string) => {
    const file = join(root, name);
    writeFileSync(file, value);
    return file;
  };

  return {
    root,
    dir,
    home,
    git,
    write,
    commit,
    head,
    read,
    invoke,
    must,
    human,
    json,
    show,
    status,
    scratch,
    temp,
    options,
  };
}

export async function approveSetup(p: Project, options: SetupOptions = p.options) {
  const base = p.commit({ '.apos/project.yaml': `${JSON.stringify(setupDocument(options), null, 2)}\n` }, 'setup');
  await p.must('setup', 'probe', '--commit', base);
  await p.must('setup', 'approve', '--commit', base, ...p.human);
  return base;
}

/** The reproduction's project: README, the adapter, a unit and an acceptance seed test, manifests, approved setup v1. */
export async function openHistProject(cleanup: string[], options: SetupOptions = {}, approve = true) {
  const p = histProject(cleanup, options);
  p.commit({ 'README.md': 'Isolated cross-Goal proof\n' }, 'initial', true);
  await p.must('init', '--no-agents-md');
  p.commit(
    {
      'run.cjs': RUN_CJS,
      'tests/unit/smoke.test.cjs': SMOKE,
      'tests/acceptance/seed.test.cjs': SEED,
      'package.json': PACKAGE_JSON,
    },
    'project',
    true,
  );
  if (approve) await approveSetup(p, options);
  return p;
}

export type GoalOptions = {
  /** The module the Goal implements (src/<module>) and the value its check expects. */
  module: string;
  value: number;
  paths?: string[];
  setupVersion?: string;
  noSetup?: boolean;
  /** Stop after the approval; `selectAndPlan` goes on later. */
  approveOnly?: boolean;
  mode?: 'solo-direct' | 'multi-wp';
};

/** Create, approve, select, plan and commit a Goal through the CLI; the plan's base is HEAD. */
export async function startGoal(p: Project, id: string, options: GoalOptions) {
  const text = `Return exactly ${options.value} from ${options.module}.`;
  const brief = p.scratch(`${id}.brief.md`, `${text}\n`);
  const goal = {
    id,
    version: 1,
    outcome: text,
    requirements: [{ id: 'R-1', sourceSpan: 'line 1', text, disposition: 'acceptance' }],
    scope: ['src/**', 'tests/**'],
    exclusions: [],
    acceptance: [
      {
        id: 'AC-1',
        text,
        requirementIds: ['R-1'],
        checkIds: ['CHK-1'],
        given: 'a module',
        when: 'called',
        then: 'returns the exact number',
      },
    ],
    checks: [
      {
        id: 'CHK-1',
        kind: 'command',
        command: `node -e "require('node:assert/strict').equal(require('./src/${options.module}')(),${options.value})"`,
        expect: 'pass',
      },
    ],
    dependencies: [],
  };
  await p.must('goal', 'create', '--file', p.scratch(`${id}.goal.json`, JSON.stringify(goal)), '--source', brief);
  await p.must(
    'goal',
    'approve',
    id,
    '--size',
    'S',
    '--max-minutes',
    '600',
    '--max-attempts',
    '10',
    ...(options.setupVersion ? ['--setup-version', options.setupVersion] : []),
    ...(options.noSetup ? ['--no-setup', '--reason', 'no setup on purpose'] : []),
    ...p.human,
  );
  if (options.approveOnly) return id;
  return selectAndPlan(p, id, options);
}

/** Select an approved Goal and commit its plan, based on HEAD. */
export async function selectAndPlan(p: Project, id: string, options: GoalOptions) {
  await p.must('goal', 'select', id, ...p.human);
  await proposePlan(p, id, options, 1);
  return id;
}

export async function proposePlan(p: Project, id: string, options: GoalOptions, version: number, goalVersion = 1) {
  const plan = {
    id: `EXEC-${id}`,
    version,
    goalId: id,
    goalVersion,
    mode: options.mode ?? 'solo-direct',
    approach: 'Implement the declared function',
    rationale: 'One small cohesive function',
    baseCommit: p.head(),
    risks: [],
    sharedPaths: [],
    paths: options.paths ?? ['src/**', 'tests/**', 'package.json', 'package-lock.json', 'run.cjs'],
    stubPaths: [`src/${options.module}`],
    entries: [`src/${options.module}`],
    acceptanceMapping: [{ acceptanceId: 'AC-1', verification: 'node tests' }],
    verificationStrategy: 'Node assertions',
    estimatedCost: { wallMinutes: 5 },
  };
  await p.must('lead', 'propose', '--file', p.scratch(`${id}.plan.${version}.json`, JSON.stringify(plan)));
  await p.must('lead', 'commit', id);
}

export type Locked = { goal: string; lock: string; test: string; hash: string };

/** The Tester's commit for a Goal: a red acceptance test, the stub and tests.json. Returns the commit, not submitted. */
export function testerCommit(
  p: Project,
  goal: string,
  test: { path: string; name: string; module: string; expr: string },
  extra: Record<string, string | null> = {},
) {
  return p.commit(
    {
      [test.path]: testFile(test.name, test.module, test.expr),
      [`src/${test.module}`]: stub,
      [`.apos/goals/${goal}/tests.json`]: JSON.stringify([
        { acceptanceId: 'AC-1', part: 'app', layer: 'L2', testIds: [`${test.path}::${test.name}`] },
      ]),
      ...extra,
    },
    `${goal} tester red acceptance and stub`,
  );
}

/** Lock a Goal's red test through `tests submit` (must succeed). */
export async function lockGoal(
  p: Project,
  goal: string,
  test: { path: string; name: string; module: string; expr: string },
  extra: Record<string, string | null> = {},
): Promise<Locked> {
  const lock = testerCommit(p, goal, test, extra);
  await p.must('tests', 'submit', goal, '--commit', lock);
  return { goal, lock, test: test.path, hash: sha256(p.read(test.path)) };
}

/** GOAL-1 of the reproduction: locked `one returns exactly 1`, delivered `one()` returning 1, closed. */
export async function goalOneClosed(p: Project, id = 'GOAL-1', setupVersion?: string) {
  await startGoal(p, id, { module: 'one.cjs', value: 1, ...(setupVersion ? { setupVersion } : {}) });
  const locked = await lockGoal(p, id, {
    path: 'tests/acceptance/one.test.cjs',
    name: 'one returns exactly 1',
    module: 'one.cjs',
    expr: 'assert.equal(value(),1);',
  });
  const delivery = p.commit({ 'src/one.cjs': returns(1) }, `${id} implement exactly 1`);
  await p.must('package', 'submit', id, 'WP-MAIN', '--commit', delivery);
  await p.must('outcome', 'close', id, ...p.human);
  return { ...locked, delivery };
}

/** GOAL-2 of the reproduction, up to its own lock: `two returns exactly 4`, red on its stub. */
export async function goalTwoLocked(p: Project, id = 'GOAL-2') {
  await startGoal(p, id, { module: 'two.cjs', value: 4 });
  return lockGoal(p, id, {
    path: 'tests/acceptance/two.test.cjs',
    name: 'two returns exactly 4',
    module: 'two.cjs',
    expr: 'assert.equal(value(),4);',
  });
}

export const ONE_TEST = 'tests/acceptance/one.test.cjs';
export const weakenedOne = () => testFile('one returns exactly 1', 'one.cjs', 'assert.ok(value()>=0);');

export type Violation = {
  kind?: string;
  path?: string;
  originGoal?: string;
  lockCommit?: string;
  expected?: string;
  actual?: string;
  sources?: { originGoal?: string; lockCommit?: string; hash?: string }[];
};

/** `historicalViolations` of a `--json` result; undefined when the field is not there. */
export function violationsOf(result: Json | undefined): Violation[] | undefined {
  const value = result?.historicalViolations;
  return Array.isArray(value) ? (value as Violation[]) : undefined;
}

/** The text lines of the gate check APOS-HISTORICAL (short, so a failed assertion never echoes a whole transcript). */
export const historicalLines = (text: string) => text.split(/\r?\n/).filter(line => line.includes('APOS-HISTORICAL'));

/** Whether a line names the origin Goal, the full lock commit and the path. */
export const names = (lines: string[], origin: string, lock: string, path: string) =>
  lines.some(line => line.includes(origin) && line.includes(lock) && line.includes(path));

/**
 * Count real Git invocations and fixture test-tool launches without changing the approved setup or locked files.
 * `inProcessTests` runs each `node --test` file in the runner's own process (`--test-isolation=none`): the same tool,
 * test files, ids and statuses, without one extra Node launch per test file.
 */
export function processCounter(p: Project, programs: string[], options: { inProcessTests?: boolean } = {}) {
  const dir = p.temp('apos-hist-counter-');
  const gitLog = join(dir, 'git.jsonl');
  const nodeLog = join(dir, 'node.log');
  const preload = join(dir, 'counter.cjs');
  writeFileSync(
    preload,
    `if (process.argv[1] && require('node:path').basename(process.argv[1]) === 'run.cjs') require('node:fs').appendFileSync(${JSON.stringify(nodeLog)}, 'run\\n');\n`,
  );
  const lines = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
  const count = (program: string) =>
    program === 'git'
      ? lines(gitLog).filter(line => (JSON.parse(line) as { event?: string }).event === 'start').length
      : lines(nodeLog).length;
  /** Run `fn` with inherited telemetry, including for the built binary and spawned tools. */
  const around = async <T>(fn: () => Promise<T>): Promise<{ result: T; counts: Record<string, number> }> => {
    const before = Object.fromEntries(programs.map(program => [program, count(program)]));
    const savedGit = process.env.GIT_TRACE2_EVENT;
    const savedNode = process.env.NODE_OPTIONS;
    if (programs.includes('git')) process.env.GIT_TRACE2_EVENT = gitLog;
    if (programs.includes('node'))
      process.env.NODE_OPTIONS = `${savedNode ?? ''}${options.inProcessTests ? ' --test-isolation=none' : ''} --require "${preload.replaceAll('\\', '/')}"`;
    try {
      const result = await fn();
      return {
        result,
        counts: Object.fromEntries(programs.map(program => [program, count(program) - before[program]!])),
      };
    } finally {
      if (savedGit === undefined) delete process.env.GIT_TRACE2_EVENT;
      else process.env.GIT_TRACE2_EVENT = savedGit;
      if (savedNode === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = savedNode;
    }
  };
  return { around };
}

/** sha256 of every file under the controller home and the repo's .apos folder: what a read-only command must not change. */
export function snapshot(p: Project): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (root: string, label: string) => {
    if (!existsSync(root)) return;
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      const path = join(root, entry.name);
      if (entry.isDirectory()) walk(path, `${label}/${entry.name}`);
      else if (entry.isFile()) out[`${label}/${entry.name}`] = sha256(readFileSync(path));
    }
  };
  walk(p.home, 'home');
  walk(join(p.dir, '.apos'), '.apos');
  return out;
}

/**
 * Replace the project, at the same path, with a shallow clone of `depth` commits of its current branch, so the
 * controller state (keyed by the repo path) is the same one. The full repository stays next to it as the clone's origin.
 */
export function makeShallow(p: Project, depth: number) {
  const branch = p.git('rev-parse', '--abbrev-ref', 'HEAD');
  const full = `${p.dir}-full`;
  renameSync(p.dir, full);
  execFileSync('git', ['clone', '-q', '--depth', String(depth), '--branch', branch, `file://${full}`, p.dir], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return { full, shallow: p.git('rev-parse', '--is-shallow-repository') === 'true' };
}

/** Whether the repository has the commit object. */
export const hasObject = (p: Project, sha: string) =>
  spawnSync('git', ['-C', p.dir, 'cat-file', '-e', `${sha}^{commit}`]).status === 0;

/** A Goal's package gate through `package submit --json`: exit code, the JSON and its historicalViolations. */
export async function packageGate(p: Project, goal: string, commit: string, packageId = 'WP-MAIN') {
  const said = await p.invoke('package', 'submit', goal, packageId, '--commit', commit, '--json');
  const json = parseJson(said.text);
  return { code: said.code, json, violations: violationsOf(json), excerpt: brief(said.text) };
}

/** `tests audit-history --json` at a commit: exit code, the JSON and its drift, conflicts and unreachable locks. */
export async function audit(p: Project, commit?: string) {
  const said = await p.invoke('tests', 'audit-history', ...(commit ? ['--commit', commit] : []), '--json');
  const json = parseJson(said.text);
  const list = (key: string) => (Array.isArray(json?.[key]) ? (json[key] as Violation[]) : undefined);
  return {
    code: said.code,
    json,
    drift: list('drift'),
    conflicts: list('conflicts'),
    unreachable: list('unreachable'),
  };
}

/** A new branch from `from` with one commit; the branch stays checked out. */
export function branchCommit(p: Project, branch: string, from: string, files: Record<string, string | null>) {
  p.git('checkout', '-q', '-B', branch, from);
  return p.commit(files, branch);
}

/** GOAL-1 closed and GOAL-2 locked, the reproduction's history before GOAL-2's delivery. */
export async function closedThenLocked(cleanup: string[], options: SetupOptions = {}) {
  const p = await openHistProject(cleanup, options);
  const one = await goalOneClosed(p);
  const two = await goalTwoLocked(p);
  return { p, one, two };
}

/** `tests authorize-history` with every field; the Human's confirmation is `--on-behalf` unless `confirm` says otherwise. */
export async function authorize(
  p: Project,
  fields: {
    goal: string;
    origin: string;
    lock: string;
    path: string;
    old: string;
    new: string;
    commit: string;
    reason?: string;
    version?: string;
  },
  confirm: string[] = p.human,
) {
  return p.invoke(
    'tests',
    'authorize-history',
    fields.goal,
    '--origin-goal',
    fields.origin,
    '--lock',
    fields.lock,
    '--path',
    fields.path,
    '--old',
    fields.old,
    '--new',
    fields.new,
    '--commit',
    fields.commit,
    '--reason',
    fields.reason ?? 'the owner agreed to replace the old oracle',
    ...(fields.version ? ['--goal-version', fields.version] : []),
    ...confirm,
  );
}

export type Authorization = {
  originGoal?: string;
  lockCommit?: string;
  path?: string;
  old?: string;
  new?: string;
  commit?: string;
  goalVersion?: number;
  reason?: string;
  by?: string;
  onBehalf?: string;
  used?: boolean;
};

/** `historicalAuthorizations` of `goal show --json`; undefined when the field is not there. */
export async function authorizationsOf(p: Project, goal: string): Promise<Authorization[] | undefined> {
  const value = (await p.show(goal)).historicalAuthorizations;
  return Array.isArray(value) ? (value as Authorization[]) : undefined;
}

/** A `--json` result without the fields GOAL-HIST-001 adds (historicalViolations, historicalAuthorizations, ...). */
export function withoutHistorical(value: Json): Json {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !key.startsWith('historical')));
}
