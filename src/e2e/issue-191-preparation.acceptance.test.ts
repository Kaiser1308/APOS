import { expect, it } from 'vitest';
import { rmSync, writeFileSync, readFileSync, mkdirSync, symlinkSync, chmodSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { frozenMismatchDiagnostic, issue191Fixture } from './issue-191-preparation.test-support.js';

it('AC-1 prepares declared pnpm for both checks and locked acceptance', async () => {
  const p = await issue191Fixture();
  try {
    const setupFile = join(p.dir, '.apos', 'project.yaml');
    const mutable = JSON.parse(readFileSync(setupFile, 'utf8'));
    mutable.dependencyPreparation.version = '1.0.0';
    writeFileSync(setupFile, JSON.stringify(mutable));
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    expect(p.lines().filter(line => line.startsWith('install ')).length).toBeGreaterThanOrEqual(3);
    expect(p.lines()).not.toContain('script-ran');
    expect(p.lines()).toEqual(
      expect.arrayContaining([
        'check first DELIVERY false',
        'check second DELIVERY false',
        'check acceptance DELIVERY false',
      ]),
    );
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-2 uses exact checkouts and keeps mutations private', async () => {
  const p = await issue191Fixture();
  try {
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    expect(p.lines()).toEqual(
      expect.arrayContaining([
        'check first BASE false',
        'check first DELIVERY false',
        'check second BASE false',
        'check second DELIVERY false',
      ]),
    );
    expect(p.lines().some(line => /check second .* true/.test(line))).toBe(false);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-3 failed preparation prevents checks and retry prepares afresh', async () => {
  const p = await issue191Fixture();
  try {
    process.env.FIXTURE_FAIL = 'yes';
    const first = await p.submit();
    expect(first.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    expect(JSON.stringify(first.output)).toMatch(/prepar|registry denied/i);
    delete process.env.FIXTURE_FAIL;
    writeFileSync(p.trace, '');
    const retry = await p.submit();
    expect(retry.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-4 prepared package and close gate retain locked failure', async () => {
  const p = await issue191Fixture();
  try {
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    expect(p.lines().filter(line => line === 'check acceptance DELIVERY false').length).toBeGreaterThanOrEqual(2);
    process.env.FIXTURE_CLOSE_FAIL = 'yes';
    const close = p.close();
    expect(close?.layers?.runs).toEqual(expect.arrayContaining([expect.objectContaining({ layer: 'L2' })]));
    expect(JSON.stringify(close)).toContain('locked test tests.acceptance.calc::add is fail');
    expect(close?.result).not.toBe('green');
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-5 npm projects copy safe dependencies into isolated checkouts', async () => {
  const p = await issue191Fixture(false);
  try {
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(false);
    expect(p.lines()).toEqual(expect.arrayContaining(['check first DELIVERY false', 'check second DELIVERY false']));
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-7 existing close runs the locked L2 test independently', async () => {
  const p = await issue191Fixture(false);
  try {
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    const gate = p.journal.getGoal(p.goalId)?.packages?.['WP-MAIN']?.gate;
    const executions = (id: string) => gate?.checks.find(check => check.checkId === id)?.executions ?? [];
    const delivery = (id: string, tool: string) =>
      executions(id).find(item => item.side === 'delivery' && item.tool === tool);
    const inventoryUnit = delivery('APOS-INVENTORY', 'app.L1.first');
    const layerUnit = delivery('app.L1.first', 'app.L1.first');
    expect(inventoryUnit).toMatchObject({ side: 'delivery', slot: 0 });
    expect(layerUnit).toMatchObject({
      runId: inventoryUnit?.runId,
      slot: 0,
      reason: 'same full-layer execution inputs and sample',
    });
    const lockedSample = delivery('APOS-LOCKED', 'app.L2.acceptance');
    const layerSample = delivery('app.L2.acceptance', 'app.L2.acceptance');
    expect(lockedSample).toMatchObject({ side: 'delivery', slot: 1 });
    expect(layerSample).toMatchObject({ side: 'delivery', slot: 0 });
    expect(lockedSample?.runId).not.toBe(layerSample?.runId);
    expect(p.lines().filter(line => line === 'check first DELIVERY false')).toHaveLength(1);
    expect(p.lines().filter(line => line === 'check acceptance DELIVERY false').length).toBeGreaterThanOrEqual(2);
    process.env.FIXTURE_CLOSE_FAIL = 'yes';
    const close = p.close();
    expect(close?.layers?.runs).toEqual(expect.arrayContaining([expect.objectContaining({ layer: 'L2' })]));
    expect(JSON.stringify(close)).toContain('locked test tests.acceptance.calc::add is fail');
    expect(close?.result).toBe('red');
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-5 npm failed fresh installation stays non-green and a retry succeeds', async () => {
  const p = await issue191Fixture(false);
  try {
    rmSync(join(p.dir, 'node_modules'), { recursive: true, force: true });
    process.env.FIXTURE_NPM_FAIL = 'yes';
    const failed = await p.submit();
    expect(failed.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(true);
    expect(p.lines().some(line => line.startsWith('check '))).toBe(true);
    delete process.env.FIXTURE_NPM_FAIL;
    writeFileSync(p.trace, '');
    const retry = await p.submit();
    expect(retry.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-1 setup probe prepares its requested committed setup', async () => {
  const p = await issue191Fixture();
  try {
    process.env.FIXTURE_BOOTSTRAP = 'yes';
    const control = await p.probe(p.head);
    expect(control.error).toBeUndefined();
    delete process.env.FIXTURE_BOOTSTRAP;
    writeFileSync(p.trace, '');
    const result = await p.probe(p.head);
    expect(result.error).toBeUndefined();
    expect(result.out).toContain('probe passed');
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-1 rejects an empty pnpm version before invoking checks', async () => {
  const p = await issue191Fixture();
  try {
    const setupFile = join(p.dir, '.apos', 'project.yaml');
    const invalid = JSON.parse(readFileSync(setupFile, 'utf8'));
    invalid.dependencyPreparation.version = '';
    const commit = p.commit({ '.apos/project.yaml': JSON.stringify(invalid) }, 'invalid setup');
    writeFileSync(p.trace, '');
    process.env.FIXTURE_BOOTSTRAP = 'yes';
    const result = await p.probe(commit);
    expect(result.error ?? '').toMatch(/dependencyPreparation|pnpm.*version/i);
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-1 refuses a mismatched installed pnpm before any check', async () => {
  const p = await issue191Fixture();
  try {
    process.env.FIXTURE_VERSION = '9.99.1';
    const result = await p.submit();
    expect(result.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    expect(JSON.stringify(result.output) + (await p.diagnostics())).toMatch(/version|pnpm/i);
    expect(p.lines().some(line => line.startsWith('install '))).toBe(false);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-7 ineligible tools retain distinct independent processes', async () => {
  const p = await issue191Fixture(false, false);
  try {
    const result = await p.submit();
    expect(result.output.result).toBe('green');
    expect(p.lines().filter(line => line === 'check first DELIVERY false').length).toBeGreaterThanOrEqual(2);
    expect(p.lines().filter(line => line === 'check acceptance DELIVERY false').length).toBeGreaterThanOrEqual(2);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-5 differing npm locks trigger fresh installation', async () => {
  const p = await issue191Fixture(false);
  try {
    writeFileSync(join(p.dir, 'package-lock.json'), '{"name":"different","lockfileVersion":3,"packages":{}}');
    const result = await p.submit();
    expect(result.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-5 npm root install scripts trigger fresh installation', async () => {
  const p = await issue191Fixture(false);
  try {
    writeFileSync(
      join(p.dir, 'package.json'),
      JSON.stringify({ private: true, scripts: { postinstall: 'node absent-script.cjs' } }),
    );
    const result = await p.submit();
    expect(result.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-5 unsafe npm dependency links force a fresh installation', async () => {
  const p = await issue191Fixture(false);
  try {
    const outside = join(p.home, 'outside');
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, join(p.dir, 'node_modules', 'unsafe'), process.platform === 'win32' ? 'junction' : 'dir');
    const result = await p.submit();
    expect(result.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-5 npm workspace links in a matching lock trigger fresh installation', async () => {
  const p = await issue191Fixture(false, true, true);
  try {
    const result = await p.submit();
    expect(result.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it.each([
  ['identical versions', '9.99.0'],
  ['conflicting versions', '8.0.0'],
])(
  'regression duplicate YAML keys with %s are rejected before checks',
  async (_label, secondVersion) => {
    const p = await issue191Fixture();
    try {
      const setup = JSON.parse(readFileSync(join(p.dir, '.apos', 'project.yaml'), 'utf8'));
      delete setup.dependencyPreparation;
      const duplicate =
        stringify(setup) +
        `\ndependencyPreparation: { manager: pnpm, version: 9.99.0 }\ndependencyPreparation: { manager: pnpm, version: ${secondVersion} }\n`;
      const commit = p.commit({ '.apos/project.yaml': duplicate }, 'duplicate setup');
      writeFileSync(p.trace, '');
      const result = await p.probe(commit);
      expect(result.error ?? '').toMatch(/unique|duplicate/i);
      expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    } finally {
      p.cleanup();
    }
  },
  120_000,
);

it.each([
  ['malformed mapping', { manager: 42, version: '9.99.0' }],
  ['unsupported manager', { manager: 'yarn', version: '9.99.0' }],
  [
    'malformed array with repeated mappings',
    [
      { manager: 'pnpm', version: '9.99.0' },
      { manager: 'pnpm', version: '9.99.0' },
    ],
  ],
  [
    'malformed array with differing mappings',
    [
      { manager: 'pnpm', version: '9.99.0' },
      { manager: 'pnpm', version: '8.0.0' },
    ],
  ],
])(
  'AC-1 rejects %s before running checks',
  async (_label, declaration) => {
    const p = await issue191Fixture();
    try {
      const setup = JSON.parse(readFileSync(join(p.dir, '.apos', 'project.yaml'), 'utf8'));
      setup.dependencyPreparation = declaration;
      const commit = p.commit({ '.apos/project.yaml': JSON.stringify(setup) }, 'invalid setup');
      writeFileSync(p.trace, '');
      process.env.FIXTURE_BOOTSTRAP = 'yes';
      const result = await p.probe(commit);
      expect(result.error ?? '').toMatch(/dependencyPreparation|pnpm|manager/i);
      expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    } finally {
      p.cleanup();
    }
  },
  120_000,
);

it('AC-1 missing frozen pnpm lock is rejected before checks', async () => {
  const p = await issue191Fixture();
  try {
    const commit = p.commit({ 'pnpm-lock.yaml': null }, 'missing pnpm lock');
    writeFileSync(p.trace, '');
    process.env.FIXTURE_BOOTSTRAP = 'yes';
    const result = await p.probe(commit);
    expect(`${result.error ?? ''} ${result.out}`).toMatch(/pnpm.{0,30}lock|lock.{0,30}pnpm|frozen.{0,30}lock/i);
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-2 pinned setup wins over a different committed delivery setup', async () => {
  const p = await issue191Fixture();
  try {
    const setup = JSON.parse(readFileSync(join(p.dir, '.apos', 'project.yaml'), 'utf8'));
    setup.dependencyPreparation.version = '8.0.0';
    const commit = p.commit({ '.apos/project.yaml': JSON.stringify(setup) }, 'different delivery setup');
    const result = await p.submit(commit);
    expect(result.output.result).not.toBe('green');
    expect(JSON.stringify(result.output)).toMatch(/APOS-PROTECTED/);
    expect(p.lines().filter(line => line === 'version 9.99.0').length).toBeGreaterThan(0);
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
    expect(p.lines()).toEqual(
      expect.arrayContaining([
        'check command DELIVERY false',
        'check first DELIVERY false',
        'check acceptance DELIVERY false',
      ]),
    );
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-3 loopback registry denial stops checks and restored access retries', async () => {
  const p = await issue191Fixture();
  const allow = join(p.home, 'registry-allow');
  const serverSource = `const http=require('http'),fs=require('fs');const flag=process.argv[1];http.createServer((req,res)=>{res.statusCode=fs.existsSync(flag)?200:403;res.end(fs.existsSync(flag)?'package':'denied')}).listen(0,'127.0.0.1',function(){console.log(this.address().port)})`;
  const server = spawn(process.execPath, ['-e', serverSource, allow], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    const [chunk] = await once(server.stdout, 'data');
    const port = Number(String(chunk).trim());
    expect(port).toBeGreaterThan(0);
    process.env.FIXTURE_REGISTRY = `http://127.0.0.1:${port}/fixture.tgz`;
    expect((await fetch(process.env.FIXTURE_REGISTRY)).status).toBe(403);
    writeFileSync(allow, 'allow');
    expect((await fetch(process.env.FIXTURE_REGISTRY)).status).toBe(200);
    rmSync(allow);
    const failed = await p.submit();
    expect(failed.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    expect(JSON.stringify(failed.output) + (await p.diagnostics())).toMatch(/prepar|registry|403/i);
    writeFileSync(allow, 'allow');
    writeFileSync(p.trace, '');
    const retry = await p.submit();
    expect(retry.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
  } finally {
    server.kill();
    p.cleanup();
  }
}, 120_000);

it('AC-2 preparation rejects external workspace links before checks', async () => {
  const p = await issue191Fixture();
  try {
    const outside = join(p.home, 'outside');
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, 'cli.cjs'), 'process.exit(0)');
    process.env.FIXTURE_EXTERNAL = outside;
    const result = await p.submit();
    expect(result.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    expect(JSON.stringify(result.output) + (await p.diagnostics())).toMatch(/external|outside|link/i);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-1 absent pnpm does not bootstrap a manager or run checks', async () => {
  const p = await issue191Fixture();
  try {
    const locator = process.platform === 'win32' ? 'where' : 'which';
    const git = execFileSync(locator, ['git'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0]!;
    const bin = join(p.home, 'no-pnpm-bin');
    mkdirSync(bin, { recursive: true });
    const commands = [
      ['git', git],
      ['node', process.execPath],
    ] as const;
    for (const [name, executable] of commands) {
      const file = join(bin, process.platform === 'win32' ? `${name}.cmd` : name);
      writeFileSync(
        file,
        process.platform === 'win32' ? `@echo off\r\n"${executable}" %*\r\n` : `#!/bin/sh\nexec "${executable}" "$@"\n`,
      );
      chmodSync(file, 0o755);
    }
    process.env.PATH = bin;
    const result = await p.submit();
    expect(result.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    expect(JSON.stringify(result.output) + (await p.diagnostics())).toMatch(/pnpm|manager/i);
    expect(p.lines().some(line => line.startsWith('install '))).toBe(false);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-3 a real preparation timeout blocks checks and retry starts fresh', async () => {
  const p = await issue191Fixture();
  try {
    process.env.FIXTURE_HANG = 'yes';
    let killed = false;
    try {
      execFileSync(process.execPath, [p.script, 'install', '--frozen-lockfile', '--ignore-scripts'], {
        cwd: p.dir,
        timeout: 500,
      });
    } catch (error) {
      killed = (error as NodeJS.ErrnoException).code === 'ETIMEDOUT';
    }
    expect(killed).toBe(true);
    writeFileSync(p.trace, '');
    const first = await p.submit(p.head, true);
    expect(first.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    expect(JSON.stringify(first.output) + (await p.diagnostics())).toMatch(/timed?\s*out|timeout/i);
    delete process.env.FIXTURE_HANG;
    writeFileSync(p.trace, '');
    const retry = await p.submit(p.head, true);
    expect(retry.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-4 a failed independent pnpm package acceptance sample prevents green', async () => {
  const p = await issue191Fixture(true, true, false, true);
  try {
    process.env.FIXTURE_SECOND_FAIL = 'yes';
    process.env.FIXTURE_COUNTER = join(p.home, 'sample-counter');
    const result = await p.submit();
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
    expect(p.lines().filter(line => line === 'check acceptance DELIVERY false').length).toBeGreaterThanOrEqual(2);
    expect(result.output.result).not.toBe('green');
    expect(JSON.stringify(result.output)).toMatch(/independent sample failed|locked test|APOS-LOCKED/i);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-1 script-dependent artifacts remain absent and fail the check', async () => {
  const p = await issue191Fixture(true, true, false, false, true);
  try {
    process.env.FIXTURE_REQUIRE_SCRIPT = 'yes';
    const result = await p.submit();
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
    expect(p.lines()).not.toContain('script-ran');
    expect(p.lines().some(line => line.startsWith('check '))).toBe(true);
    expect(result.output.result).not.toBe('green');
    expect(JSON.stringify(result.output)).toMatch(/exit 43|missing|artifact/i);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-1 frozen lock mismatch prevents dependent checks with a diagnostic', async () => {
  const p = await issue191Fixture();
  try {
    const args = ['install', '--frozen-lockfile', '--ignore-scripts'];
    execFileSync(process.execPath, [p.script, ...args], { cwd: p.dir, stdio: 'pipe' });
    expect(readFileSync(join(p.dir, 'node_modules', 'fixture-tool', 'cli.cjs'), 'utf8')).toContain('runner.js');
    rmSync(join(p.dir, 'node_modules'), { recursive: true, force: true });
    const manifest = JSON.parse(readFileSync(join(p.dir, 'package.json'), 'utf8'));
    manifest.dependencies['fixture-tool'] = 'workspace:^';
    const commit = p.commit({ 'package.json': JSON.stringify(manifest) }, 'manifest differs from frozen lock');
    let mismatch = '';
    let status: number | null | undefined;
    try {
      execFileSync(process.execPath, [p.script, ...args], { cwd: p.dir, stdio: 'pipe' });
    } catch (error) {
      const failure = error as { status?: number | null; stderr?: Buffer };
      status = failure.status;
      mismatch = failure.stderr?.toString() ?? '';
    }
    expect(status).toBe(45);
    expect(existsSync(join(p.dir, 'node_modules', 'fixture-tool'))).toBe(false);
    expect(mismatch).toMatch(/frozen lock.*match manifest/i);
    writeFileSync(p.trace, '');
    const result = await p.probe(commit);
    expect(
      p
        .lines()
        .some(
          line =>
            line.startsWith('install ') && line.includes('--frozen-lockfile') && line.includes('--ignore-scripts'),
        ),
    ).toBe(true);
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    expect(result.error).toBeTruthy();
    expect(frozenMismatchDiagnostic(result)).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);
