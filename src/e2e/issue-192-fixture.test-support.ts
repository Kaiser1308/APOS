import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Captured from the existing journal test fixture; bytes are static, not a replica of wait accounting.
const history =
  '{"event":{"id":"EV-192-1","goalId":"GOAL-001","type":"goal-drafted","data":{"id":"GOAL-001","version":1,"outcome":"check in","source":{"path":"docs/brief.md","sha256":"fc943f3dbcc91b0228c9da8e9336da14ed1d72be3136f8d9f0c71e4acd4bf37c","capturedAt":"2026-11-07T00:00:00.000Z","origin":"human"},"requirements":[{"id":"R-1","sourceSpan":"line 3","text":"valid QR creates one check-in","disposition":"acceptance"}],"scope":["QR"],"exclusions":[],"acceptance":[{"id":"AC-1","text":"valid QR works","requirementIds":["R-1"],"examples":[],"boundaries":[],"prohibited":[],"checkIds":["CHK-1"]}],"checks":[{"id":"CHK-1","kind":"command","command":"npm test","expect":"pass","runs":1,"timeoutMs":600000,"env":{}}],"dependencies":[],"priority":1},"at":"2026-11-07T00:00:00.000Z"},"prev":"0000000000000000000000000000000000000000000000000000000000000000","hash":"56ee485ffeff20c3f408ca7de54a7e42c707920a4f9bdcf260900266914d44d5"}\n{"event":{"id":"EV-192-2","goalId":"GOAL-001","type":"goal-approved","data":{"appetite":{"size":"M","maxWallMinutes":240,"maxAttempts":3,"overrun":"ask"}},"at":"2026-11-07T00:00:00.000Z"},"prev":"56ee485ffeff20c3f408ca7de54a7e42c707920a4f9bdcf260900266914d44d5","hash":"17a55c2d7c471764df494c4c89785a86c1e0cda879e4d5d8824640d75c013022"}\n{"event":{"id":"5c95fd98-b2bb-4a60-9400-b872de56c75b","goalId":"GOAL-001","type":"documents-published","at":"2026-12-10T08:13:25.372Z","data":{"commit":"cbfee87e1202bedbd54d193555b5f03cdab72ce9","files":{".apos/goals/GOAL-001/goal.md":"a840646fbd4167498ed439f552ee1d98fa89290a21ae72a986c53860feb23ad2",".apos/goals/GOAL-001/source.md":"fc943f3dbcc91b0228c9da8e9336da14ed1d72be3136f8d9f0c71e4acd4bf37c"}}},"prev":"17a55c2d7c471764df494c4c89785a86c1e0cda879e4d5d8824640d75c013022","hash":"9b8e244bd52877d32762b0c84efc5d4953d8d8cca71813964e9c06a9769eb55f"}\n{"event":{"id":"EV-192-3","goalId":"GOAL-001","type":"goal-selected","at":"2026-11-07T00:00:00.000Z"},"prev":"9b8e244bd52877d32762b0c84efc5d4953d8d8cca71813964e9c06a9769eb55f","hash":"1ffceb74cee75aacb7ba7a1f24d30b4eb7bfec6f79f4d34563c6e732ea907ce3"}\n';
