import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { controllerHome } from '../dist/store/event-log.js';

// One-shot AC-8 measurement: histories are isolated copies of the locked legacy fixture.
const root = mkdtempSync(join(tmpdir(), 'apos-historical-bench-'));
const binary = resolve('dist/cli.js');
const fixture = resolve('src/e2e/fixtures/historical-lock-d92a558.tar.gz');
const gitBinary = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
const clock = join(root, 'clock.cjs');
writeFileSync(
  clock,
  `const RealDate = Date; global.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : ['2026-12-08T16:00:00Z'])); } static now() { return new RealDate('2026-12-08T16:00:00Z').valueOf(); } };\n`,
);

function prepare(size, withOrigins) {
  const base = mkdtempSync(join(root, 'history-'));
  execFileSync('tar', ['-xzf', fixture, '-C', base]);
  const repo = join(base, 'project');
  const oldHome = join(base, 'home');
  const homeRoot = join(base, 'controller');
  const home = controllerHome(repo, homeRoot);
  mkdirSync(dirname(home), { recursive: true });
  renameSync(oldHome, home);
  const artifacts = join(base, 'artifacts');
  const git = (...args) =>
    execFileSync(
      gitBinary,
      ['-C', repo, '-c', 'user.name=Benchmark', '-c', 'user.email=bench@local.invalid', ...args],
      { encoding: 'utf8' },
    ).trim();
  const path = 'tests/acceptance/one.test.cjs';
  const bytes = readFileSync(join(repo, path));
  const hash = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(join(repo, 'src/two.cjs'), 'module.exports=()=>4;\n');
  git('add', '--', 'src/two.cjs');
  git('commit', '-q', '-m', 'benchmark candidate');
  const candidate = git('rev-parse', 'HEAD');
  const meta = JSON.parse(readFileSync(join(base, 'meta.json'), 'utf8'));
  const original = readFileSync(join(home, 'events/GOAL-1.jsonl'), 'utf8').trim().split('\n');
  if (withOrigins)
    for (let n = 1; n < size; n++) {
      const id = `GOAL-H${n}`;
      const events = original.map(line => {
        const event = JSON.parse(JSON.stringify(JSON.parse(line).event).replaceAll('GOAL-1', id));
        event.id = randomUUID();
        if (event.type === 'tests-locked')
          Object.assign(event.data, { commit: meta.one.lock, files: { [path]: hash }, asserts: { [path]: 1 } });
        return event;
      });
      let previous = '0'.repeat(64);
      const lines = events.map(event => {
        const next = createHash('sha256').update(previous).update(JSON.stringify(event)).digest('hex');
        const line = JSON.stringify({ event, prev: previous, hash: next });
        previous = next;
        return line;
      });
      writeFileSync(join(home, 'events', `${id}.jsonl`), `${lines.join('\n')}\n`);
      cpSync(join(home, 'sources/GOAL-1'), join(home, 'sources', id), { recursive: true });
    }
  else rmSync(join(home, 'events/GOAL-1.jsonl'));
  rmSync(join(home, 'state.sqlite'), { force: true });
  mkdirSync(artifacts);
  const shim = join(base, 'bin');
  const counter = join(base, 'git-count');
  mkdirSync(shim);
  writeFileSync(join(shim, 'git'), `#!/bin/sh\nprintf '1\\n' >> '${counter}'\nexec '${gitBinary}' "$@"\n`, {
    mode: 0o755,
  });
  return { repo, homeRoot, artifacts, candidate, shim, counter };
}

function run(p, args) {
  const env = {
    ...process.env,
    APOS_HOME: p.homeRoot,
    APOS_ARTIFACTS: p.artifacts,
    NODE_NO_WARNINGS: '1',
    PATH: `${p.shim}:${process.env.PATH}`,
    NODE_OPTIONS: `--require=${clock}`,
  };
  delete env.npm_config_call;
  const start = performance.now();
  const result = spawnSync(process.execPath, [binary, '--repo', p.repo, ...args, '--json'], { env, encoding: 'utf8' });
  const elapsed = performance.now() - start;
  if (result.status !== 0) throw new Error(`${args.join(' ')} failed: ${result.stdout}\n${result.stderr}`);
  return { elapsed, json: JSON.parse(result.stdout) };
}

try {
  const sizes = [];
  for (const goals of [1, 10, 100]) {
    const withHistory = prepare(goals, true);
    const without = prepare(goals, false);
    const audit = run(withHistory, ['tests', 'audit-history', '--commit', withHistory.candidate]);
    const gitProcesses = readFileSync(withHistory.counter, 'utf8').trim().split('\n').length;
    const gateWithout = run(without, ['package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', without.candidate]);
    const gateWith = run(withHistory, ['package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', withHistory.candidate]);
    sizes.push({
      goals,
      uniqueFiles: audit.json.uniqueFiles,
      uniqueBytes: audit.json.uniqueBytes,
      gitProcesses,
      auditElapsedMs: audit.elapsed,
      gateElapsedMsWithout: gateWithout.elapsed,
      gateElapsedMsWith: gateWith.elapsed,
    });
  }
  const path = resolve('benchmark/evidence/historical-lock.json');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ sizes }, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ sizes }, null, 2)}\n`);
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
