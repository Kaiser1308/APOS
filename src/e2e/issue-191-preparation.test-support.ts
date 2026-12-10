import { vi } from 'vitest';
import { chmodSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { Command } from 'commander';
import { runCli } from '../cli.js';
import { GateService, GitWorktreeFactory } from '../app/gate-service.js';
import { createContext } from '../cli/context.js';
import { assuranceService } from '../cli/test-lock-wiring.js';
import { ProjectJournal } from '../store/journal.js';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { issue191Snapshots } from './issue-191-snapshots.test-support.js';

const manager = `const fs=require('fs'),path=require('path');const a=process.argv.slice(2);
if(a.length===1&&(a[0]==='--version'||a[0]==='-v')){if(process.env.FIXTURE_TRACE)fs.appendFileSync(process.env.FIXTURE_TRACE,'version '+(process.env.FIXTURE_VERSION||'9.99.0')+'\\n');console.log(process.env.FIXTURE_VERSION||'9.99.0');process.exit(0)}
if(!a.includes('install')||!a.includes('--frozen-lockfile')||!a.includes('--ignore-scripts')){console.error('bad install arguments');process.exit(2)}
if(!fs.existsSync('pnpm-lock.yaml')){console.error('missing frozen pnpm lock');process.exit(22)}
if(process.env.FIXTURE_TRACE)fs.appendFileSync(process.env.FIXTURE_TRACE,'install '+process.cwd()+' argv='+JSON.stringify(a)+'\\n');
const manifest=JSON.parse(fs.readFileSync('package.json','utf8')),specifier=manifest.dependencies?.['fixture-tool'];
if(typeof specifier!=='string'||!fs.readFileSync('pnpm-lock.yaml','utf8').includes('specifier: '+specifier)){console.error('frozen lock does not match manifest fixture-tool specifier');process.exit(45)}
if(process.env.FIXTURE_HANG==='yes')Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);
if(process.env.FIXTURE_FAIL==='yes'){fs.mkdirSync('node_modules',{recursive:true});fs.writeFileSync('node_modules/partial','partial');console.error('registry denied');process.exit(31)}
(async()=>{if(process.env.FIXTURE_REGISTRY){const r=await fetch(process.env.FIXTURE_REGISTRY);if(!r.ok){console.error('registry denied '+r.status);process.exit(31)}}fs.mkdirSync('node_modules',{recursive:true});fs.symlinkSync(process.env.FIXTURE_EXTERNAL||path.resolve('packages/tool'),path.join('node_modules','fixture-tool'),process.platform==='win32'?'junction':'dir');})().catch(e=>{console.error('registry '+e.message);process.exit(32)});`;
/** A failed probe must say that the lock and the manifest disagree, not merely mention frozen mode. */
export function frozenMismatchDiagnostic(result: { error?: string; out: string }): boolean {
  if (!result.error?.trim()) return false;
  const text = `${result.error} ${result.out}`;
  return (
    /pnpm-lock(?:\.yaml)?|lockfile|lock file|frozen lock/i.test(text) &&
    /package\.json|manifest/i.test(text) &&
    /mismatch|does not match|do not match|don't match|not (?:up.to.date|match)|out.of.date|outdated/i.test(text)
  );
}

export async function issue191Fixture(
  declared = true,
  share = true,
  workspace = false,
  fault = false,
  scriptRequired = false,
) {
  const scratch = mkdtempSync(join(tmpdir(), 'apos191-shim-'));
  const script = join(scratch, 'pnpm.cjs');
  const shim = join(scratch, 'pnpm');
  const cmd = join(scratch, 'pnpm.cmd');
  writeFileSync(script, manager);
  writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
  chmodSync(shim, 0o755);
  writeFileSync(cmd, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
  const npmScript = join(scratch, 'npm.cjs');
  writeFileSync(
    npmScript,
    `const fs=require('fs'),p=require('path');if(process.argv[2]==='--version'){console.log('9.99.0');process.exit(0)}if(process.env.FIXTURE_TRACE)fs.appendFileSync(process.env.FIXTURE_TRACE,'npm '+process.cwd()+'\\n');if(process.env.FIXTURE_NPM_FAIL==='yes')process.exit(1);fs.mkdirSync(p.join('node_modules','fixture-tool'),{recursive:true});fs.writeFileSync(p.join('node_modules','fixture-tool','cli.cjs'),"require('../../runner.js')");`,
  );
  writeFileSync(join(scratch, 'npm'), `#!/bin/sh\nexec "${process.execPath}" "${npmScript}" "$@"\n`);
  chmodSync(join(scratch, 'npm'), 0o755);
  writeFileSync(join(scratch, 'npm.cmd'), `@echo off\r\n"${process.execPath}" "${npmScript}" %*\r\n`);
  const priorPath = process.env.PATH;
  process.env.PATH = scratch + delimiter + priorPath;
  const trace = join(scratch, 'trace');
  process.env.FIXTURE_TRACE = trace;
  process.env.FIXTURE_BOOTSTRAP = 'yes';
  if (execFileSync(process.execPath, [script, '--version'], { encoding: 'utf8' }).trim() !== '9.99.0')
    throw new Error('shim version');
  const snapshotName = declared
    ? scriptRequired
      ? 'pnpm_script'
      : fault
        ? 'pnpm_fault'
        : 'pnpm'
    : workspace
      ? 'npm_workspace'
      : share
        ? 'npm'
        : 'npm_unshared';
  const snapshot = JSON.parse(gunzipSync(Buffer.from(issue191Snapshots[snapshotName], 'base64')).toString('utf8')) as {
    bundle: string;
    project: string;
    goal: string;
    source: string;
    info: { head: string; lock: string };
  };
  const bundle = join(scratch, 'repo.bundle');
  writeFileSync(bundle, Buffer.from(snapshot.bundle, 'base64'));
  const dir = join(scratch, 'repo'),
    home = join(scratch, 'home'),
    artifacts = join(scratch, 'artifacts');
  execFileSync('git', ['clone', '-q', bundle, dir]);
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@local.invalid', ...args], {
      encoding: 'utf8',
    }).trim();
  git('checkout', '-q', snapshot.info.head);
  writeFileSync(join(dir, '.git', 'info', 'exclude'), 'node_modules/\n');
  for (const [name, content] of Object.entries({
    'events/_project.jsonl': snapshot.project,
    'events/GOAL-001.jsonl': snapshot.goal,
    'sources/GOAL-001/v1.md': snapshot.source,
  })) {
    const file = join(home, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  const opened = ProjectJournal.open(dir, home);
  const journal = opened.journal;
  const state = journal.getGoal('GOAL-001');
  if (!state?.selectedAt) throw new Error('static fixture has no selection time');
  const pin = journal.setupHistory().approvals.find(item => item.version === 1);
  const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');
  if (
    !state ||
    state.status !== 'executing' ||
    state.setupVersion !== 1 ||
    state.testLock?.commit !== snapshot.info.lock ||
    !pin
  )
    throw new Error('static fixture state or lock is invalid');
  if (hash(execFileSync('git', ['-C', dir, 'show', `${pin.commit}:.apos/project.yaml`])) !== pin.sha256)
    throw new Error('static fixture setup hash does not match approval');
  for (const [name, digest] of Object.entries({ ...state.testLock.files, ...state.testLock.infra })) {
    const bytes = execFileSync('git', ['-C', dir, 'show', `${snapshot.info.lock}:${name}`]);
    if (hash(bytes) !== digest) throw new Error(`static fixture locked file differs: ${name}`);
  }
  git('merge-base', '--is-ancestor', snapshot.info.lock, snapshot.info.head);
  const pinnedText = execFileSync('git', ['-C', dir, 'show', `${pin.commit}:.apos/project.yaml`], { encoding: 'utf8' });
  const parsedSetup = JSON.parse(pinnedText);
  if (
    declared &&
    (parsedSetup.dependencyPreparation?.manager !== 'pnpm' || parsedSetup.dependencyPreparation?.version !== '9.99.0')
  )
    throw new Error('wrong pinned declaration');
  if (!declared && parsedSetup.dependencyPreparation !== undefined) throw new Error('unexpected pinned declaration');
  const setupOut: string[] = [];
  await runCli(['--repo', dir, 'setup', 'show'], { home, write: line => setupOut.push(line) });
  if (!setupOut.join('\n').includes(pin.sha256) || !setupOut.join('\n').includes(pin.commit))
    throw new Error('public setup show does not confirm pin');
  const out: string[] = [];
  process.exitCode = undefined;
  await runCli(['--repo', dir, 'goal', 'show', 'GOAL-001', '--json'], { home, write: line => out.push(line) });
  const visible = JSON.parse(out.at(-1)!);
  if (
    visible.status !== 'executing' ||
    visible.setupVersion !== 1 ||
    !JSON.stringify(visible.lockSummary).includes(snapshot.info.lock)
  )
    throw new Error('static fixture public goal show did not confirm pin and test lock');
  const commit = (files: Record<string, string | null>, message: string) => {
    for (const [name, content] of Object.entries(files)) {
      const file = join(dir, name);
      mkdirSync(dirname(file), { recursive: true });
      if (content === null) rmSync(file, { force: true });
      else writeFileSync(file, content);
    }
    git('add', '-A');
    git('commit', '-qm', message, '--allow-empty');
    return git('rev-parse', 'HEAD');
  };
  const head = snapshot.info.head,
    lock = snapshot.info.lock,
    goalId = 'GOAL-001';
  delete process.env.FIXTURE_BOOTSTRAP;
  if (!declared) {
    mkdirSync(join(dir, 'node_modules', 'fixture-tool'), { recursive: true });
    writeFileSync(join(dir, 'node_modules', 'fixture-tool', 'cli.cjs'), "require('../../runner.js')");
  }
  writeFileSync(trace, '');
  const shortWorkspaces = new GitWorktreeFactory({ installTimeoutMs: 500 });
  async function cli(shortTimeout: boolean, ...args: string[]) {
    const output: string[] = [];
    process.exitCode = undefined;
    await runCli(['--repo', dir, ...args], {
      home,
      gate: { artifactRoot: artifacts, ...(shortTimeout ? { workspaces: shortWorkspaces } : {}) },
      write: x => output.push(x),
      writeError: x => output.push(x),
    });
    return { code: process.exitCode ?? 0, output: JSON.parse(output.at(-1)!) };
  }
  const probe = async (commit: string) => {
    const out: string[] = [];
    try {
      await runCli(['--repo', dir, 'setup', 'probe', '--commit', commit], {
        home: home,
        write: x => out.push(x),
        writeError: x => out.push(x),
      });
      return { out: out.join('\n'), error: undefined };
    } catch (error) {
      return { out: out.join('\n'), error: String(error) };
    }
  };
  const submit = (commit = head, shortTimeout = false) =>
    cli(shortTimeout, 'package', 'submit', goalId, 'WP-MAIN', '--commit', commit, '--json');
  const diagnostics = async () => {
    const checks = journal.getGoal(goalId)?.packages?.['WP-MAIN']?.gate?.checks ?? [];
    const digests = checks
      .flatMap(check => [...check.delivery, ...check.base])
      .map(run => run.logSha256)
      .filter(Boolean);
    const output: string[] = [];
    for (const digest of new Set(digests)) {
      await runCli(['--repo', dir, 'gate', 'log', goalId, digest], { home, write: line => output.push(line) });
    }
    return output.join('\n');
  };
  const close = () => {
    const program = new Command().option('--repo <path>');
    program.setOptionValue('repo', dir);
    const ctx = createContext(program, { home: home, gate: { artifactRoot: artifacts } });
    return new GateService(journal, {
      artifactRoot: artifacts,
      assurance: assuranceService(ctx, journal, goalId),
    }).runClose(goalId, dir);
  };
  const lines = () => (existsSync(trace) ? readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean) : []);
  const cleanup = () => {
    delete process.env.FIXTURE_BOOTSTRAP;
    delete process.env.FIXTURE_TRACE;
    delete process.env.FIXTURE_FAIL;
    delete process.env.FIXTURE_HANG;
    delete process.env.FIXTURE_REGISTRY;
    delete process.env.FIXTURE_EXTERNAL;
    delete process.env.FIXTURE_NPM_FAIL;
    delete process.env.FIXTURE_VERSION;
    delete process.env.FIXTURE_CLOSE_FAIL;
    delete process.env.FIXTURE_REQUIRE_SCRIPT;
    delete process.env.FIXTURE_SECOND_FAIL;
    delete process.env.FIXTURE_COUNTER;
    process.env.PATH = priorPath;
    process.exitCode = undefined;
    vi.useRealTimers();
    opened.close();
    rmSync(scratch, { recursive: true, force: true });
  };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.parse(state.selectedAt) + 60_000));
  return {
    dir,
    home,
    artifacts,
    journal,
    goalId,
    git,
    commit,
    head,
    lock,
    submit,
    probe,
    diagnostics,
    close,
    lines,
    cleanup,
    trace,
    shim,
    cmd,
    script,
  };
}
