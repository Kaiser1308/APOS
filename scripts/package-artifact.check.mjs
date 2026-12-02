import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';

test('a clean build produces an installable package without repository state', { timeout: 240_000 }, async t => {
  const root = resolve(import.meta.dirname, '..');
  const temp = mkdtempSync(join(tmpdir(), 'apos~package-'));
  const source = join(temp, 'source');
  const prefix = join(temp, 'prefix');
  const project = join(temp, 'project');
  const run = (command, args, cwd, input) =>
    execFileSync(command, args, { cwd, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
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
    assert.match(run(process.execPath, [cli, '--help'], project), /Usage: apos/);
    run('git', ['init', '-q'], project);
    assert.match(run(process.execPath, [cli, 'init'], project), /Initialized/);
    assert.match(run(process.execPath, [cli, 'skills-check'], project), /match/);
    writeFileSync(join(project, 'package.json'), '{"name":"fixture","version":"1.0.0"}\n');
    assert.match(run(process.execPath, [cli, 'setup', 'draft'], project), /app/);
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
    // Two synthetic versions of this same build exercise npm replacement, not cross-release compatibility.
    const manifestPath = join(source, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const originalVersion = manifest.version;
    manifest.version = '999.0.0';
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    const newer = JSON.parse(npm('pack', '--json', '--pack-destination', temp))[0];
    const installedManifest = join(prefix, 'node_modules', 'apos', 'package.json');
    const version = () => JSON.parse(readFileSync(installedManifest, 'utf8')).version;
    const projectFiles = ['.apos/project.yaml', 'AGENTS.md', '.agents/skills/apos-lead/SKILL.md'];
    const contents = projectFiles.map(file => readFileSync(join(project, file)));
    const assertProjectUnchanged = () =>
      projectFiles.forEach((file, index) => assert.deepEqual(readFileSync(join(project, file)), contents[index]));
    assert.equal(version(), originalVersion);
    npm('install', '--no-audit', '--no-fund', '--prefix', prefix, join(temp, newer.filename));
    assert.equal(version(), '999.0.0');
    assert.match(run(process.execPath, [cli, 'skills-check'], project), /match/);
    assertProjectUnchanged();
    npm('install', '--no-audit', '--no-fund', '--prefix', prefix, join(temp, packed.filename));
    assert.equal(version(), originalVersion);
    assert.match(run(process.execPath, [cli, 'skills-check'], project), /match/);
    assertProjectUnchanged();
    npm('uninstall', '--no-audit', '--no-fund', '--prefix', prefix, 'apos');
    assert.ok(!existsSync(cli));
    assertProjectUnchanged();
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
