import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { UserError } from '../domain/errors.js';

/** Written next to the built bin by `scripts/finish-build.mjs` (`npm run build`, `npm pack`). */
export const BUILD_INFO = 'build-info.json';

const buildRecordSchema = z.object({
  commit: z
    .string()
    .regex(/^[0-9a-f]{40,64}$/)
    .nullable(),
  builtAt: z.string(),
});
export type BuildRecord = z.infer<typeof buildRecordSchema>;

export type BuildIdentity = {
  version: string;
  /** Undefined when this code was not built by `npm run build` (run from `src/` by tests, or a bare `tsc`). */
  record?: BuildRecord;
  /** Set when the build runs from a Git checkout whose HEAD changed the code since the commit it was built from. */
  stale?: { root: string; head: string };
};

export function parseBuildRecord(value: unknown): BuildRecord {
  return buildRecordSchema.parse(value);
}

/**
 * The record of the build in `dist`, or undefined. A bare `tsc` (the tests run one) rewrites the code but not the
 * record, so a record older than the bin describes some earlier build and is not trusted.
 */
export function readBuildRecord(dist: string): BuildRecord | undefined {
  const file = join(dist, BUILD_INFO);
  try {
    if (statSync(join(dist, 'cli.js')).mtimeMs > statSync(file).mtimeMs) return undefined;
    return parseBuildRecord(JSON.parse(readFileSync(file, 'utf8')) as unknown);
  } catch {
    return undefined;
  }
}

/** The Git directory of `root` itself (a folder, or the `gitdir:` file of a worktree); never one of a parent. */
function gitDirOf(root: string): string | undefined {
  const dotGit = join(root, '.git');
  try {
    if (statSync(dotGit).isDirectory()) return dotGit;
    const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(dotGit, 'utf8'))?.[1];
    return pointer ? resolve(root, pointer) : undefined;
  } catch {
    return undefined;
  }
}

/** HEAD from the files Git keeps, without starting Git: a detached commit, a loose ref, or a packed one. */
function headFromFiles(dir: string): string | undefined {
  const head = readFileSync(join(dir, 'HEAD'), 'utf8').trim();
  if (/^[0-9a-f]{40,64}$/.test(head)) return head;
  const ref = /^ref:\s*(\S+)$/.exec(head)?.[1];
  if (!ref) return undefined;
  const commonFile = join(dir, 'commondir');
  const common = existsSync(commonFile) ? resolve(dir, readFileSync(commonFile, 'utf8').trim()) : dir;
  for (const base of [dir, common]) {
    const loose = join(base, ref);
    if (existsSync(loose)) return readFileSync(loose, 'utf8').trim();
  }
  const packed = join(common, 'packed-refs');
  if (!existsSync(packed)) return undefined;
  for (const line of readFileSync(packed, 'utf8').split('\n')) {
    const [sha, name] = line.trim().split(' ');
    if (name === ref && sha && /^[0-9a-f]{40,64}$/.test(sha)) return sha;
  }
  return undefined;
}

/**
 * The commit the checkout at `root` is on, or undefined when `root` is not a Git checkout (an installed package).
 * Git is started only when its files cannot be read directly.
 */
export function checkoutHead(root: string): string | undefined {
  const dir = gitDirOf(root);
  if (!dir) return undefined;
  try {
    const head = headFromFiles(dir);
    if (head) return head;
  } catch {
    // fall through to Git
  }
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return undefined;
  }
}

/**
 * What a build is made from, and what it ships: a commit that changes none of these (a docs commit, or the milestone
 * commits APOS itself makes when it manages the checkout it was built from) leaves the build current.
 */
export const BUILD_INPUTS = [
  'src',
  'package.json',
  'package-lock.json',
  'tsconfig*.json',
  'scripts/finish-build.mjs',
  'scripts/go-junit',
  'skills',
  'catalog',
];

/**
 * Whether the build inputs differ between the built commit and HEAD. Runs Git, but only once HEAD has moved past the
 * built commit; a built commit the checkout no longer has counts as different.
 */
export function buildInputsChanged(root: string, built: string, head: string): boolean {
  try {
    execFileSync('git', ['-C', root, 'diff', '--quiet', built, head, '--', ...BUILD_INPUTS], {
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    return false;
  } catch {
    return true;
  }
}

/** The identity of the build in `dist`, whose package root (where a checkout's `.git` would be) is its parent. */
export function buildIdentity(version: string, dist: string): BuildIdentity {
  const record = readBuildRecord(dist);
  if (!record?.commit) return { version, ...(record ? { record } : {}) };
  const root = resolve(dist, '..');
  const head = checkoutHead(root);
  const stale = !!head && head !== record.commit && buildInputsChanged(root, record.commit, head);
  return { version, record, ...(stale && head ? { stale: { root, head } } : {}) };
}

/** What `apos --version` prints. */
export function describeBuild(identity: BuildIdentity): string {
  const { version, record } = identity;
  if (!record) return `${version} (build not recorded)`;
  return `${version} (commit ${record.commit?.slice(0, 12) ?? 'unknown'}, built ${record.builtAt})`;
}

/** The warning a stale build prints on every command; undefined when the build matches its checkout. */
export function staleBuildWarning(identity: BuildIdentity): string | undefined {
  const { stale, record } = identity;
  if (!stale || !record?.commit) return undefined;
  return `This apos build is from commit ${record.commit.slice(0, 12)} but its checkout ${stale.root} is at ${stale.head.slice(0, 12)}, which changes the code it is built from (src, package files, skills or catalog): rebuild with \`npm run build\` there`;
}

/** Refuses an event write from a stale build: replaying a newer log with older code loses what it does not know. */
export function assertBuildWritable(identity: BuildIdentity): void {
  const warning = staleBuildWarning(identity);
  if (warning) throw new UserError(`Rebuild first: commands that write events are refused. ${warning}`);
}
