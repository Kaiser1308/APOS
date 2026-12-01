import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

test('a clean build produces an installable package without repository state', { timeout: 120_000 }, () => {
  const root = resolve(import.meta.dirname, '..');
  const temp = mkdtempSync(join(tmpdir(), 'apos-package-'));
  const source = join(temp, 'source');
  const prefix = join(temp, 'prefix');
  const project = join(temp, 'project');
  const run = (command, args, cwd) =>
    execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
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
    run('npm', ['ci', '--no-audit', '--no-fund'], source);
    const packed = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', temp], source))[0];
    const paths = packed.files.map(file => file.path);
    assert.ok(paths.includes('dist/cli.js'));
    assert.ok(paths.includes('skills/apos-core/SKILL.md'));
    assert.ok(paths.some(path => path.startsWith('catalog/')));
    assert.ok(
      !paths.some(path => path.startsWith('.apos/') || path.startsWith('.agents/') || path.startsWith('.claude/')),
    );
    assert.ok(
      paths.every(
        path => /^(dist|skills|catalog)\//.test(path) || ['package.json', 'README.md', 'LICENSE'].includes(path),
      ),
    );
    assert.deepEqual(JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')).engines, { node: '>=24' });
    run('npm', ['install', '--no-audit', '--no-fund', '--prefix', prefix, join(temp, packed.filename)], temp);
    const cli = join(prefix, 'node_modules', 'apos', 'dist', 'cli.js');
    assert.match(run(process.execPath, [cli, '--help'], project), /Usage: apos/);
    run('git', ['init', '-q'], project);
    assert.match(run(process.execPath, [cli, 'init'], project), /Initialized/);
    assert.match(run(process.execPath, [cli, 'skills-check'], project), /match/);
    writeFileSync(join(project, 'package.json'), '{"name":"fixture","version":"1.0.0"}\n');
    assert.match(run(process.execPath, [cli, 'setup', 'draft'], project), /app/);
    run('npm', ['install', '--no-audit', '--no-fund', '--prefix', prefix, join(temp, packed.filename)], temp);
    assert.match(run(process.execPath, [cli, '--help'], project), /Usage: apos/);
    run('npm', ['uninstall', '--no-audit', '--no-fund', '--prefix', prefix, 'apos'], temp);
    assert.ok(!existsSync(cli));
    assert.ok(existsSync(join(project, '.apos', 'project.yaml')));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
