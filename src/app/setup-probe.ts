import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { UserError } from '../domain/errors.js';
import { LAYER_IDS } from '../domain/layers.js';
import { COMPILE_TOOL_ID, compileToolOf } from '../domain/layer-plan.js';
import { parseProjectSetup, type LayerSpec, type PartSetup } from '../domain/project-setup.js';
import type { ProbeResult, ProjectEvent } from '../domain/setup-history.js';
import { SETUP_FILE, type SetupCodec } from '../domain/setup-codec.js';
import type { TestOutcome } from '../domain/results/index.js';
import type { ProjectJournal } from '../store/journal.js';
import { assertGitRoot } from '../store/project-history.js';
import { GitWorktreeFactory, type WorkspaceFactory } from './gate-workspace.js';
import { filesAt } from './git-files.js';
import { sourceFilesOf } from './source-files.js';
import { ShellExecutor, type CommandExecutor } from './shell-executor.js';
import { ToolRunner, notRunnable } from './layer-runner.js';
import { fillRunOne } from '../domain/run-one.js';
import { loadFailure } from '../domain/results/load-errors.js';
import { noTestsReason, type NoTestsSignals } from '../domain/results/no-tests.js';
import type { CatalogEntry } from '../domain/catalog.js';
import { hasAmbiguousClassnames, normalizeProbeTest, probePath } from './probe-identity.js';

export type ProbeDeps = {
  codec: SetupCodec;
  /** Reports and logs of the probe go here, outside the repo. */
  artifactRoot: string;
  workspaces?: WorkspaceFactory;
  executor?: CommandExecutor;
  timeoutMs?: number;
  /** The catalog, for each stack's `loadErrorPatterns`; without it only the "every test errored" rule applies. */
  catalog?: CatalogEntry[];
};
export type ProbeReport = { sha256: string; ok: boolean; results: ProbeResult[] };

