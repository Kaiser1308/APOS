import { chmodSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { Command } from 'commander';
import { runCli } from '../cli.js';
import { GateService } from '../app/gate-service.js';
import { createContext } from '../cli/context.js';
import { assuranceService } from '../cli/test-lock-wiring.js';
import { spec } from '../domain/fixtures.test-support.js';
import { testingProject, goodTests, setupDocument, cleanProjects, RUNNER } from '../app/test-lock.test-support.js';

const manager = `const fs=require('fs'),path=require('path');const a=process.argv.slice(2);
if(a.length===1&&a[0]==='--version'){console.log(process.env.FIXTURE_VERSION||'9.99.0');process.exit(0)}
if(a[0]!=='install'||!a.includes('--frozen-lockfile')||!a.includes('--ignore-scripts')){console.error('bad install arguments');process.exit(2)}
if(process.env.FIXTURE_TRACE)fs.appendFileSync(process.env.FIXTURE_TRACE,'install '+process.cwd()+'\\n');
if(process.env.FIXTURE_FAIL==='yes'){fs.mkdirSync('node_modules',{recursive:true});fs.writeFileSync('node_modules/partial','partial');console.error('registry denied');process.exit(31)}
fs.mkdirSync('node_modules',{recursive:true});fs.symlinkSync(path.resolve('packages/tool'),path.join('node_modules','fixture-tool'),process.platform==='win32'?'junction':'dir');`;
const check = `const fs=require('fs'),cp=require('child_process'),path=require('path');
const [report,dir,id]=process.argv.slice(2),bin=path.join('node_modules','fixture-tool','cli.cjs');
if(process.env.FIXTURE_BOOTSTRAP==='yes'&&!fs.existsSync(bin)){const r=cp.spawnSync('pnpm',['install','--frozen-lockfile','--ignore-scripts'],{stdio:'inherit',shell:process.platform==='win32'});if(r.status!==0)process.exit(98)}
if(process.env.FIXTURE_TRACE)fs.appendFileSync(process.env.FIXTURE_TRACE,'check '+id+' '+fs.readFileSync('marker.txt','utf8').trim()+' '+fs.existsSync('private-change')+'\\n');
if(fs.existsSync('script-ran')&&process.env.FIXTURE_TRACE)fs.appendFileSync(process.env.FIXTURE_TRACE,'script-ran\\n');
if(id==='first')fs.writeFileSync('private-change','private');
if(!fs.existsSync(bin)){console.error('MISSING_PREPARED_FIXTURE_TOOL');process.exit(42)}
const r=cp.spawnSync(process.execPath,[bin,report,dir],{stdio:'inherit'});process.exit(r.status??99);`;
const tool = (id: string, dir: string, share = true) => ({
  id,
  command: `node check.cjs {report} ${dir} ${id}`,
  format: 'junit',
  shareInGate: share,
});

export async function issue191Fixture(declared = true, share = true) {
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
  const setup = {
    ...setupDocument,
    ...(declared ? { dependencyPreparation: { manager: 'pnpm', version: '9.99.0' } } : {}),
    parts: {
      app: {
        ...setupDocument.parts.app,
        layers: {
          L1: [tool('first', 'tests/unit', share), tool('second', 'tests/unit', share)],
          L2: [tool('acceptance', 'tests/acceptance', share)],
        },
      },
    },
  };
  const goal = {
    ...spec,
    checks: [{ ...spec.checks[0]!, command: 'node check.cjs check-report.xml tests/unit command' }],
  };
  const runner = RUNNER.replace(
    "fs.writeFileSync(out, '<testsuite",
    "if(process.env.FIXTURE_CLOSE_FAIL==='yes'&&dir==='tests/acceptance')cases=cases.replace('</testcase>','<failure message=\"AssertionError: locked failure\"/></testcase>');\nfs.writeFileSync(out, '<testsuite",
  );
  const p = await testingProject({
    goal,
    setup,
    files: {
      'check.cjs': check,
      'runner.js': runner,
      'package.json': JSON.stringify(
        declared
          ? {
              private: true,
              dependencies: { 'fixture-tool': 'workspace:*' },
              scripts: { postinstall: `node -e "require('fs').writeFileSync('script-ran','bad')"` },
            }
          : { private: true },
      ),
      'pnpm-lock.yaml':
        "lockfileVersion: '9.0'\nsettings:\n  autoInstallPeers: true\n  excludeLinksFromLockfile: false\nimporters:\n  .:\n    dependencies:\n      fixture-tool:\n        specifier: workspace:*\n        version: link:packages/tool\n  packages/tool: {}\n",
      'pnpm-workspace.yaml': 'packages:\n  - packages/*\n',
      'packages/tool/package.json': JSON.stringify({ name: 'fixture-tool', version: '1.0.0' }),
      'packages/tool/cli.cjs': "require('../../runner.js')",
      'marker.txt': 'BASE\n',
      ...(!declared ? { 'package-lock.json': '{\"name\":\"fixture\",\"lockfileVersion\":3,\"packages\":{}}\n' } : {}),
    },
    paths: ['src/**', 'tests/unit/**', 'marker.txt'],
  });
  const lock = p.commit(goodTests(p.goalId), 'tests');
  const locked = await p.service.submit(p.goalId, lock, 'tester');
  if (!locked.ok) throw new Error(`fixture lock refused: ${locked.problems.join('; ')}`);
  const head = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n', 'marker.txt': 'DELIVERY\n' }, 'delivery');
  delete process.env.FIXTURE_BOOTSTRAP;
  if (!declared) {
    mkdirSync(join(p.dir, 'node_modules', 'fixture-tool'), { recursive: true });
    writeFileSync(join(p.dir, 'node_modules', 'fixture-tool', 'cli.cjs'), "require('../../runner.js')");
  }
  writeFileSync(trace, '');
  async function cli(...args: string[]) {
    const out: string[] = [];
    process.exitCode = undefined;
    await runCli(['--repo', p.dir, ...args], {
      home: p.home,
      gate: { artifactRoot: p.artifacts },
      write: x => out.push(x),
      writeError: x => out.push(x),
    });
    return { code: process.exitCode ?? 0, output: JSON.parse(out.at(-1)!) };
  }
  const probe = async (commit: string) => {
    const out: string[] = [];
    try {
      await runCli(['--repo', p.dir, 'setup', 'probe', '--commit', commit], {
        home: p.home,
        write: x => out.push(x),
        writeError: x => out.push(x),
      });
      return { out: out.join('\n'), error: undefined };
    } catch (error) {
      return { out: out.join('\n'), error: String(error) };
    }
  };
  const submit = () => cli('package', 'submit', p.goalId, 'WP-MAIN', '--commit', head, '--json');
  const close = () => {
    const program = new Command().option('--repo <path>');
    program.setOptionValue('repo', p.dir);
    const ctx = createContext(program, { home: p.home, gate: { artifactRoot: p.artifacts } });
    return new GateService(p.journal, {
      artifactRoot: p.artifacts,
      assurance: assuranceService(ctx, p.journal, p.goalId),
    }).runClose(p.goalId, p.dir);
  };
  const lines = () => (existsSync(trace) ? readFileSync(trace, 'utf8').trim().split('\n').filter(Boolean) : []);
  const cleanup = () => {
    delete process.env.FIXTURE_BOOTSTRAP;
    delete process.env.FIXTURE_TRACE;
    delete process.env.FIXTURE_FAIL;
    delete process.env.FIXTURE_NPM_FAIL;
    delete process.env.FIXTURE_VERSION;
    delete process.env.FIXTURE_CLOSE_FAIL;
    process.env.PATH = priorPath;
    process.exitCode = undefined;
    cleanProjects();
    rmSync(scratch, { recursive: true, force: true });
  };
  return { ...p, head, lock, submit, probe, close, lines, cleanup, trace, shim, cmd, script };
}
