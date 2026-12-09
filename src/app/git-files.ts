import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { assertGitRoot } from '../store/project-history.js';
import { sourceDigest } from '../domain/gate.js';
import { decodeGitPaths } from './git-paths.js';

/** The bytes of `path` as committed at `commit`, or undefined when the commit has no such file. */
export function fileAt(repo: string, commit: string, path: string): Buffer | undefined {
  try {
    return execFileSync('git', ['--no-replace-objects', '-C', assertGitRoot(repo), 'show', `${commit}:${path}`], {
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch {
    return undefined;
  }
}

/** sha256 of the bytes as committed, so a rewritten line ending or space shows. */
export const sha256Of = (content: Buffer): string => createHash('sha256').update(content).digest('hex');

/** First parent of the exact commit, without Git's optional replacement-object view. */
export function firstParent(repo: string, commit: string): string {
  return execFileSync('git', ['--no-replace-objects', '-C', assertGitRoot(repo), 'rev-parse', `${commit}^1`], {
    encoding: 'utf8',
  }).trim();
}

/** Every file of the commit's tree, repo-relative with forward slashes. */
export function filesAt(repo: string, commit: string): string[] {
  return decodeGitPaths(
    execFileSync(
      'git',
      ['--no-replace-objects', '-C', assertGitRoot(repo), 'ls-tree', '-r', '--name-only', '-z', commit],
      {
        maxBuffer: 256 * 1024 * 1024,
      },
    ),
  );
}

/** Every file each commit of `from..to` changed (a merge: what it changed beyond its parents), so a change a later commit puts back is still seen. */
export function filesByCommit(repo: string, from: string, to: string): { commit: string; files: string[] }[] {
  const root = assertGitRoot(repo);
  const commits = execFileSync('git', ['--no-replace-objects', '-C', root, 'log', '--format=%H', `${from}..${to}`], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  })
    .split('\n')
    .filter(Boolean);
  return commits.map(commit => ({
    commit,
    // Combined diff retains only files changed against every parent of a merge, as before.
    files: decodeGitPaths(
      execFileSync(
        'git',
        [
          '--no-replace-objects',
          '-C',
          root,
          'diff-tree',
          '-c',
          '--root',
          '--no-commit-id',
          '--no-renames',
          '--name-only',
          '-r',
          '-z',
          commit,
        ],
        {
          maxBuffer: 256 * 1024 * 1024,
        },
      ),
    ),
  }));
}

/** sha256 of the committed source snapshot, or undefined when none is committed. */
export function committedSourceDigest(repoPath: string, goalId: string): string | undefined {
  try {
    const text = execFileSync(
      'git',
      ['--no-replace-objects', '-C', assertGitRoot(repoPath), 'show', `HEAD:.apos/goals/${goalId}/source.md`],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    return sourceDigest(text);
  } catch {
    return undefined;
  }
}