/** The text of `.apos/project.yaml` as committed at `commit`. */
export function setupTextAt(repo: string, commit: string): string {
  try {
    return execFileSync('git', ['--no-replace-objects', '-C', assertGitRoot(repo), 'show', `${commit}:${SETUP_FILE}`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    throw new UserError(`${SETUP_FILE} does not exist at commit ${commit}: commit the setup first`);
  }
}

const signature = (tests: TestOutcome[]) =>
  JSON.stringify(tests.map(test => [test.id, test.status]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));

/**
 * Runs every tool of the setup at `commit`, each in a clean worktree, and judges it by the probe rules:
 * the command runs; its report reads and (junit) holds tests; `runOne` runs exactly the one test asked for;
 * L1 and L2 give the same ids and statuses twice. A setup with no tool at all proves nothing and is not ok.
 */
export async function probeSetup(repo: string, commit: string, deps: ProbeDeps): Promise<ProbeReport> {
  const parsed = parseProjectSetup(setupTextAt(repo, commit), deps.codec);
  if (parsed.version === 1) throw new UserError(`${SETUP_FILE} at ${commit} is not a v2 setup: nothing to probe`);
  const executor = deps.executor ?? new ShellExecutor();
  const workspaces = deps.workspaces ?? new GitWorktreeFactory({ executor });
  const timeoutMs = deps.timeoutMs ?? 600_000;
  const results: ProbeResult[] = [];
  const observed: { part: string; layer: string; tests: TestOutcome[] }[] = [];

  const runner = new ToolRunner(repo, {
    artifactRoot: join(deps.artifactRoot, 'probe'),
    workspaces,
    executor,
    timeoutMs,
  });
  // A tool that takes `{changed}` is proved on one source file of the part: enough to see that it runs and reports.
  const sample = (part: string, root: string): string[] => {
    const files = sourceFilesOf(parsed.setup, part, root, filesAt(repo, commit));
    return files
      .filter(file => !file.split('/').some(segment => segment.startsWith('.')))
      .sort()
      .slice(0, 1);
  };
  const run = (tool: LayerSpec, command: string, root: string, part = '') =>
    runner.run(commit, tool, command, root, command.includes('{changed}') ? { changed: sample(part, root) } : {});

  const probeTool = (
    tool: LayerSpec,
    layer: string,
    root: string,
    patterns: string[],
    part: string,
    noTests: NoTestsSignals,
  ): Pick<ProbeResult, 'ok' | 'reason' | 'outcome'> => {
    const first = run(tool, tool.command, root, part);
    const problem = notRunnable(first.exec);
    if (problem) return { ok: false, reason: `${problem}: ${tool.command}` };
    const report = first.report;
    if (tool.format === 'exit')
      return { ok: true, reason: `runs (exit ${first.exec.exitCode}); only the exit code is read` };
    // A repo with no tests is not a broken tool, but only when the tool says so in the words its stack declares.
    const empty = noTestsReason({
      exitCode: first.exec.exitCode,
      output: first.exec.output,
      ...(report ? { report } : {}),
      signals: noTests,
    });
    if (empty) return { ok: true, outcome: 'no-tests', reason: empty };
    if (!report) return { ok: false, reason: 'no report was read' };
    if (report.kind === 'unreadable') return { ok: false, reason: `report unreadable: ${report.reason}` };
    if (tool.format === 'junit' && report.kind === 'tests' && !report.tests.length)
      return { ok: false, reason: 'the junit report holds no test' };
    const unloaded = report.kind === 'tests' ? loadFailure(report.tests, patterns) : undefined;
    if (unloaded) return { ok: false, reason: unloaded };
    let summary = report.kind === 'tests' ? `${report.tests.length} tests` : report.kind;
    if (report.kind === 'tests' && tool.runOne) {
      const target = report.tests.find(test => test.status !== 'skip');
      if (!target) return { ok: false, reason: 'runOne: the full run has no test that ran, so none to run alone' };
      if (/\{(file|within)\b/.test(tool.runOne) && !target.file)
        return {
          ok: false,
          reason: `runOne needs the file of ${target.id}, but the report has no file attribute (pytest: add -o junit_family=xunit1)`,
        };
      const one = run(tool, fillRunOne(tool.runOne, target), root, part);
      const oneProblem = notRunnable(one.exec);
      if (oneProblem) return { ok: false, reason: `runOne ${oneProblem}: ${target.id}` };
      if (!one.report || one.report.kind !== 'tests')
        return { ok: false, reason: `runOne report unreadable for ${target.id}` };
      const ran = one.report.tests.filter(test => test.status !== 'skip');
      if (ran.length !== 1)
        return {
          ok: false,
          reason: `runOne for ${target.id} ran ${ran.length} tests${ran.length ? `: ${ran.map(test => test.id).join(', ')}` : ''}`,
        };
      if (ran[0]!.id !== target.id) return { ok: false, reason: `runOne for ${target.id} ran ${ran[0]!.id} instead` };
      summary += ', runOne ok';
    }
    if (layer === 'L1' || layer === 'L2') {
      const again = run(tool, tool.command, root, part);
      const againProblem = notRunnable(again.exec);
      if (againProblem) return { ok: false, reason: `second run ${againProblem}: ${tool.command}` };
      if (report.kind === 'tests' && again.report?.kind !== 'tests')
        return {
          ok: false,
          reason: `second run report unusable: ${again.report?.kind === 'unreadable' ? again.report.reason : 'no test report'}`,
        };
      const same =
        again.report?.kind === 'tests' && report.kind === 'tests'
          ? signature(again.report.tests) === signature(report.tests)
          : again.exec.exitCode === first.exec.exitCode;
      if (!same) return { ok: false, reason: 'two runs gave different results (flaky)' };
      summary += ', stable over 2 runs';
    }
    if (tool.testFileRequired && report.kind === 'tests' && report.tests.some(test => !test.file))
      summary += ', test-file linkage unverified; tests submit cannot lock tests without file evidence';
    if (report.kind === 'tests' && ['L1', 'L2', 'L3'].includes(layer))
      observed.push({ part, layer, tests: report.tests });
    return { ok: true, reason: summary };
  };

  // The whole-part compile: present, the catalog's own command for a known stack (never narrowed), and green here.
  const probeCompile = (part: string, setup: PartSetup): ProbeResult => {
    const row = { part, layer: 'compile', tool: COMPILE_TOOL_ID };
    const expected = deps.catalog?.find(entry => entry.stack === setup.stack)?.compile;
    if (!setup.compile)
      return {
        ...row,
        ok: false,
        reason: expected
          ? `no compile: a ${setup.stack} part compiles as a whole with \`compile: ${expected}\` (apos setup draft writes it)`
          : 'no compile: declare `compile`, a command that builds or typechecks every file under the part root, tests included',
      };
    if (expected && setup.compile !== expected)
      return {
        ...row,
        ok: false,
        reason: `compile of a ${setup.stack} part must be the catalog's whole-repo command \`${expected}\`, not \`${setup.compile}\`: narrow the layers, never the compile`,
      };
    const tool = compileToolOf(parsed.setup, part)!;
    const { exec } = run(tool, tool.command, setup.root, part);
    const problem = notRunnable(exec);
    if (problem) return { ...row, ok: false, reason: `${problem}: ${tool.command}` };
    return exec.exitCode === 0
      ? { ...row, ok: true, reason: `compiles: ${tool.command}` }
      : { ...row, ok: false, reason: `does not compile at this commit (exit ${exec.exitCode}): ${tool.command}` };
  };

  type Scope = {
    part: string;
    root: string;
    layers: Partial<Record<string, LayerSpec[]>>;
    patterns: string[];
    noTests: NoTestsSignals;
  };
  const compiles = (pattern: string) => {
    try {
      new RegExp(pattern, 'm');
      return true;
    } catch {
      return false;
    }
  };
  // The signals a stack declares: the setup's copy (pinned) and the catalog's. A pattern that does not compile is reported by the tests row.
  const signalsOf = (setup: PartSetup): NoTestsSignals => {
    const entry = deps.catalog?.find(item => item.stack === setup.stack);
    return {
      exitCodes: [...new Set([...(setup.tests?.noTestsExitCodes ?? []), ...(entry?.noTestsExitCodes ?? [])])],
      patterns: [...new Set([...(setup.tests?.noTestsPatterns ?? []), ...(entry?.noTestsPatterns ?? [])])].filter(
        compiles,
      ),
      broken: [...new Set([...(setup.tests?.loadErrorPatterns ?? []), ...(entry?.loadErrorPatterns ?? [])])].filter(
        compiles,
      ),
    };
  };
  const scopes: Scope[] = [
    ...Object.entries(parsed.setup.parts).map(([part, setup]) => ({
      part,
      root: setup.root,
      layers: setup.layers,
      patterns: deps.catalog?.find(entry => entry.stack === setup.stack)?.loadErrorPatterns ?? [],
      noTests: signalsOf(setup),
    })),
    {
      part: 'system',
      root: '.',
      layers: parsed.setup.system ?? {},
      patterns: [],
      noTests: { exitCodes: [], patterns: [] },
    },
  ];
  for (const [part, setup] of Object.entries(parsed.setup.parts)) results.push(probeCompile(part, setup));
  for (const { part, root, layers, patterns, noTests } of scopes)
    for (const layer of LAYER_IDS)
      for (const tool of layers[layer] ?? []) {
        const outcome = probeTool(tool, layer, root, patterns, part, noTests);
        results.push({ part, layer, tool: tool.id, ...outcome });
      }
  for (const [part, setup] of Object.entries(parsed.setup.parts)) {
    if (!setup.tests) continue;
    const patterns = [
      ...setup.tests.assertPatterns,
      ...setup.tests.notImplementedPatterns,
      ...setup.tests.loadErrorPatterns,
      ...setup.tests.noTestsPatterns,
    ];
    const bad = patterns.filter(pattern => {
      try {
        new RegExp(pattern, 'm');
        return false;
      } catch {
        return true;
      }
    });
    results.push({
      part,
      layer: 'tests',
      tool: 'patterns',
      ok: bad.length === 0,
      reason: bad.length
        ? `not a valid regular expression: ${bad.join(', ')}`
        : `${patterns.length} patterns compile; tests under ${setup.tests.paths.join(', ')}`,
    });
  }
  for (const part of new Set(observed.map(item => item.part))) {
    const own = observed
      .filter(item => item.part === part)
      .map(item => ({ ...item, tests: item.tests.map(normalizeProbeTest) }));
    const root = parsed.setup.parts[part]?.root;
    const system =
      root === undefined
        ? []
        : observed
            .filter(item => item.part === 'system')
            .map(item => ({
              ...item,
              tests: item.tests.flatMap(raw => {
                const test = normalizeProbeTest(raw);
                const safeRoot = root === '.' ? '.' : probePath(root);
                if (!test.file || !safeRoot) return [{ ...test, identityUnstable: true }];
                if (safeRoot === '.') return [test];
                const prefix = `${safeRoot}/`;
                // A system command may change cwd before generating its report, so an unprefixed
                // relative path does not prove the test belongs outside this part.
                if (!test.file.startsWith(prefix)) return [{ ...test, identityUnstable: true }];
                const file = test.file.slice(prefix.length);
                const id = test.id.startsWith(`${test.file}::`) ? `${file}${test.id.slice(test.file.length)}` : test.id;
                return [{ ...test, file, id }];
              }),
            }));
    const entries = [...own, ...system.filter(item => item.tests.length)];
    const layers = [...new Set(entries.map(item => item.layer))];
    if (layers.length < 2) continue;
    const identities = new Map<string, Set<string>>();
    let executions = 0;
    let uncertain = hasAmbiguousClassnames(entries);
    for (const entry of entries)
      for (const test of entry.tests) {
        if (test.status === 'skip') continue;
        executions++;
        if (!test.file || test.identityUnstable) uncertain = true;
        const key = JSON.stringify([test.file ?? '', test.id]);
        const owners = identities.get(key) ?? new Set<string>();
        owners.add(entry.layer);
        identities.set(key, owners);
      }
    const duplicates = [...identities.entries()].filter(([, owners]) => owners.size > 1);
    const pairs = new Map<string, number>();
    for (const [, owners] of duplicates) {
      const names = [...owners].sort();
      for (let i = 0; i < names.length; i++)
        for (let j = i + 1; j < names.length; j++) {
          const pair = `${names[i]}:${names[j]}`;
          pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
        }
    }
    const unapproved = [...pairs.keys()].filter(
      pair => !parsed.setup.overlap?.allowed.some(item => item.layers.slice().sort().join(':') === pair),
    );
    const pairSummary = [...pairs].map(([pair, count]) => `${pair.replace(':', '/')} ${count}`).join(', ');
    const strictFailure = parsed.setup.overlap?.strict && (unapproved.length > 0 || uncertain);
    const counts = uncertain
      ? `${identities.size} observed identities; unique and duplicate counts unverified`
      : `${identities.size} unique tests, ${executions - identities.size} duplicate executions (${executions ? (((executions - identities.size) / executions) * 100).toFixed(1) : 0}%)`;
    const examples = duplicates
      .slice(0, 5)
      .map(([key, owners]) => {
        const [file, id] = JSON.parse(key) as [string, string];
        return `${file ? `${file}:` : ''}${id} (${[...owners].join(', ')})`;
      })
      .join(', ');
    const reasons = parsed.setup.overlap?.allowed
      .filter(item => pairs.has(item.layers.slice().sort().join(':')))
      .map(item => item.reason)
      .join('; ');
    results.push({
      part,
      layer: 'comparison',
      tool: 'overlap',
      ok: !strictFailure,
      reason: `${duplicates.length ? (uncertain ? 'WARNING possible overlap' : 'WARNING overlap') : uncertain ? 'Overlap unverified' : 'No observed overlap'}: ${executions} layer executions, ${counts}${pairSummary ? `; intersections: ${pairSummary}` : ''}${examples ? `; ${examples}` : ''}${reasons ? `; acknowledged: ${reasons}` : ''}${uncertain ? '; identity incomplete (file, scope, classname or report-order suffix); independence and unique count unverified' : ''}`,
    });
  }
  // The pattern rows say nothing about a tool: a setup with no tool at all still proves nothing.
  const hasTool = results.some(item => item.layer !== 'tests');
  return { sha256: parsed.sha256, ok: hasTool && results.every(item => item.ok), results };
}

/** Records the probe in the project log. */
export function recordProbe(
  journal: ProjectJournal,
  commit: string,
  report: ProbeReport,
  now: () => string = () => new Date().toISOString(),
): void {
  const event: ProjectEvent = {
    id: randomUUID(),
    type: 'setup-probed',
    at: now(),
    data: { sha256: report.sha256, commit, ok: report.ok, results: report.results },
  };
  journal.appendProjectEvent(event);
}
