import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';

test('a clean build produces an installable package without repository state', { timeout: 240_000 }, async t => {
  const root = resolve(import.meta.dirname, '..');
  const temp = mkdtempSync(join(tmpdir(), 'apos~package-'));
  const source = join(temp, 'source');
  const prefix = join(temp, 'prefix');
  const project = join(temp, 'project');
  const home = join(temp, 'controller-home');
  const env = { ...process.env, APOS_HOME: home };
  const run = (command, args, cwd, input) =>
    execFileSync(command, args, { cwd, input, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  const npm = (...args) => run(process.execPath, [process.env.npm_execpath, ...args], source);
  try {
    mkdirSync(source);
    mkdirSync(project);
    const files = run('git', ['ls-files', '-co', '--exclude-standard', '-z'], root).split('\0').filter(Boolean);
    for (const file of new Set(files)) {
      const from = join(root, file);
      if (!existsSync(from)) continue;
      const to = join(source, file);
      mkdirSync(dirname(to), { recursive: true });
      cpSync(from, to);
    }
    npm('ci', '--no-audit', '--no-fund');
    // A rebuild behind an existing `npm link` must leave the bin runnable (#168).
    npm('run', 'build');
    if (process.platform !== 'win32')
      assert.notEqual(statSync(join(source, 'dist', 'cli.js')).mode & 0o111, 0, 'dist/cli.js is not executable');
    rmSync(join(source, 'dist'), { recursive: true, force: true });
    writeFileSync(join(source, '.env'), 'not for distribution');
    writeFileSync(join(source, 'scripts', 'secret-token.txt'), 'not for distribution');
    const packed = JSON.parse(npm('pack', '--json', '--pack-destination', temp))[0];
    const paths = packed.files.map(file => file.path);
    assert.ok(paths.includes('dist/cli.js'));
    assert.ok(paths.includes('skills/apos-core/SKILL.md'));
    assert.ok(paths.includes('scripts/go-junit/main.go'));
    assert.ok(paths.some(path => path.startsWith('catalog/')));
    assert.ok(!paths.includes('.env') && !paths.includes('scripts/secret-token.txt'));
    assert.ok(
      !paths.some(path => path.startsWith('.apos/') || path.startsWith('.agents/') || path.startsWith('.claude/')),
    );
    assert.ok(
      paths.every(
        path =>
          /^(dist|skills|catalog)\//.test(path) ||
          ['scripts/go-junit/main.go', 'package.json', 'README.md', 'LICENSE'].includes(path),
      ),
    );
    assert.deepEqual(JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')).engines, { node: '>=24' });
    const stale = join(source, 'dist', 'stale-sentinel.js');
    writeFileSync(stale, 'user data');
    assert.throws(() => npm('pack', '--json', '--pack-destination', temp), /dist/);
    assert.equal(readFileSync(stale, 'utf8'), 'user data');
    rmSync(stale);
    npm('install', '--no-audit', '--no-fund', '--prefix', prefix, join(temp, packed.filename));
    const cli = join(prefix, 'node_modules', 'apos', 'dist', 'cli.js');
    const shim = join(prefix, 'node_modules', '.bin', process.platform === 'win32' ? 'apos.cmd' : 'apos');
    const runShim = (args = ['--help'], cwd = project) =>
      process.platform === 'win32'
        ? execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${shim}" ${args.join(' ')}"`], {
            cwd,
            env,
            encoding: 'utf8',
            windowsVerbatimArguments: true,
          })
        : run(shim, args, cwd);
    assert.match(runShim(), /Usage: apos/);
    run('git', ['init', '-q'], project);
    assert.match(run(process.execPath, [cli, 'init'], project), /Initialized/);
    assert.match(run(process.execPath, [cli, 'skills-check'], project), /match/);
    writeFileSync(join(project, 'package.json'), '{"name":"fixture","version":"1.0.0"}\n');
    assert.match(run(process.execPath, [cli, 'setup', 'draft'], project), /app/);
    assert.match(
      readFileSync(join(project, '.apos', 'project.yaml'), 'utf8'),
      /https:\/\/github\.com\/Kaiser1308\/APOS\/blob\/main\/docs\/setup\.md.*current main.*network.*may differ/,
    );
    assert.doesNotMatch(readFileSync(join(prefix, 'node_modules', 'apos', 'README.md'), 'utf8'), /\]\(docs\/setup\.md/);
    assert.match(
      readFileSync(join(prefix, 'node_modules', 'apos', 'README.md'), 'utf8'),
      /\]\(https:\/\/github\.com\/Kaiser1308\/APOS\/blob\/main\/docs\/catalog\.md\)/,
    );
    const packagedReadme = readFileSync(join(prefix, 'node_modules', 'apos', 'README.md'), 'utf8');
    for (const [, target] of packagedReadme.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
      if (!target.startsWith('#'))
        assert.match(target, /^https:\/\//, `packaged README target is not hosted: ${target}`);
    }
    assert.match(packagedReadme, /\]\(https:\/\/github\.com\/Kaiser1308\/APOS\/blob\/[a-f0-9]{40}\/docs\/guide\.md/);
    assert.match(
      packagedReadme,
      /\]\(https:\/\/raw\.githubusercontent\.com\/Kaiser1308\/APOS\/[a-f0-9]{40}\/docs\/assets\/workflow\.gif\)/,
    );
    await t.test('packaged init preserves local agent instructions and repairs missing entrypoints', () => {
      const repo = join(temp, 'agent-project');
      mkdirSync(repo);
      run('git', ['init', '-q'], repo);
      const agents = join(repo, 'AGENTS.md');
      const claude = join(repo, 'CLAUDE.md');
      const custom = join(repo, '.agents', 'skills', 'apos-lead', 'SKILL.md');
      mkdirSync(dirname(custom), { recursive: true });
      writeFileSync(agents, 'Local agent instructions.\n');
      writeFileSync(claude, 'Local Claude instructions.\n');
      writeFileSync(custom, 'Local lead customization.\n');
      const init = runShim(['init'], repo);
      assert.match(init, /apos-lead\/SKILL.md: differs/);
      assert.equal(readFileSync(custom, 'utf8'), 'Local lead customization.\n');
      assert.match(readFileSync(agents, 'utf8'), /Local agent instructions\.[\s\S]*apos:begin/);
      assert.match(readFileSync(agents, 'utf8'), /\.apos\/skills\/<role>\.md/);
      assert.match(readFileSync(claude, 'utf8'), /Local Claude instructions\.[\s\S]*@AGENTS\.md/);
      const worker = join(repo, '.agents', 'skills', 'apos-worker', 'SKILL.md');
      const managed = join(repo, '.apos', 'skills', 'worker.md');
      const sourceSkill = readFileSync(join(prefix, 'node_modules', 'apos', 'skills', 'apos-worker', 'SKILL.md'));
      assert.deepEqual(readFileSync(managed), sourceSkill);
      rmSync(worker);
      writeFileSync(managed, 'Outdated managed copy.\n');
      const beforeCheck = readFileSync(agents);
      const check = runShim(['skills-check'], repo);
      assert.match(check, /apos-lead\/SKILL.md: differs/);
      assert.match(check, /apos-worker\/SKILL.md: missing/);
      assert.deepEqual(readFileSync(agents), beforeCheck);
      assert.equal(readFileSync(custom, 'utf8'), 'Local lead customization.\n');
      assert.equal(readFileSync(managed, 'utf8'), 'Outdated managed copy.\n');
      assert.ok(!existsSync(worker));
      assert.match(runShim(['init'], repo), /apos-lead\/SKILL.md: differs/);
      assert.deepEqual(readFileSync(worker), sourceSkill);
      assert.deepEqual(readFileSync(managed), sourceSkill);
      assert.deepEqual(readFileSync(agents), beforeCheck);
      assert.equal(readFileSync(custom, 'utf8'), 'Local lead customization.\n');
      assert.match(readFileSync(claude, 'utf8'), /Local Claude instructions\.[\s\S]*@AGENTS\.md/);
    });
    await t.test('installed Go parser reads a real Go source', t => {
      if (spawnSync('go', ['version']).error?.code === 'ENOENT') {
        assert.notEqual(process.env.APOS_PACKAGE_REQUIRE_GO, '1', 'Go toolchain is required in CI');
        return t.skip('Go toolchain is not installed');
      }
      const adapter = join(prefix, 'node_modules', 'apos', 'scripts', 'go-junit', 'main.go');
      const parsed = JSON.parse(
        run('go', ['run', adapter, '--imports'], project, 'package example\nimport "testing"\n'),
      );
      assert.equal(parsed.package, 'example');
      assert.ok(parsed.imports.includes('testing'));
    });
    await t.test('installed Go catalog probes a Go project', t => {
      if (spawnSync('go', ['version']).error?.code === 'ENOENT') {
        assert.notEqual(process.env.APOS_PACKAGE_REQUIRE_GO, '1', 'Go toolchain is required in CI');
        return t.skip('Go toolchain is not installed');
      }
      if (spawnSync('gotestsum', ['--version']).error?.code === 'ENOENT') {
        assert.notEqual(process.env.APOS_PACKAGE_REQUIRE_GO, '1', 'gotestsum is required in CI');
        return t.skip('gotestsum is not installed');
      }
      const goProject = join(temp, 'go-project');
      mkdirSync(goProject);
      run('git', ['init', '-q'], goProject);
      writeFileSync(join(goProject, 'go.mod'), 'module example.com/fixture\n\ngo 1.24\n');
      writeFileSync(join(goProject, 'calc.go'), 'package fixture\nfunc Add(a, b int) int { return a+b }\n');
      writeFileSync(
        join(goProject, 'calc_test.go'),
        'package fixture\nimport "testing"\nfunc TestAdd(t *testing.T) { if Add(1,2)!=3 { t.Fatal("bad") } }\n',
      );
      run(process.execPath, [cli, 'init'], goProject);
      assert.match(run(process.execPath, [cli, 'setup', 'draft'], goProject), /app/);
      const yaml = createRequire(cli)('yaml');
      const setupPath = join(goProject, '.apos', 'project.yaml');
      const setup = yaml.parse(readFileSync(setupPath, 'utf8'));
      assert.equal(setup.parts.app.stack, 'go');
      delete setup.parts.app.layers.L0;
      delete setup.parts.app.layers.L5;
      writeFileSync(setupPath, yaml.stringify(setup));
      run('git', ['add', '.'], goProject);
      run(
        'git',
        ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Go fixture'],
        goProject,
      );
      const result = run(process.execPath, [cli, 'setup', 'probe', '--commit', 'HEAD'], goProject);
      assert.match(result, /app\.L1 go-unit/);
      assert.match(result, /probe passed/);
    });
    const goal = join(project, 'goal.json');
    const brief = join(project, 'brief.md');
    cpSync(join(source, 'examples', 'ts-orders', 'goal.json'), goal);
    writeFileSync(brief, 'Fixture brief for a draft Goal.\n');
    run(process.execPath, [cli, 'goal', 'create', '--file', goal, '--source', brief], project);
    assert.match(run(process.execPath, [cli, 'goal', 'show', 'GOAL-001'], project), /GOAL-001/);

    // Two synthetic versions of this same build exercise npm replacement, not cross-release compatibility.
    const manifestPath = join(source, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const originalVersion = manifest.version;
    manifest.version = '999.0.0';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const newer = JSON.parse(npm('pack', '--json', '--pack-destination', temp))[0];
    const installedManifest = join(prefix, 'node_modules', 'apos', 'package.json');
    const version = () => JSON.parse(readFileSync(installedManifest, 'utf8')).version;
    const snapshot = path => {
      const entries = readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      return Object.fromEntries(
        entries.map(entry => {
          const child = join(path, entry.name);
          return [entry.name, entry.isDirectory() ? snapshot(child) : readFileSync(child)];
        }),
      );
    };
    const projectPaths = ['.apos', '.agents', '.claude', 'AGENTS.md', 'CLAUDE.md'];
    const projectContents = projectPaths.map(file => {
      const path = join(project, file);
      return file.endsWith('.md') ? readFileSync(path) : snapshot(path);
    });
    const homes = readdirSync(join(home, 'projects')).filter(name =>
      existsSync(join(home, 'projects', name, 'events', 'GOAL-001.jsonl')),
    );
    assert.equal(homes.length, 1);
    const controller = join(home, 'projects', homes[0]);
    assert.match(readFileSync(join(controller, 'events', 'GOAL-001.jsonl'), 'utf8'), /goal-drafted/);
    assert.equal(readFileSync(join(controller, 'sources', 'GOAL-001', 'v1.md'), 'utf8'), readFileSync(brief, 'utf8'));
    const controllerContents = snapshot(home);
    const assertDataUnchanged = () => {
      projectPaths.forEach((file, index) => {
        const path = join(project, file);
        assert.deepEqual(file.endsWith('.md') ? readFileSync(path) : snapshot(path), projectContents[index]);
      });
      assert.deepEqual(snapshot(home), controllerContents);
    };
    // The installed package reports its build identity; packed outside a Git checkout, the commit is unknown.
    const identity = v =>
      new RegExp(`^${v.replace(/\./g, '\\.')} \\(commit unknown, built \\d{4}-\\d\\d-\\d\\dT[^)]+\\)$`);
    assert.equal(version(), originalVersion);
    assert.match(runShim(['--version']).trim(), identity(originalVersion));
    npm('install', '--no-audit', '--no-fund', '--prefix', prefix, join(temp, newer.filename));
    assert.equal(version(), '999.0.0');
    assert.match(runShim(['--version']).trim(), identity('999.0.0'));
    assert.match(runShim(), /Usage: apos/);
    assert.match(run(process.execPath, [cli, 'skills-check'], project), /match/);
    assertDataUnchanged();
    assert.match(run(process.execPath, [cli, 'goal', 'show', 'GOAL-001'], project), /GOAL-001/);
    npm('install', '--no-audit', '--no-fund', '--prefix', prefix, join(temp, packed.filename));
    assert.equal(version(), originalVersion);
    assert.match(runShim(['--version']).trim(), identity(originalVersion));
    assert.match(runShim(), /Usage: apos/);
    assert.match(run(process.execPath, [cli, 'skills-check'], project), /match/);
    assertDataUnchanged();
    assert.match(run(process.execPath, [cli, 'goal', 'show', 'GOAL-001'], project), /GOAL-001/);
    npm('uninstall', '--no-audit', '--no-fund', '--prefix', prefix, 'apos');
    assert.ok(!existsSync(cli));
    assert.ok(!existsSync(shim));
    assertDataUnchanged();
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