const source = '# QR check-in\n\nA valid QR code creates exactly one check-in.\n';
const temporary: string[] = [];
let bin: string | undefined;
let oldBin: string | undefined;
export function cleanup(): void {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
  bin = undefined;
  oldBin = undefined;
}
function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(dir);
  return dir;
}
export function buildCli(): void {
  const root = temp('apos-192-build-');
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  symlinkSync(resolve('skills'), join(root, 'skills'), process.platform === 'win32' ? 'junction' : 'dir');
  writeFileSync(join(root, 'package.json'), '{"type":"module","version":"0.0.0"}');
  execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '--outDir', join(root, 'dist')], {
    timeout: 120_000,
  });
  bin = join(root, 'dist', 'cli.js');
}
export function buildOldCli(): void {
  const root = temp('apos-192-old-build-');
  const archive = execFileSync('git', ['archive', '6438fffab118f5802f4407b15612095a383e2a52'], {
    maxBuffer: 100 * 1024 * 1024,
  });
  execFileSync('tar', ['-x', '-C', root], { input: archive });
  symlinkSync(resolve('node_modules'), join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-p', root], { timeout: 120_000 });
  oldBin = join(root, 'dist', 'cli.js');
}
export function selectedProject() {
  if (!bin) throw new Error('buildCli must run first');
  const repo = temp('apos-192-repo-');
  const root = temp('apos-192-home-');
  execFileSync('git', ['init', '-q', repo]);
  const preload = join(root, 'clock.cjs');
  writeFileSync(
    preload,
    `const RealDate = Date; const epoch = Date.parse(process.env.TEST_NOW); global.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [epoch])); } static now() { return epoch; } };`,
  );
  let now = '2026-12-10T03:51:00.000Z';
  const env = () => ({
    ...process.env,
    APOS_HOME: root,
    APOS_NOW: now,
    TEST_NOW: now,
    NODE_OPTIONS: '',
  });
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['--require', preload, bin!, '--repo', repo, ...args], {
      encoding: 'utf8',
      env: env(),
    });
  const runRecovery = (...args: string[]) =>
    spawnSync(process.execPath, [bin!, '--repo', repo, ...args], {
      encoding: 'utf8',
      env: env(),
      timeout: 16_000,
    });
  const init = run('init');
  if (init.status !== 0) throw new Error('init failed: ' + init.stderr);
  const read = run('goal', 'list', '--json');
  if (read.status !== 0) throw new Error('fixture init failed: ' + read.stderr);
  const home = join(root, 'projects', readdirSync(join(root, 'projects'))[0]!);
  mkdirSync(join(home, 'events'), { recursive: true });
  mkdirSync(join(home, 'sources', 'GOAL-001'), { recursive: true });
  writeFileSync(join(home, 'events', 'GOAL-001.jsonl'), history);
  writeFileSync(join(home, 'sources', 'GOAL-001', 'v1.md'), source);
  const runAsync = (...args: string[]) =>
    new Promise<{ status: number | null; stderr: string }>((accept, reject) => {
      const child = spawn(process.execPath, ['--require', preload, bin!, '--repo', repo, ...args], {
        env: env(),
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', data => {
        stderr += String(data);
      });
      child.on('error', reject);
      child.on('close', status => accept({ status, stderr }));
    });
  const old = (...args: string[]) => {
    if (!oldBin) throw new Error('buildOldCli must run first');
    return spawnSync(process.execPath, ['--require', preload, oldBin, '--repo', repo, ...args], {
      encoding: 'utf8',
      env: env(),
    });
  };
  const injectCrash = (target: string, args: string[]) => {
    const script = join(root, 'fsync.cjs');
    const loaded = join(root, 'fsync-loaded');
    const marker = join(root, 'fsync-marker');
    rmSync(loaded, { force: true });
    rmSync(marker, { force: true });
    writeFileSync(
      script,
      `const fs=require('node:fs'),path=require('node:path'),{syncBuiltinESMExports}=require('node:module');fs.writeFileSync(process.env.PROBE_LOADED,'loaded');const o=fs.openSync,c=fs.closeSync,f=fs.fsyncSync,seen=new Set();fs.openSync=function(p,...a){const fd=o.call(this,p,...a);if(typeof p==='string'&&path.resolve(p)===process.env.PROBE_TARGET&&a[0]==='a')seen.add(fd);return fd};fs.closeSync=function(fd,...a){seen.delete(fd);return c.call(this,fd,...a)};fs.fsyncSync=function(fd){const r=f.call(this,fd);if(seen.has(fd)){fs.writeFileSync(process.env.PROBE_MARKER,'synced');process.abort()}return r};syncBuiltinESMExports();`,
    );
    const result = spawnSync(
      process.execPath,
      ['--require', preload, '--require', script, bin!, '--repo', repo, ...args],
      {
        encoding: 'utf8',
        timeout: 30000,
        env: { ...env(), PROBE_LOADED: loaded, PROBE_MARKER: marker, PROBE_TARGET: target },
      },
    );
    return { result, loaded, marker };
  };
  const setNow = (at: string) => {
    now = at;
  };
  const setSelectedAt = (at: string, maxWallMinutes = 240, overrun: 'ask' | 'stop' = 'ask', alignLater = false) => {
    const file = join(home, 'events', 'GOAL-001.jsonl');
    const events = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line).event);
    let selected = false;
    for (const event of events) {
      if (event.type === 'goal-selected') {
        event.at = at;
        selected = true;
      } else if (selected && alignLater) event.at = at;
      if (event.type === 'goal-approved') {
        event.data.appetite.maxWallMinutes = maxWallMinutes;
        event.data.appetite.overrun = overrun;
      }
    }
    let previous = '0'.repeat(64);
    let output = '';
    for (const event of events) {
      const hash = createHash('sha256').update(previous).update(JSON.stringify(event)).digest('hex');
      output += `${JSON.stringify({ event, prev: previous, hash })}\n`;
      previous = hash;
    }
    writeFileSync(file, output);
  };
  const truncateAt = (lastType: string) => {
    const file = join(home, 'events', 'GOAL-001.jsonl');
    const lines = readFileSync(file, 'utf8').trim().split('\n');
    const end = lines.findIndex(line => JSON.parse(line).event.type === lastType);
    if (end < 0) throw new Error('missing fixture event ' + lastType);
    writeFileSync(file, lines.slice(0, end + 1).join('\n') + '\n');
  };
  const addEvents = (events: object[]) => {
    const file = join(home, 'events', 'GOAL-001.jsonl');
    let lines = readFileSync(file, 'utf8');
    let previous = JSON.parse(lines.trim().split('\n').at(-1)!).hash as string;
    for (const event of events) {
      const hash = createHash('sha256').update(previous).update(JSON.stringify(event)).digest('hex');
      lines += `${JSON.stringify({ event, prev: previous, hash })}\n`;
      previous = hash;
    }
    writeFileSync(file, lines);
  };
  const ui = () =>
    new Promise<{ child: ChildProcess; url: string }>((accept, reject) => {
      const child = spawn(process.execPath, ['--require', preload, bin!, '--repo', repo, 'ui', '--port', '0'], {
        env: env(),
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('UI startup timeout'));
      }, 10_000);
      child.stderr?.on('data', () => {});
      child.stdout?.on('data', data => {
        const match = /http:\/\/127\.0\.0\.1:\d+/.exec(String(data));
        if (match) {
          clearTimeout(timer);
          accept({ child, url: match[0] });
        }
      });
      child.once('exit', code => {
        clearTimeout(timer);
        reject(new Error(`UI exited ${code}`));
      });
    });
  return { repo, home, run, runRecovery, runAsync, old, injectCrash, setNow, setSelectedAt, truncateAt, addEvents, ui };
}
export const waitId = '00000000-0000-4000-8000-000000000192';
export const startArgs = [
  'wait',
  'start',
  'GOAL-001',
  '--wait-id',
  waitId,
  '--scope',
  'goal',
  '--reason',
  'human-decision',
  '--by',
  'tester',
  '--note',
  'decision',
];

