import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  constants,
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { assertGitRoot } from '../store/project-history.js';
import { UserError } from '../domain/errors.js';
import { ShellExecutor, type CommandExecutor, type ExecResult } from './shell-executor.js';
import type { DependencyPreparation } from '../domain/project-setup.js';
import { preparePnpm } from './dependency-preparation.js';
import { copiedDependencies } from './dependency-fingerprint.js';

export interface Workspace {
  readonly path: string;
  /** What was done so the checks can find their dependencies; written into every check log. */
  readonly preparation?: string;
  /** Preparation read mutable inputs outside the commit (copied modules or ran npm ci). */
  readonly externalPreparation?: boolean;
  readonly preparationFailure?: ExecResult;
  /**
   * Identity of the externally prepared dependencies this checkout received, computed on first call and before any
   * tool runs in it. Undefined when the preparation cannot be attested (npm ci, or the tree could not be read).
   */
  dependencies?(): string | undefined;
  dispose(): void;
}
export interface WorkspaceFactory {
  checkout(repoPath: string, commit: string, preparation?: DependencyPreparation): Workspace;
}

export type WorktreeOptions = {
  /** Runs `npm ci` when the main checkout's node_modules cannot be reused. */
  executor?: CommandExecutor;
  installTimeoutMs?: number;
};

const INSTALL_COMMAND = 'npm ci --no-audit --no-fund';
const DEFAULT_INSTALL_TIMEOUT_MS = 10 * 60_000;

type Preparation = {
  note?: string;
  external?: boolean;
  copiedLockSha256?: string;
  failure?: ExecResult;
};

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

const sameText = (a: string, b: string) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

function externalTo(root: string, target: string): boolean {
  const within = relative(root, target);
  return isAbsolute(within) || within === '..' || within.startsWith(`..${sep}`);
}

/** Reject links in committed dependencies that could let commands mutate an external tree. */
function assertIsolatedDependencies(root: string, path = root): void {
  for (const name of readdirSync(path)) {
    const entry = join(path, name);
    const info = lstatSync(entry);
    if (info.isSymbolicLink()) {
      if (externalTo(root, realpathSync(entry)))
        throw new UserError(`Dependency link points outside node_modules: ${entry}`);
    } else if (info.isDirectory()) assertIsolatedDependencies(root, entry);
  }
}

/** Rebase internal links into the copy; an external or cyclic link forces a fresh install. */
function copyDependencies(
  source: string,
  destination: string,
  sourceRoot: string,
  destinationRoot: string,
  ancestors = new Set<string>(),
): void {
  const key = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path);
  const next = new Set(ancestors).add(key(source));
  mkdirSync(destination);
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(destination, entry.name);
    // Some filesystems do not report entry types. Fall back to lstat for those entries only.
    const info = entry.isFile() || entry.isDirectory() || entry.isSymbolicLink() ? entry : lstatSync(from);
    if (info.isSymbolicLink()) {
      const real = realpathSync(from);
      const targetInfo = statSync(from);
      if (externalTo(sourceRoot, real)) throw new Error(`Dependency link points outside node_modules: ${from}`);
      if (targetInfo.isDirectory() && next.has(key(real))) throw new Error(`Cyclic dependency link: ${from}`);
      const mapped = join(destinationRoot, relative(sourceRoot, real));
      const target = process.platform === 'win32' && targetInfo.isDirectory() ? mapped : relative(dirname(to), mapped);
      symlinkSync(target, to, targetInfo.isDirectory() ? (process.platform === 'win32' ? 'junction' : 'dir') : 'file');
    } else if (info.isDirectory()) copyDependencies(from, to, sourceRoot, destinationRoot, next);
    else if (info.isFile()) copyFileSync(from, to, constants.COPYFILE_FICLONE);
    else throw new Error(`Unsupported dependency entry: ${from}`);
  }
}

/**
 * Workspace packages and `file:` directory deps are installed as links into the checkout that ran
 * npm, so the main checkout's node_modules would run its own copy of them instead of the gate commit's
 * (reported on PR #37). Any such link, or a lock that cannot be read, means a fresh install.
 */
function hasLocalLinks(lockText: string): boolean {
  let lock: unknown;
  try {
    lock = JSON.parse(lockText);
  } catch {
    return true;
  }
  if (typeof lock !== 'object' || lock === null) return true;
  const { packages, dependencies } = lock as { packages?: unknown; dependencies?: unknown };
  const entries = (value: unknown) => (typeof value === 'object' && value !== null ? Object.values(value) : []);
  const linked = (entry: unknown) =>
    typeof entry === 'object' &&
    entry !== null &&
    ((entry as { link?: unknown }).link === true ||
      String((entry as { version?: unknown }).version ?? '').startsWith('file:'));
  return entries(packages).some(linked) || entries(dependencies).some(linked);
}

