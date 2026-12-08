import { afterEach, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../cli.js';
import type { CliContext } from './context.js';
import { gateLease } from './gate-lease.js';
import { buildProgram } from '../cli-app.js';
import { spec, sourceText } from '../domain/fixtures.test-support.js';
import {
  BUILD_INFO,
  buildIdentity,
  checkoutHead,
  describeBuild,
  readBuildRecord,
  staleBuildWarning,
  type BuildIdentity,
} from './build-identity.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd, encoding: 'utf8' },
  ).trim();
const commit = (cwd: string, message: string) => {
  git(cwd, 'commit', '-q', '--allow-empty', '-m', message);
  return git(cwd, 'rev-parse', 'HEAD');
};
/** A package root with a built `dist/` whose record says it was built from `built`. */
const built = (root: string, built: string | null) => {
  const dist = join(root, 'dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, 'cli.js'), '');
  const past = new Date(Date.now() - 60_000);
  utimesSync(join(dist, 'cli.js'), past, past);
  writeFileSync(join(dist, BUILD_INFO), JSON.stringify({ commit: built, builtAt: '2026-12-01T00:00:00.000Z' }));
  return dist;
};

it('reads HEAD from a branch, a packed ref, a detached HEAD and a worktree without starting Git', () => {
  const root = temp('apos-build-head-');
  git(root, 'init', '-q');
  const first = commit(root, 'first');
  expect(checkoutHead(root)).toBe(first);
  git(root, 'pack-refs', '--all');
  expect(checkoutHead(root)).toBe(first);
  const second = commit(root, 'second');
  git(root, 'checkout', '-q', '--detach', first);
  expect(checkoutHead(root)).toBe(first);
  const worktree = join(temp('apos-build-wt-'), 'wt');
  git(root, 'worktree', 'add', '-q', worktree, second);
  expect(existsSync(join(worktree, '.git'))).toBe(true);
  expect(checkoutHead(worktree)).toBe(second);
  git(worktree, 'checkout', '-q', '-b', 'topic');
  expect(checkoutHead(worktree)).toBe(second);
});

it('flags a build only once its checkout changes the code it was built from', () => {
  const root = temp('apos-build-stale-');
  git(root, 'init', '-q');
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src', 'cli.ts'), 'one\n');
  git(root, 'add', '.');
  const first = commit(root, 'first');
  const dist = built(root, first);
  expect(buildIdentity('1.2.3', dist).stale).toBeUndefined();
  expect(describeBuild(buildIdentity('1.2.3', dist))).toBe(
    `1.2.3 (commit ${first.slice(0, 12)}, built 2026-12-01T00:00:00.000Z)`,
  );
  // Docs and the milestone commits APOS makes in a project it manages (.apos/) do not change the build.
  mkdirSync(join(root, 'docs'));
  mkdirSync(join(root, '.apos', 'goals', 'GOAL-1'), { recursive: true });
  writeFileSync(join(root, 'docs', 'guide.md'), 'guide\n');
  writeFileSync(join(root, '.apos', 'goals', 'GOAL-1', 'goal.md'), 'goal\n');
  git(root, 'add', '.');
  commit(root, 'apos: GOAL-1 documents');
  expect(buildIdentity('1.2.3', dist).stale).toBeUndefined();
  // A change to the code is.
  writeFileSync(join(root, 'src', 'cli.ts'), 'two\n');
  git(root, 'add', '.');
  const third = commit(root, 'change the code');
  const stale = buildIdentity('1.2.3', dist);
  expect(stale.stale).toEqual({ root, head: third });
  expect(staleBuildWarning(stale)).toMatch(/which changes the code it is built from .*rebuild with `npm run build`/);
  // So is a built commit the checkout does not have.
  expect(buildIdentity('1.2.3', built(root, 'f'.repeat(40))).stale).toEqual({ root, head: third });
});

it('leaves an installed package alone, even inside the Git project that installed it', () => {
  const project = temp('apos-build-installed-');
  git(project, 'init', '-q');
  commit(project, 'project');
  const dist = built(join(project, 'node_modules', 'apos'), 'a'.repeat(40));
  const identity = buildIdentity('1.2.3', dist);
  expect(identity.stale).toBeUndefined();
  expect(describeBuild(identity)).toMatch(/^1\.2\.3 \(commit aaaaaaaaaaaa, built /);
  // A tarball built outside a checkout has no commit to compare.
  expect(buildIdentity('1.2.3', built(temp('apos-build-tarball-'), null)).stale).toBeUndefined();
});

it('does not trust a record older than the code next to it (a bare tsc rebuilt dist)', () => {
  const root = temp('apos-build-bare-');
  git(root, 'init', '-q');
  commit(root, 'first');
  const dist = built(root, 'b'.repeat(40));
  expect(readBuildRecord(dist)).toBeDefined();
  writeFileSync(join(dist, 'cli.js'), '// rebuilt by tsc\n');
  utimesSync(join(dist, 'cli.js'), new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
  expect(readBuildRecord(dist)).toBeUndefined();
  expect(buildIdentity('1.2.3', dist)).toEqual({ version: '1.2.3' });
  expect(describeBuild({ version: '1.2.3' })).toBe('1.2.3 (build not recorded)');
  expect(buildIdentity('1.2.3', temp('apos-build-none-'))).toEqual({ version: '1.2.3' });
});

it('prints the build identity, warns when stale and refuses event writes until rebuilt', async () => {
  const dir = temp('apos-build-cli-repo-');
  const home = temp('apos-build-cli-home-');
  git(dir, 'init', '-q');
  const out: string[] = [];
  const err: string[] = [];
  const fresh: BuildIdentity = { version: '1.2.3', record: { commit: 'c'.repeat(40), builtAt: '2026-12-01T00:00Z' } };
  const stale: BuildIdentity = { ...fresh, stale: { root: '/opt/apos', head: 'd'.repeat(40) } };
  const invoke = (build: BuildIdentity, ...args: string[]) =>
    runCli(['--repo', dir, ...args], {
      home,
      build,
      write: line => out.push(line),
      writeError: line => err.push(line),
    });
  const goal = join(dir, 'goal.json');
  const brief = join(dir, 'brief.md');
  writeFileSync(goal, JSON.stringify(Object.fromEntries(Object.entries(spec).filter(([key]) => key !== 'source'))));
  writeFileSync(brief, sourceText);
  await invoke(fresh, 'init', '--no-agents-md');
  expect(err).toEqual([]);

  await expect(invoke(stale, 'goal', 'create', '--file', goal, '--source', brief)).rejects.toThrow(
    /^Rebuild first: commands that write events are refused\. This apos build is from commit cccccccccccc but its checkout \/opt\/apos is at dddddddddddd/,
  );
  expect(err).toEqual([expect.stringMatching(/^Warning: This apos build is from commit cccccccccccc/)]);
  expect(existsSync(join(home, 'events', `${spec.id}.jsonl`))).toBe(false);
  // Reads still work, with the warning.
  await invoke(stale, 'goal', 'list');
  expect(err).toHaveLength(2);

  await invoke(fresh, 'goal', 'create', '--file', goal, '--source', brief);
  expect(existsSync(join(home, 'events', `${spec.id}.jsonl`))).toBe(true);
});

it('shows the build identity on --version', () => {
  const build: BuildIdentity = { version: '1.2.3', record: { commit: 'e'.repeat(40), builtAt: '2026-12-01T00:00Z' } };
  let printed = '';
  const program = buildProgram({ build })
    .exitOverride()
    .configureOutput({ writeOut: text => (printed += text) });
  expect(() => program.parse(['--version'], { from: 'user' })).toThrow();
  expect(printed).toBe(`1.2.3 (commit ${'e'.repeat(12)}, built 2026-12-01T00:00Z)\n`);
});

it('refuses a stale build the gate lease, before any tool runs', async () => {
  const home = temp('apos-build-lease-');
  const build: BuildIdentity = {
    version: '1.2.3',
    record: { commit: 'c'.repeat(40), builtAt: '2026-12-01T00:00Z' },
    stale: { root: '/opt/apos', head: 'd'.repeat(40) },
  };
  const ctx = { options: { build }, home: () => home } as unknown as CliContext;
  let ran = false;
  await expect(
    gateLease(ctx, async () => {
      ran = true;
    }),
  ).rejects.toThrow(/^Rebuild first/);
  expect(ran).toBe(false);
  expect(existsSync(join(home, 'gate.lease'))).toBe(false);
  const fresh = { options: { build: { ...build, stale: undefined } }, home: () => home } as unknown as CliContext;
  await expect(gateLease(fresh, async () => 'done')).resolves.toEqual({ ran: true, value: 'done' });
});
