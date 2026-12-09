import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { LayerSpec, ProjectSetup } from '../domain/project-setup.js';
import { fixedCommandInputs } from './gate-command-inputs.js';
import { planDependencies, type DependencyFacts, type DependencyPlan } from './gate-workspace.js';

/** Whether a tool should share one sample per gate (`shareInGate`), and why, for one check `<part>.<layer>.<tool>`. */
export type ShareAdvice = { check: string; suggest: boolean; reason: string };

const OFF = 'removing the field turns sharing off';
const SHARED_FORMATS = new Set(['junit', 'apos-json']);

const dependencies: Record<DependencyPlan['kind'], string | undefined> = {
  absent: 'no Node dependencies to prepare',
  none: 'no lockfile, so nothing is prepared',
  committed: 'node_modules committed at the commit',
  copy: 'node_modules copied from the main checkout, shared only while that tree is unchanged',
  install: undefined,
  unavailable: undefined,
};

function adviseTool(check: string, tool: LayerSpec, root: string, plan: DependencyPlan): ShareAdvice {
  const no = (why: string): ShareAdvice => ({
    check,
    suggest: false,
    reason: `${check}: shareInGate not suggested: ${why}`,
  });
  if (!tool.format || !SHARED_FORMATS.has(tool.format))
    return no(`format ${tool.format ?? 'exit'}; only junit and apos-json test reports can be shared`);
  if (!fixedCommandInputs(tool.command, root))
    return no(
      'the command is not a plain checkout-relative invocation (plain or quoted words and paths inside the checkout only; no &&, pipes, braces, $VARIABLES, absolute or ../ paths)',
    );
  const deps = dependencies[plan.kind];
  if (plan.kind === 'unavailable') return no(`dependency prediction unavailable (${plan.reason})`);
  if (deps === undefined)
    return no(`dependencies are installed with npm ci (${plan.reason}), which APOS cannot identify between runs`);
  const why = `${tool.format} report, checkout-relative command, ${deps}`;
  // The gate still checks the effective environment, runtime and dependency tree of every read; this is only eligibility.
  return {
    check,
    suggest: true,
    reason: tool.shareInGate
      ? `${check}: shareInGate is on: ${why}; ${OFF}`
      : `${check}: shareInGate suggested: ${why}. Matching reads may share a sample; independent runs and the locked-delivery minimum still apply; ${OFF}`,
  };
}

/** Advice for every tool of the setup, parts first, then `system` (run at the repo root). */
export function shareAdvice(setup: ProjectSetup, plan: DependencyPlan): ShareAdvice[] {
  const advice: ShareAdvice[] = [];
  const add = (part: string, root: string, layers: Record<string, LayerSpec[] | undefined>) => {
    for (const [layer, tools] of Object.entries(layers))
      for (const tool of tools ?? []) advice.push(adviseTool(`${part}.${layer}.${tool.id}`, tool, root, plan));
  };
  for (const [name, part] of Object.entries(setup.parts)) add(name, part.root, part.layers);
  if (setup.system) add('system', '.', setup.system);
  return advice;
}

const metadata = (path: string) => {
  try {
    return statSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};
const isDirectory = (path: string) => metadata(path)?.isDirectory() ?? false;
const fileText = (path: string) => {
  const info = metadata(path);
  if (!info) return undefined;
  if (!info.isFile()) throw new Error(`not a regular file: ${path}`);
  return readFileSync(path, 'utf8');
};
function git(repo: string, args: string[]): string | undefined {
  try {
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return undefined;
  }
}

/**
 * How a gate would prepare dependencies for `commit` (or for the working tree, for a draft) with the main checkout as it
 * is now. A prediction: the main checkout can change before a gate runs.
 */
export function predictDependencies(repo: string, commit?: string): DependencyPlan {
  try {
    const atCommit = (path: string) => (commit ? git(repo, ['show', `${commit}:${path}`]) : fileText(join(repo, path)));
    const tracked = commit
      ? git(repo, ['ls-tree', '--name-only', commit, 'node_modules'])
      : git(repo, ['ls-files', '--', 'node_modules']);
    if (tracked === undefined) throw new Error('cannot inspect tracked dependencies');
    const facts: DependencyFacts = {
      packageJson: atCommit('package.json'),
      lock: atCommit('package-lock.json'),
      committedModules: Boolean(tracked?.trim()),
      mainModules: isDirectory(join(repo, 'node_modules')),
      mainLock: fileText(join(repo, 'package-lock.json')),
      mainPackageJson: fileText(join(repo, 'package.json')),
    };
    return planDependencies(facts);
  } catch {
    return { kind: 'unavailable', reason: 'metadata could not be read' };
  }
}