const ROOT_INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare'];

/**
 * A root install script can generate files into node_modules from checkout sources, so the main
 * checkout's tree may hold its own generated code (reported on PR #37). Unreadable means a fresh install.
 */
function hasRootInstallScript(packageJson: string | undefined): boolean {
  if (packageJson === undefined) return false;
  try {
    const { scripts } = JSON.parse(packageJson) as { scripts?: unknown };
    return typeof scripts === 'object' && scripts !== null && ROOT_INSTALL_SCRIPTS.some(name => name in scripts);
  } catch {
    return true;
  }
}

/** What decides how a checkout's Node dependencies are prepared; texts are undefined when the file is absent. */
export type DependencyFacts = {
  /** Allows callers to check presence without reading a package.json until necessary. */
  hasPackageJson?: boolean;
  hasLock?: boolean;
  /** The checkout's root package.json and package-lock.json. */
  packageJson?: string;
  lock?: string;
  /** node_modules is committed at the checkout's commit. */
  committedModules: boolean;
  /** The main checkout has a node_modules directory, and its package-lock.json and package.json. */
  mainModules: boolean;
  mainLock?: string;
  mainPackageJson?: string;
};
/** `absent`: no package.json; `none`: no lockfile, nothing prepared; `install`: npm ci. */
export type DependencyPlan = {
  kind: 'absent' | 'none' | 'committed' | 'copy' | 'install' | 'unavailable';
  reason: string;
};

/** How prepareDependencies treats a checkout, decided from the files alone. */
export function planDependencies(facts: DependencyFacts): DependencyPlan {
  if (!(facts.hasPackageJson ?? facts.packageJson !== undefined))
    return { kind: 'absent', reason: 'no root package.json' };
  if (!(facts.hasLock ?? facts.lock !== undefined))
    return { kind: 'none', reason: 'package.json without package-lock.json' };
  if (facts.committedModules) return { kind: 'committed', reason: 'node_modules is committed' };
  if (!facts.mainModules) return { kind: 'install', reason: 'main checkout has no node_modules' };
  const mainLock = facts.mainLock;
  if (mainLock === undefined) return { kind: 'install', reason: 'package-lock.json differs from the main checkout' };
  const lock = facts.lock;
  if (lock === undefined || !sameText(mainLock, lock))
    return { kind: 'install', reason: 'package-lock.json differs from the main checkout' };
  if (hasLocalLinks(lock))
    return { kind: 'install', reason: 'package-lock.json has workspace or file: links into the checkout' };
  if (hasRootInstallScript(facts.packageJson) || hasRootInstallScript(facts.mainPackageJson))
    return { kind: 'install', reason: 'package.json has a root install script that may generate into node_modules' };
  return { kind: 'copy', reason: 'node_modules copied from the main checkout (package-lock.json identical)' };
}

const textOf = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined);

/**
 * Seen live (GOAL-G3, WP-SIGNALS): CHK-2 `npm run check` went red with "prettier is not recognized"
 * because a fresh worktree has no node_modules. When the gate commit's lock file is identical to the
 * main checkout's, an isolated copy of that checkout's node_modules is used; otherwise `npm ci` runs, so a real
 * dependency change is installed and tested instead of hidden behind the old tree.
 */
