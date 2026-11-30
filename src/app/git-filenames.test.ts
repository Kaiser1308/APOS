import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { GitCommitInspector } from './integration.js';
import { filesByCommit } from './git-files.js';
import { scopeCheck } from '../domain/assurance.js';
import { decodeGitPaths } from './git-paths.js';

it('keeps unusual filenames intact in Git diff and history', () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-git-names-'));
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
    git('init', '-q');
    git('config', 'user.email', 'fixture@example.test');
    git('config', 'user.name', 'Fixture');
    writeFileSync(join(dir, 'base'), 'base');
    git('add', '.');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    const inspector = new GitCommitInspector();
    expect(inspector.files(dir, base)).toEqual(['base']);
    expect(inspector.files(dir, base, base)).toEqual([]);
    const names =
      process.platform === 'win32' ? ['đổi tên.ts'] : ['đổi tên.ts', 'quote"name', 'line\nbreak', '@@prefix'];
    for (const name of names) writeFileSync(join(dir, name), 'x');
    git('add', '.');
    git('commit', '-qm', 'names');
    const head = git('rev-parse', 'HEAD');
    expect(inspector.files(dir, head, base).sort()).toEqual([...names].sort());
    git('config', 'core.quotePath', 'false');
    expect(inspector.files(dir, head, base).sort()).toEqual([...names].sort());
    expect(
      scopeCheck({ changed: inspector.files(dir, head, base), paths: ['base'], needsHuman: [], lockedFiles: [] })
        .status,
    ).toBe('fail');
    expect(filesByCommit(dir, base, head)).toEqual([{ commit: head, files: expect.arrayContaining(names) }]);
    expect(filesByCommit(dir, base, head)[0]?.files).toHaveLength(names.length);
    git('revert', '--no-edit', head);
    const reverted = git('rev-parse', 'HEAD');
    expect(inspector.files(dir, reverted, base)).toEqual([]);
    expect(filesByCommit(dir, base, reverted)).toEqual([
      { commit: reverted, files: expect.arrayContaining(names) },
      { commit: head, files: expect.arrayContaining(names) },
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('refuses undecodable paths instead of replacing bytes and preserves an initial BOM', () => {
  expect(() => decodeGitPaths(Buffer.from([0xff, 0]))).toThrow();
  expect(decodeGitPaths(Buffer.from('\ufeffname\0'))).toEqual(['\ufeffname']);
});

it('keeps merge commits separate from the changes on their branches', () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-git-merge-'));
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
    git('init', '-q');
    git('config', 'user.email', 'fixture@example.test');
    git('config', 'user.name', 'Fixture');
    writeFileSync(join(dir, 'base'), 'x');
    git('add', '.');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    const initialBranch = git('branch', '--show-current');
    git('checkout', '-qb', 'side');
    writeFileSync(join(dir, 'side file'), 'x');
    git('add', '.');
    git('commit', '-qm', 'side');
    const side = git('rev-parse', 'HEAD');
    git('checkout', '-q', initialBranch);
    writeFileSync(join(dir, 'main file'), 'x');
    git('add', '.');
    git('commit', '-qm', 'main');
    const main = git('rev-parse', 'HEAD');
    git('merge', '--no-ff', '-qm', 'merge', 'side');
    const merge = git('rev-parse', 'HEAD');
    const history = filesByCommit(dir, base, merge);
    expect(history.find(item => item.commit === merge)?.files).toEqual([]);
    expect(history.find(item => item.commit === side)?.files).toEqual(['side file']);
    expect(history.find(item => item.commit === main)?.files).toEqual(['main file']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('records a conflict resolution that differs from both parents under the merge commit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-git-resolution-'));
  try {
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    git('init', '-q');
    git('config', 'user.email', 'fixture@example.test');
    git('config', 'user.name', 'Fixture');
    git('config', 'core.quotePath', 'false');
    const name = 'hòa giải, report.txt';
    writeFileSync(join(dir, name), 'base\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD');
    const initialBranch = git('branch', '--show-current');
    git('checkout', '-qb', 'side');
    writeFileSync(join(dir, name), 'side\n');
    git('add', '.');
    git('commit', '-qm', 'side');
    const side = git('rev-parse', 'HEAD');
    git('checkout', '-q', initialBranch);
    writeFileSync(join(dir, name), 'main\n');
    git('add', '.');
    git('commit', '-qm', 'main');
    const main = git('rev-parse', 'HEAD');
    expect(() => git('merge', '--no-ff', '--no-commit', 'side')).toThrow();
    expect(git('diff', '--name-only', '--diff-filter=U')).toBe(name);
    writeFileSync(join(dir, name), 'a third resolution\n');
    git('add', name);
    git('commit', '-qm', 'resolve merge');
    const merge = git('rev-parse', 'HEAD');
    const history = filesByCommit(dir, base, merge);
    expect(history.find(item => item.commit === merge)?.files).toEqual([name]);
    expect(history.find(item => item.commit === side)?.files).toEqual([name]);
    expect(history.find(item => item.commit === main)?.files).toEqual([name]);
    const legacy = git('log', '-c', '--no-renames', '--name-only', '--format=@@%H', `${base}..${merge}`);
    expect(legacy).toContain(`@@${merge}\n\n${name}`);
    const changed = new GitCommitInspector().files(dir, merge, main);
    expect(changed).toEqual([name]);
    expect(scopeCheck({ changed, paths: ['elsewhere/**'], needsHuman: [], lockedFiles: [] }).status).toBe('fail');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