export function executingProject() {
  const p = selectedProject();
  const base = execFileSync('git', ['-C', p.repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const at = '2026-11-07T00:00:00.000Z';
  p.addEvents([
    {
      id: 'EV-192-4',
      goalId: 'GOAL-001',
      type: 'proposal-drafted',
      at,
      data: {
        id: 'EXEC-001',
        version: 1,
        goalId: 'GOAL-001',
        goalVersion: 1,
        mode: 'solo-direct',
        approach: 'reuse API',
        risks: [],
        sharedPaths: [],
        splitRationale: 'scanner and history change separate modules',
        estimatedCost: { wallMinutes: 60 },
        acceptanceMapping: [{ acceptanceId: 'AC-1', verification: 'test' }],
        verificationStrategy: 'integration test',
        baseCommit: base,
      },
    },
    { id: 'EV-192-5', goalId: 'GOAL-001', type: 'proposal-approved', at },
  ]);
  return { ...p, base };
}

export function multiProject() {
  const p = selectedProject();
  const base = execFileSync('git', ['-C', p.repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const at = '2026-11-07T00:00:00.000Z';
  const packageSpec = (id: string) => ({
    id,
    goalId: 'GOAL-001',
    goalVersion: 1,
    version: 1,
    owner: 'worker-a',
    outcome: 'QR intake works',
    scope: ['scanner'],
    exclusions: ['reports'],
    dependencies: [],
    interfaces: ['checkIn(token) -> result@v1'],
    acceptance: [{ id: 'WP-AC-1', text: 'valid token checks in', goalAcceptanceId: 'AC-1' }],
    integration: 'Lead runs check-in flow',
  });
  p.addEvents([
    {
      id: 'EV-192-PROP',
      goalId: 'GOAL-001',
      type: 'proposal-drafted',
      at,
      data: {
        id: 'EXEC-001',
        version: 1,
        goalId: 'GOAL-001',
        goalVersion: 1,
        mode: 'multi-wp',
        approach: 'reuse API',
        risks: [],
        sharedPaths: [],
        splitRationale: 'scanner and history change separate modules',
        estimatedCost: { wallMinutes: 60 },
        acceptanceMapping: [{ acceptanceId: 'AC-1', verification: 'test' }],
        verificationStrategy: 'integration test',
        baseCommit: base,
      },
    },
    { id: 'EV-192-PKG-A', goalId: 'GOAL-001', type: 'package-added', at, data: packageSpec('WP-01') },
    { id: 'EV-192-PKG-B', goalId: 'GOAL-001', type: 'package-added', at, data: packageSpec('WP-02') },
    { id: 'EV-192-APPROVE', goalId: 'GOAL-001', type: 'proposal-approved', at },
  ]);
  return { ...p, base, packageSpec };
}

export function verifiedProject() {
  const p = selectedProject();
  const base = execFileSync('git', ['-C', p.repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const at = '2026-11-07T00:00:00.000Z';
  p.addEvents([
    {
      id: 'EV-V-PROP',
      goalId: 'GOAL-001',
      type: 'proposal-drafted',
      at,
      data: {
        id: 'EXEC-001',
        version: 1,
        goalId: 'GOAL-001',
        goalVersion: 1,
        mode: 'solo-direct',
        approach: 'reuse API',
        risks: [],
        sharedPaths: [],
        splitRationale: 'scanner and history change separate modules',
        estimatedCost: { wallMinutes: 60 },
        acceptanceMapping: [{ acceptanceId: 'AC-1', verification: 'test' }],
        verificationStrategy: 'integration test',
        baseCommit: base,
      },
    },
    { id: 'EV-V-APPROVE', goalId: 'GOAL-001', type: 'proposal-approved', at, data: { testing: true } },
    {
      id: 'EV-V-LOCK',
      goalId: 'GOAL-001',
      type: 'tests-locked',
      at,
      data: { commit: base, files: {}, asserts: {}, map: [], by: 'tester' },
    },
    {
      id: 'EV-V-SUBMIT',
      goalId: 'GOAL-001',
      type: 'package-submitted',
      at,
      data: { packageId: 'WP-MAIN', version: 1, commit: base, base, by: 'lead' },
    },
    {
      id: 'EV-V-GATE',
      goalId: 'GOAL-001',
      type: 'package-gate-recorded',
      at,
      data: {
        packageId: 'WP-MAIN',
        report: {
          gateId: 'GATE-test',
          goalId: 'GOAL-001',
          goalVersion: 1,
          sourceSha256: 'fc943f3dbcc91b0228c9da8e9336da14ed1d72be3136f8d9f0c71e4acd4bf37c',
          baseCommit: base,
          deliveryCommit: base,
          attemptKey: 'WP-MAIN@1:0',
          environment: { platform: 'test', shell: 'sh', node: 'v0' },
          checks: [{ checkId: 'CHK-1', status: 'pass', reason: 'fixture', base: [], delivery: [], newFailures: [] }],
          result: 'green',
          at,
        },
      },
    },
    { id: 'EV-V-VERIFIED', goalId: 'GOAL-001', type: 'verified', at, data: { deliveryCommit: base } },
  ]);
  return { ...p, base };
}
