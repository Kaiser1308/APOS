import { afterEach, describe, expect, it } from 'vitest';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { assertGitRoot, commitGoalDocuments, withLock } from './project-history.js';
import { EventLog, controllerHome } from './event-log.js';
import { spec } from '../domain/fixtures.test-support.js';
import { UserError } from '../domain/errors.js';

const dirs: string[] = [];
const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
const repo = () => {
  const dir = temp('apos-history-');
  execFileSync('git', ['init', '-q', dir]);
  execFileSync('git', ['-C', dir, 'config', 'user.name', 'APOS Test']);
  execFileSync('git', ['-C', dir, 'config', 'user.email', 'apos-test@example.invalid']);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
const event = (id: string, type: 'goal-drafted' | 'goal-approved' = 'goal-drafted') => ({
  id,
  goalId: spec.id,
  type,
  data: type === 'goal-drafted' ? spec : undefined,
  at: '2026-11-07T00:00:00.000Z',
});

describe('goal documents in the managed repo', () => {
  it('accepts an alias of the Git root but rejects an alias of a subdirectory', () => {
    const dir = repo();
    const parent = temp('apos-root-alias-');
    const alias = join(parent, 'alias');
    symlinkSync(dir, alias, 'junction');
    mkdirSync(join(dir, 'nested'));
    expect(assertGitRoot(alias)).toBe(alias);
    const homeRoot = temp('apos-alias-home-');
    expect(controllerHome(assertGitRoot(alias), homeRoot)).toBe(controllerHome(assertGitRoot(dir), homeRoot));
    expect(() => assertGitRoot(join(alias, 'nested'))).toThrow(/Git project root/);
  });
  it('recognizes worktree and submodule roots while rejecting their nested directories', () => {
    const dir = repo();
    execFileSync('git', ['-C', dir, 'commit', '--allow-empty', '-qm', 'initial']);
    const worktree = join(temp('apos-worktree-'), 'tree');
    execFileSync('git', ['-C', dir, 'worktree', 'add', '-q', '-b', 'other', worktree]);
    const submodule = join(dir, 'module');
    const source = repo();
    execFileSync('git', ['-C', source, 'commit', '--allow-empty', '-qm', 'initial']);
    execFileSync('git', ['-C', dir, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', source, 'module']);
    for (const root of [worktree, submodule]) {
      mkdirSync(join(root, 'nested'));
      expect(assertGitRoot(root)).toBe(root);
      expect(() => assertGitRoot(join(root, 'nested'))).toThrow(/Git project root/);
    }
  });
  it.skipIf(process.platform !== 'win32')('uses one root and controller home for Windows path spellings', () => {
    const dir = repo();
    const short = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:APOS_TEST_ROOT).ShortPath',
      ],
      { encoding: 'utf8', env: { ...process.env, APOS_TEST_ROOT: dir } },
    ).trim();
    const caseVariant = dir.toUpperCase();
    const homeRoot = temp('apos-windows-home-');
    for (const alias of [short, caseVariant]) {
      expect(realpathSync.native(alias)).toBe(realpathSync.native(dir));
      expect(assertGitRoot(alias)).toBe(alias);
      expect(controllerHome(alias, homeRoot)).toBe(controllerHome(dir, homeRoot));
    }
  });
  it('commits only its own documents, leaving the user staged and dirty files alone', () => {
    const dir = repo();
    writeFileSync(join(dir, 'user.txt'), 'personal work');
    execFileSync('git', ['-C', dir, 'add', 'user.txt']);
    const commit = commitGoalDocuments(dir, spec.id, [{ path: 'goal.md', content: '# QR check-in\n' }], 'apos: test');
    expect(commit).toMatch(/^[0-9a-f]{40}$/);
    expect(
      execFileSync('git', ['-C', dir, 'show', '--pretty=format:', '--name-only', 'HEAD'], { encoding: 'utf8' }),
    ).not.toContain('user.txt');
    expect(execFileSync('git', ['-C', dir, 'diff', '--cached', '--name-only'], { encoding: 'utf8' })).toContain(
      'user.txt',
    );
    expect(
      commitGoalDocuments(dir, spec.id, [{ path: 'goal.md', content: '# QR check-in\n' }], 'apos: same'),
    ).toBeUndefined();
  });
  it('rejects a non-Git project and paths outside the Goal folder', () => {
    expect(() => commitGoalDocuments(temp('apos-nongit-'), spec.id, [], 'x')).toThrow(/Git/);
    expect(() => commitGoalDocuments(repo(), spec.id, [{ path: '../escape.md', content: 'x' }], 'x')).toThrow(
      /Invalid document path/,
    );
  });
  it('recovers a stale lock left by a dead process', () => {
    const dir = temp('apos-lock-');
    const lock = join(dir, '.apos.lock');
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: 99999999, token: 'dead' }));
    utimesSync(lock, new Date(0), new Date(0));
    expect(withLock(dir, () => 'ran')).toBe('ran');
    expect(existsSync(lock)).toBe(false);
  });
});

