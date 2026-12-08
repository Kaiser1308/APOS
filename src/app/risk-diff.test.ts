import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { GitCommitInspector } from './integration.js';
import { collectRiskDiff } from './risk-diff.js';
import { spec } from '../domain/fixtures.test-support.js';
import type { GoalState } from '../domain/transitions.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'apos-risk-diff-'));
  dirs.push(dir);
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q');
  git('config', 'user.email', 'risk@example.test');
  git('config', 'user.name', 'Risk Test');
  const put = (path: string, contents: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), contents);
  };
  const commit = () => {
    git('add', '-A');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, put, commit };
}
// Windows cannot name a file with a control character; there the path keeps only the doubled whitespace.
const WHITESPACE_PATH = process.platform === 'win32' ? 'auth/White  file' : 'auth/White \nfile';
const snapshot = (): GoalState => ({ spec, status: 'executing', selected: true, reviews: [] });

it('collects rename edges, deleted and exact whitespace paths with unique pairs', () => {
  const p = repo();
  p.put('auth/old', 'old');
  p.put('delete me', 'delete');
  const base = p.commit();
  renameSync(join(p.dir, 'auth/old'), join(p.dir, 'auth/new'));
  rmSync(join(p.dir, 'delete me'));
  p.put(WHITESPACE_PATH, 'new');
  const head = p.commit();
  const inspector = new GitCommitInspector();
  const files = vi.spyOn(inspector, 'files');
  const result = collectRiskDiff({
    repo: p.dir,
    inspector,
    state: snapshot(),
    phase: 'submit',
    head,
    planBase: base,
    effectiveBase: base,
  });
  expect(result.problems).toEqual([]);
  expect(result.pairs).toEqual([{ base, head }]);
  expect(files).toHaveBeenCalledTimes(1);
  expect(result.paths).toEqual([WHITESPACE_PATH, 'auth/new', 'auth/old', 'delete me'].sort());
});

it('unions post-merge plan, verified and target parent diffs', () => {
  const p = repo();
  p.put('common', 'base');
  const plan = p.commit();
  p.put('verified-only', 'v');
  const verified = p.commit();
  p.put('parent-only', 'p');
  const parent = p.commit();
  p.put('merge-only', 'm');
  const head = p.commit();
  const result = collectRiskDiff({
    repo: p.dir,
    inspector: new GitCommitInspector(),
    state: snapshot(),
    phase: 'post-merge',
    head,
    planBase: plan,
    verified,
    targetParent: parent,
  });
  expect(result.problems).toEqual([]);
  expect(result.paths).toEqual(['merge-only', 'parent-only', 'verified-only']);
  expect(result.pairs).toHaveLength(3);
});

it('fails closed on missing, invalid and unreadable refs and ambiguous paths', () => {
  const p = repo();
  p.put('file', 'x');
  const head = p.commit();
  const inspector = new GitCommitInspector();
  const common = { repo: p.dir, inspector, state: snapshot(), phase: 'integrate' as const, head };
  expect(collectRiskDiff({ ...common, planBase: undefined }).problems[0]?.kind).toBe('missing-ref');
  expect(collectRiskDiff({ ...common, planBase: 'no' }).problems[0]?.kind).toBe('invalid-ref');
  expect(collectRiskDiff({ ...common, planBase: 'a'.repeat(40) }).problems[0]?.kind).toBe('missing-commit');
  vi.spyOn(inspector, 'files').mockImplementation(() => {
    throw new Error('bad UTF-8');
  });
  expect(collectRiskDiff({ ...common, planBase: head }).problems[0]?.kind).toBe('diff-unreadable');
  vi.mocked(inspector.files).mockReturnValue(['bad\\path']);
  expect(collectRiskDiff({ ...common, planBase: head }).problems[0]?.kind).toBe('invalid-path');
});

it('excludes a locked map only if its blob and mode match the supplied snapshot', () => {
  const p = repo();
  p.put('file', 'base');
  const base = p.commit();
  const path = '.apos/goals/GOAL-001/tests.json';
  p.put(path, '[]');
  const locked = p.commit();
  const state = { ...snapshot(), testLock: { commit: locked, files: {}, asserts: {}, map: [], by: 'tester' } };
  const input = { repo: p.dir, inspector: new GitCommitInspector(), state, phase: 'close' as const, planBase: base };
  expect(collectRiskDiff({ ...input, head: locked }).excluded).toEqual([path]);
  p.git('update-index', '--chmod=+x', path);
  p.git('commit', '-qm', 'mode');
  const head = p.git('rev-parse', 'HEAD');
  const result = collectRiskDiff({ ...input, head });
  expect(result.excluded).toEqual([]);
  expect(result.paths).toContain(path);
});

it('only excludes an exact published milestone from the provided snapshot', () => {
  const p = repo();
  p.put('file', 'base');
  const base = p.commit();
  const path = '.apos/goals/GOAL-001/spec.md';
  const content = 'published';
  p.put(path, content);
  const published = p.commit();
  const hash = createHash('sha256').update(content).digest('hex');
  const state = { ...snapshot(), publishedDocuments: [{ commit: published, files: { [path]: hash } }] };
  const input = {
    repo: p.dir,
    inspector: new GitCommitInspector(),
    state,
    phase: 'integrate' as const,
    planBase: base,
  };
  const exact = collectRiskDiff({ ...input, head: published });
  expect(exact.paths).toContain(path);
  expect(exact.excluded).toEqual([path]);
  p.put(path, 'changed');
  const changed = p.commit();
  expect(collectRiskDiff({ ...input, head: changed }).excluded).toEqual([]);
  expect(collectRiskDiff({ ...input, head: published, state: snapshot() }).excluded).toEqual([]);
});

it('uses the effective base only for submit and fails closed when it is absent', () => {
  const p = repo();
  p.put('first', '1');
  const plan = p.commit();
  p.put('second', '2');
  const effective = p.commit();
  p.put('third', '3');
  const head = p.commit();
  const common = {
    repo: p.dir,
    inspector: new GitCommitInspector(),
    state: snapshot(),
    head,
    planBase: plan,
    effectiveBase: effective,
  };
  expect(collectRiskDiff({ ...common, phase: 'submit' }).pairs).toHaveLength(2);
  expect(collectRiskDiff({ ...common, phase: 'integrate' }).pairs).toEqual([{ base: plan, head }]);
  expect(collectRiskDiff({ ...common, phase: 'close' }).pairs).toEqual([{ base: plan, head }]);
  expect(collectRiskDiff({ ...common, phase: 'submit', effectiveBase: undefined }).problems[0]?.kind).toBe(
    'missing-ref',
  );
  expect(collectRiskDiff({ ...common, phase: 'post-merge', verified: effective }).problems[0]?.kind).toBe(
    'missing-ref',
  );
});