export function prepareDependencies(
  repo: string,
  path: string,
  executor: CommandExecutor,
  timeoutMs: number,
): Preparation {
  const targetModules = join(path, 'node_modules');
  let committedDirectory = false;
  try {
    if (lstatSync(targetModules).isSymbolicLink()) removeLink(targetModules);
    else committedDirectory = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (committedDirectory && isDirectory(targetModules)) assertIsolatedDependencies(realpathSync(targetModules));
  const mainModules = join(repo, 'node_modules');
  let mainLockBytes: Buffer | undefined;
  const plan = planDependencies({
    hasPackageJson: existsSync(join(path, 'package.json')),
    hasLock: existsSync(join(path, 'package-lock.json')),
    get packageJson() {
      const file = join(path, 'package.json');
      if (!existsSync(file)) return undefined;
      try {
        return readFileSync(file, 'utf8');
      } catch {
        return '';
      }
    },
    get lock() {
      return textOf(join(path, 'package-lock.json'));
    },
    committedModules: committedDirectory,
    get mainModules() {
      return isDirectory(mainModules);
    },
    get mainLock() {
      try {
        mainLockBytes = readFileSync(join(repo, 'package-lock.json'));
      } catch {
        return undefined;
      }
      return mainLockBytes.toString('utf8');
    },
    get mainPackageJson() {
      const file = join(repo, 'package.json');
      if (!existsSync(file)) return undefined;
      try {
        return readFileSync(file, 'utf8');
      } catch {
        return '';
      }
    },
  });
  if (plan.kind === 'absent') return {};
  if (plan.kind === 'none') return { note: '# dependencies: package.json without package-lock.json; nothing prepared' };
  if (plan.kind === 'committed')
    return { note: '# dependencies: node_modules is committed at this commit; left as is' };
  let reason = plan.reason;
  if (plan.kind === 'copy' && mainLockBytes) {
    try {
      const sourceRoot = realpathSync(mainModules);
      copyDependencies(sourceRoot, targetModules, sourceRoot, targetModules);
      return {
        external: true,
        copiedLockSha256: createHash('sha256').update(mainLockBytes).digest('hex'),
        note: '# dependencies: copied node_modules from the main checkout (package-lock.json identical)',
      };
    } catch (error) {
      rmSync(targetModules, { recursive: true, force: true });
      reason = `copying node_modules failed: ${(error as Error).message}`;
    }
  }
  const started = Date.now();
  const result = executor.run(INSTALL_COMMAND, path, {}, timeoutMs);
  const seconds = Math.round((Date.now() - started) / 1000);
  const status = `exit ${result.exitCode}${result.timedOut ? ' (timed out)' : ''}`;
  return {
    external: true,
    note: `# dependencies: ${INSTALL_COMMAND} (${reason}) ${status} in ${seconds}s\n${result.output.trimEnd()}\n# end of dependency install`,
  };
}

/** Removes only the link itself; a real directory is never touched, so the linked target survives. */
export function removeLink(link: string): void {
  let stats;
  try {
    stats = lstatSync(link);
  } catch {
    return;
  }
  if (!stats.isSymbolicLink()) return;
  try {
    unlinkSync(link);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EPERM' && code !== 'EISDIR') throw error;
    rmdirSync(link);
  }
}

/** A fresh detached Git worktree at exactly the requested commit, outside the managed repo. */
export class GitWorktreeFactory implements WorkspaceFactory {
  private readonly executor: CommandExecutor;
  private readonly installTimeoutMs: number;

  constructor(options: WorktreeOptions = {}) {
    this.executor = options.executor ?? new ShellExecutor();
    this.installTimeoutMs = options.installTimeoutMs ?? DEFAULT_INSTALL_TIMEOUT_MS;
  }

  checkout(repoPath: string, commit: string, preparation?: DependencyPreparation): Workspace {
    const repo = assertGitRoot(repoPath);
    const full = execFileSync(
      'git',
      ['--no-replace-objects', '-C', repo, 'rev-parse', '--verify', `${commit}^{commit}`],
      {
        encoding: 'utf8',
      },
    ).trim();
    const path = mkdtempSync(join(tmpdir(), 'apos-gate-'));
    execFileSync('git', ['--no-replace-objects', '-C', repo, 'worktree', 'add', '--detach', '--force', path, full], {
      stdio: 'ignore',
    });
    const head = execFileSync('git', ['--no-replace-objects', '-C', path, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
    const dispose = () => {
      try {
        execFileSync('git', ['--no-replace-objects', '-C', repo, 'worktree', 'remove', '--force', path], {
          stdio: 'ignore',
        });
      } catch {
        /* finished below */
      }
      // Seen on Windows after `npm ci` with workspaces: git exits 0 but leaves the workspace junctions behind.
      if (existsSync(path)) {
        rmSync(path, { recursive: true, force: true });
        execFileSync('git', ['--no-replace-objects', '-C', repo, 'worktree', 'prune'], { stdio: 'ignore' });
      }
    };
    if (head !== full) {
      dispose();
      throw new Error(`Gate workspace is at ${head}, expected ${full}`);
    }
    try {
      const prepared: Preparation = preparation
        ? preparePnpm(path, preparation, this.executor, this.installTimeoutMs)
        : prepareDependencies(repo, path, this.executor, this.installTimeoutMs);
      const lock = prepared.copiedLockSha256;
      let dependencies: { value: string | undefined } | undefined;
      return {
        path,
        preparation: prepared.note,
        ...(prepared.failure ? { preparationFailure: prepared.failure } : {}),
        externalPreparation: prepared.external,
        dispose,
        ...(lock && {
          dependencies: () =>
            (dependencies ??= { value: copiedDependencies(path, join(path, 'node_modules'), lock) }).value,
        }),
      };
    } catch (error) {
      dispose();
      throw error;
    }
  }
}