describe('controller event log', () => {
  it('lives outside the managed repo and is keyed by the repo path', () => {
    const dir = repo();
    const home = controllerHome(dir, temp('apos-root-'));
    expect(home.toLowerCase().startsWith(dir.toLowerCase())).toBe(false);
    expect(controllerHome(dir, join(home, '..', '..'))).toBe(home);
  });
  it('separates case-distinct directories and resolves symlink aliases', () => {
    const parent = temp('apos-case-');
    const upper = join(parent, 'App');
    const lower = join(parent, 'app');
    const root = join(parent, 'controller');
    mkdirSync(upper);
    if (existsSync(lower)) {
      expect(controllerHome(upper, root)).toBe(controllerHome(lower, root));
    } else {
      mkdirSync(lower);
      expect(statSync(upper).ino).not.toBe(statSync(lower).ino);
      expect(controllerHome(upper, root)).not.toBe(controllerHome(lower, root));
    }
    const alias = join(parent, 'alias');
    symlinkSync(upper, alias, 'junction');
    expect(controllerHome(alias, root)).toBe(controllerHome(upper, root));
  });
  it('fails closed when a legacy home may contain either repository state', () => {
    const parent = temp('apos-legacy-');
    const upper = join(parent, 'App');
    const root = join(parent, 'controller');
    mkdirSync(upper);
    const oldHome = join(
      root,
      'projects',
      `app-${createHash('sha256').update(upper.toLowerCase()).digest('hex').slice(0, 12)}`,
    );
    mkdirSync(oldHome, { recursive: true });
    writeFileSync(join(oldHome, 'state'), 'original');
    expect(() => controllerHome(upper, root)).toThrow(UserError);
    expect(() => controllerHome(upper, root)).toThrow(/legacy/i);
    expect(readFileSync(join(oldHome, 'state'), 'utf8')).toBe('original');
  });
  it('detects a legacy home made through the supplied symlink without writing either home', () => {
    const parent = temp('apos-legacy-link-');
    const target = join(parent, 'target');
    const alias = join(parent, 'alias');
    const root = join(parent, 'controller');
    mkdirSync(target);
    symlinkSync(target, alias, 'junction');
    const oldHome = join(
      root,
      'projects',
      `alias-${createHash('sha256').update(alias.toLowerCase()).digest('hex').slice(0, 12)}`,
    );
    mkdirSync(oldHome, { recursive: true });
    expect(() => controllerHome(alias, root)).toThrow(/legacy/i);
    expect(existsSync(oldHome)).toBe(true);
    expect(existsSync(controllerHome(target, root))).toBe(false);
  });
  it('returns the same path for repeated calls without creating state', () => {
    const dir = repo();
    const root = temp('apos-concurrent-');
    const paths = Array.from({ length: 20 }, () => controllerHome(dir, root));
    expect(new Set(paths).size).toBe(1);
    expect(existsSync(paths[0])).toBe(false);
  });
  it('appends hash-chained events and reads them back in order', () => {
    const log = new EventLog(temp('apos-log-'));
    log.append(event('EV-1'));
    log.append(event('EV-2', 'goal-approved'));
    expect(log.read(spec.id).map(item => item.id)).toEqual(['EV-1', 'EV-2']);
    expect(log.goals()).toEqual([spec.id]);
  });
  it('drops a torn final line left by a crash mid-write and keeps appending', () => {
    const dir = temp('apos-log-');
    const log = new EventLog(dir);
    log.append(event('EV-1'));
    appendFileSync(join(dir, 'events', `${spec.id}.jsonl`), '{"event":{"id":"EV-2"');
    expect(log.read(spec.id).map(item => item.id)).toEqual(['EV-1']);
    log.append(event('EV-2', 'goal-approved'));
    expect(log.read(spec.id).map(item => item.id)).toEqual(['EV-1', 'EV-2']);
  });
  it('reports an edited or forged event instead of trusting it', () => {
    const dir = temp('apos-log-');
    const log = new EventLog(dir);
    log.append(event('EV-1'));
    log.append(event('EV-2', 'goal-approved'));
    const path = join(dir, 'events', `${spec.id}.jsonl`);
    const [first, second] = readFileSync(path, 'utf8').trim().split('\n');
    writeFileSync(path, `${first}\n${second.replace('goal-approved', 'goal-selected')}\n`);
    expect(() => log.read(spec.id)).toThrow(/modified at line 2/);
    const forged = JSON.stringify({
      event: event('EV-3', 'goal-approved'),
      prev: 'f'.repeat(64),
      hash: 'f'.repeat(64),
    });
    writeFileSync(path, `${first}\n${forged}\n`);
    expect(() => log.read(spec.id)).toThrow(/modified at line 2/);
  });
});
