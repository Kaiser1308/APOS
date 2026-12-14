#!/usr/bin/env node
// apos-lite: three commands, zero dependencies, one file (Node >= 20).
//   init   detect the stack(s) and write .apos-lite/config.json
//   lock   record sha256 of acceptance test files in .apos-lite/lock.json and commit them
//   check  whole-repo build/typecheck + lock hashes + locked tests + declared test suites
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const USAGE = `apos-lite <command>

  init [--force]                 detect the stack, write .apos-lite/config.json, print the plan
  lock [--update] [--no-commit] <file>...
                                 lock acceptance test files (sha256) and commit them with lock.json
  check [--only-lock]            build/typecheck the whole repo, verify the lock, run locked tests and
                                 the declared suites; write .apos-lite/results/<sha>.json; exit 1 if red
`;
const CONFIG_KEYS = ['version', 'stacks', 'build', 'test', 'lockedTest', 'timeoutSeconds'];
const STACKS = ['go', 'node', 'python', 'maven', 'gradle'];
const WIN = process.platform === 'win32';
const PY = WIN ? 'python' : 'python3';
const SKIP_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build', 'target', 'venv']);

class UsageError extends Error {}

function main(argv) {
  const [command, ...args] = argv;
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(USAGE);
    return 0;
  }
  if (command === 'init') return init(args);
  if (command === 'lock') return lock(args);
  if (command === 'check') return check(args);
  throw new UsageError(`unknown command: ${command}\n\n${USAGE}`);
}

// ---------- repo and stack detection ----------

function sh(cmd, cwd, timeoutSeconds) {
  const started = Date.now();
  const r = spawnSync(cmd, {
    cwd,
    shell: true,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    timeout: timeoutSeconds ? timeoutSeconds * 1000 : undefined,
  });
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}`;
  const code = r.status ?? (r.signal ? `signal ${r.signal}` : 'error');
  return { code, output, ms: Date.now() - started };
}

function gitOut(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

function repoRoot() {
  const top = gitOut(process.cwd(), ['rev-parse', '--show-toplevel']);
  return top ? resolve(top) : process.cwd();
}

const has = (root, name) => existsSync(join(root, name));
const readText = (root, name) => (has(root, name) ? readFileSync(join(root, name), 'utf8') : '');

function readPackageJson(root) {
  try {
    return JSON.parse(readText(root, 'package.json') || '{}');
  } catch {
    return {};
  }
}

function detectStacks(root) {
  const stacks = [];
  if (has(root, 'go.mod') || has(root, 'go.work')) stacks.push('go');
  if (has(root, 'package.json') || has(root, 'tsconfig.json')) stacks.push('node');
  if (['pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt'].some(f => has(root, f))) stacks.push('python');
  if (has(root, 'pom.xml')) stacks.push('maven');
  if (['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'].some(f => has(root, f)))
    stacks.push('gradle');
  return stacks;
}

function packageManager(root) {
  if (has(root, 'pnpm-lock.yaml')) return { pm: 'pnpm', exec: 'pnpm exec' };
  if (has(root, 'yarn.lock')) return { pm: 'yarn', exec: 'yarn' };
  if (has(root, 'bun.lockb') || has(root, 'bun.lock')) return { pm: 'bun', exec: 'bunx' };
  return { pm: 'npm', exec: 'npx --no-install' };
}

function findFiles(root, name, depth = 4, dir = root, found = []) {
  if (depth < 0) return found;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
      findFiles(root, name, depth - 1, join(dir, entry.name), found);
    } else if (entry.name === name) found.push(toPosix(relative(root, join(dir, entry.name))));
  }
  return found;
}

// The whole-repo build of each stack. It is fixed: config.build can add commands, never replace or narrow these.
function builtinBuild(root, stack) {
  if (stack === 'go') return ['go build ./...', 'go vet -atomic ./...'];
  if (stack === 'node') {
    const { pm, exec } = packageManager(root);
    const tsconfigs = has(root, 'tsconfig.json') ? ['tsconfig.json'] : findFiles(root, 'tsconfig.json');
    const cmds = tsconfigs.map(p => `${npxTsc(exec)} --noEmit -p ${p}`);
    if (readPackageJson(root).scripts?.build) cmds.push(`${pm} run build`);
    return cmds;
  }
  if (stack === 'python') {
    const cmds = [`${PY} -m compileall -q -x "(\\.git|\\.venv|venv|node_modules|site-packages)" .`];
    const pyproject = readText(root, 'pyproject.toml');
    if (has(root, 'mypy.ini') || pyproject.includes('[tool.mypy]') || readText(root, 'setup.cfg').includes('[mypy'))
      cmds.push(`${PY} -m mypy .`);
    if (has(root, 'pyrightconfig.json') || pyproject.includes('[tool.pyright]')) cmds.push('npx --no-install pyright');
    return cmds;
  }
  if (stack === 'maven') return [`${wrapper(root, 'mvnw', 'mvn')} -q test-compile`];
  if (stack === 'gradle') return [`${wrapper(root, 'gradlew', 'gradle')} testClasses`];
  return [];
}

// npm's npx resolves the local typescript; the other managers' exec does the same.
const npxTsc = exec => `${exec} tsc`;
const wrapper = (root, script, tool) => (has(root, script) ? (WIN ? script : `./${script}`) : tool);

function defaultTests(root, stack) {
  if (stack === 'go') return ['go test ./...'];
  if (stack === 'node') {
    const script = readPackageJson(root).scripts?.test;
    if (!script || script.includes('no test specified')) return [];
    return [`${packageManager(root).pm} test`];
  }
  if (stack === 'python') {
    const hints = readText(root, 'pyproject.toml') + readText(root, 'requirements.txt') + readText(root, 'setup.cfg');
    return [hints.includes('pytest') || has(root, 'conftest.py') ? `${PY} -m pytest` : `${PY} -m unittest discover`];
  }
  if (stack === 'maven') return [`${wrapper(root, 'mvnw', 'mvn')} -q test`];
  if (stack === 'gradle') return [`${wrapper(root, 'gradlew', 'gradle')} test`];
  return [];
}

function defaultLockedTest(root, stack) {
  if (stack === 'go') return 'go test {packages}';
  if (stack === 'python') return `${PY} -m pytest {files}`;
  if (stack === 'node') {
    const pkg = readPackageJson(root);
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const { exec } = packageManager(root);
    if (deps.vitest) return `${exec} vitest run {files}`;
    if (deps.jest) return `${exec} jest {files}`;
    return 'node --test {files}';
  }
  return null; // maven/gradle: the declared test suite runs the locked tests
}

function stackOfFile(file) {
  if (file.endsWith('.go')) return 'go';
  if (file.endsWith('.py')) return 'python';
  if (/\.(java|kt|kts|groovy|scala)$/.test(file)) return 'jvm';
  return 'node';
}

// ---------- config ----------

const configPath = root => join(root, '.apos-lite', 'config.json');
const lockPath = root => join(root, '.apos-lite', 'lock.json');

function loadConfig(root) {
  if (!existsSync(configPath(root)))
    return { config: null, problems: ['no .apos-lite/config.json: run apos-lite init'] };
  let config;
  try {
    config = JSON.parse(readFileSync(configPath(root), 'utf8'));
  } catch (e) {
    return { config: null, problems: [`config.json is not valid JSON: ${e.message}`] };
  }
  const problems = [];
  for (const key of Object.keys(config))
    if (!CONFIG_KEYS.includes(key))
      problems.push(
        `config.json key "${key}" is not allowed (allowed: ${CONFIG_KEYS.join(', ')}); the check always covers the whole repo`,
      );
  const strings = v => Array.isArray(v) && v.every(s => typeof s === 'string' && s.trim());
  for (const key of ['build', 'test'])
    if (config[key] !== undefined && !strings(config[key])) problems.push(`config.${key} must be a list of commands`);
  if (config.stacks !== undefined && !(strings(config.stacks) && config.stacks.every(s => STACKS.includes(s))))
    problems.push(`config.stacks must be a list of: ${STACKS.join(', ')}`);
  if (config.lockedTest !== undefined && (typeof config.lockedTest !== 'object' || Array.isArray(config.lockedTest)))
    problems.push('config.lockedTest must map a stack (go, node, python) to a command with {files} or {packages}');
  return { config, problems };
}

function plan(root, config) {
  const stacks = [...new Set([...detectStacks(root), ...(config.stacks ?? [])])];
  const build = [...new Set([...stacks.flatMap(s => builtinBuild(root, s)), ...(config.build ?? [])])];
  return { stacks, build, test: config.test ?? [], lockedTest: config.lockedTest ?? {} };
}

// ---------- init ----------

function init(args) {
  const root = repoRoot();
  if (existsSync(configPath(root)) && !args.includes('--force'))
    throw new UsageError('.apos-lite/config.json exists; use --force to rewrite it');
  const stacks = detectStacks(root);
  const lockedTest = {};
  for (const s of stacks) {
    const t = defaultLockedTest(root, s);
    if (t) lockedTest[s] = t;
  }
  const config = { version: 1, stacks, build: [], test: stacks.flatMap(s => defaultTests(root, s)), lockedTest };
  mkdirSync(join(root, '.apos-lite'), { recursive: true });
  writeFileSync(configPath(root), `${JSON.stringify(config, null, 2)}\n`);
  writeFileSync(join(root, '.apos-lite', '.gitignore'), 'results/\n');
  const p = plan(root, config);
  const lines = [
    `apos-lite init: wrote .apos-lite/config.json in ${root}`,
    `stacks: ${stacks.length ? stacks.join(', ') : 'none detected — add whole-repo build commands to config.build'}`,
    'whole-repo build (fixed, always runs; config.build only adds):',
    ...(p.build.length ? p.build.map(c => `  - ${c}`) : ['  (none)']),
    'test suites (config.test, edit to add integration suites):',
    ...(p.test.length ? p.test.map(c => `  - ${c}`) : ['  (none)']),
    'locked tests run with (config.lockedTest):',
    ...(Object.keys(lockedTest).length
      ? Object.entries(lockedTest).map(([s, c]) => `  - ${s}: ${c}`)
      : ['  (by the test suites)']),
    'Check these commands, then commit .apos-lite/.',
  ];
  if (stacks.includes('python'))
    lines.push(
      'note: python compileall only catches syntax errors; mypy/pyright run when the project configures them.',
    );
  process.stdout.write(`${lines.join('\n')}\n`);
  return 0;
}

// ---------- lock ----------

const toPosix = p => p.split(sep).join('/');
const hashFile = file => createHash('sha256').update(readFileSync(file, 'utf8').replace(/\r\n/g, '\n')).digest('hex');

function readLock(root) {
  if (!existsSync(lockPath(root))) return null;
  return JSON.parse(readFileSync(lockPath(root), 'utf8'));
}

function lock(args) {
  const root = repoRoot();
  const update = args.includes('--update');
  const commit = !args.includes('--no-commit');
  const files = args.filter(a => !a.startsWith('--'));
  if (!files.length) throw new UsageError('lock needs at least one test file');
  const current = readLock(root) ?? { version: 1, files: {} };
  const changed = [];
  for (const file of files) {
    const abs = resolve(process.cwd(), file);
    const rel = relative(root, abs);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new UsageError(`${file} is outside the repo ${root}`);
    if (!existsSync(abs) || !statSync(abs).isFile()) throw new UsageError(`${file} does not exist or is not a file`);
    const key = toPosix(rel);
    const hash = hashFile(abs);
    if (current.files[key] && current.files[key] !== hash) changed.push(key);
    current.files[key] = hash;
  }
  if (changed.length && !update)
    throw new UsageError(
      `already locked with another hash: ${changed.join(', ')}\nRe-lock on purpose with --update (Tester only).`,
    );
  current.files = Object.fromEntries(Object.entries(current.files).sort(([a], [b]) => a.localeCompare(b)));
  current.lockedAt = new Date().toISOString();
  mkdirSync(join(root, '.apos-lite'), { recursive: true });
  writeFileSync(lockPath(root), `${JSON.stringify(current, null, 2)}\n`);
  const keys = files.map(f => toPosix(relative(root, resolve(process.cwd(), f))));
  process.stdout.write(`locked ${keys.length} file(s): ${keys.join(', ')}\n`);
  if (commit) {
    const paths = [...keys, '.apos-lite/lock.json'];
    const add = spawnSync('git', ['add', '--', ...paths], { cwd: root, encoding: 'utf8' });
    const msg = `apos-lite: lock acceptance tests\n\n${keys.join('\n')}`;
    const done =
      add.status === 0 &&
      spawnSync('git', ['commit', '-q', '-m', msg, '--', ...paths], { cwd: root, encoding: 'utf8' });
    if (!done || done.status !== 0) {
      process.stderr.write(`git commit failed; commit ${paths.join(' ')} yourself\n${done?.stderr ?? add.stderr}\n`);
      return 1;
    }
    process.stdout.write(`committed ${gitOut(root, ['rev-parse', '--short', 'HEAD'])}\n`);
  }
  return 0;
}

// ---------- check ----------

function lockStep(root) {
  const current = readLock(root);
  if (!current) return { kind: 'lock', name: 'lock', status: 'skip', detail: 'no .apos-lite/lock.json' };
  const problems = [];
  for (const [file, hash] of Object.entries(current.files ?? {})) {
    const abs = join(root, file);
    if (!existsSync(abs)) problems.push(`${file}: missing`);
    else if (hashFile(abs) !== hash) problems.push(`${file}: changed`);
  }
  const n = Object.keys(current.files ?? {}).length;
  if (problems.length) return { kind: 'lock', name: 'lock', status: 'fail', detail: problems.join('\n') };
  const relocks = lockHistory(root, current);
  if (relocks.length)
    return {
      kind: 'lock',
      name: 'lock',
      status: 'warn',
      detail: `${n} file(s) match the lock, but:\n${relocks.join('\n')}`,
    };
  return { kind: 'lock', name: 'lock', status: 'pass', detail: `${n} locked file(s) unchanged` };
}

// The lock can be rewritten inside the same branch (lock --update, or a hand edit). Walk every committed version of
// lock.json, plus the working copy, and name each entry whose hash changed or that disappeared after it was first
// locked, so the Lead and the reviewer can check that only the Tester did it, and why.
function lockHistory(root, current) {
  const log = gitOut(root, ['log', '--reverse', '--format=%H %s', '--', '.apos-lite/lock.json']) ?? '';
  const versions = log
    .split('\n')
    .filter(Boolean)
    .map(line => {
      const [sha, ...subject] = line.split(' ');
      const text = gitOut(root, ['show', `${sha}:.apos-lite/lock.json`]);
      let files = {};
      try {
        files = text ? (JSON.parse(text).files ?? {}) : {};
      } catch {
        files = {};
      }
      return { where: `${sha.slice(0, 10)} "${subject.join(' ')}"`, files };
    });
  versions.push({ where: 'working tree', files: current.files ?? {} });
  const notes = [];
  let previous = {};
  for (const { where, files } of versions) {
    for (const [file, hash] of Object.entries(files)) {
      if (previous[file] && previous[file] !== hash) notes.push(`${file}: relocked with a new hash in ${where}`);
    }
    for (const file of Object.keys(previous))
      if (!(file in files)) notes.push(`${file}: removed from lock in ${where}`);
    previous = files;
  }
  return [...new Set(notes)];
}

function lockedTestCommands(root, p) {
  const files = Object.keys(readLock(root)?.files ?? {}).filter(f => existsSync(join(root, f)));
  const byStack = {};
  for (const f of files) (byStack[stackOfFile(f)] ??= []).push(f);
  const cmds = [];
  const uncovered = [];
  for (const [stack, list] of Object.entries(byStack)) {
    const template = p.lockedTest[stack];
    if (!template) {
      uncovered.push(...list);
      continue;
    }
    const pkgs = [...new Set(list.map(f => (f.includes('/') ? `./${f.slice(0, f.lastIndexOf('/'))}` : '.')))];
    cmds.push(template.replace('{files}', list.map(q).join(' ')).replace('{packages}', pkgs.map(q).join(' ')));
  }
  return { cmds, uncovered };
}

const q = s => (/^[\w./-]+$/.test(s) ? s : `"${s}"`);

function runStep(root, kind, name, cmd, timeout, log) {
  process.stderr.write(`apos-lite: ${name} ...\n`);
  const r = sh(cmd, root, timeout);
  log.push(`### ${name}\n$ ${cmd}\n${r.output}\n[exit ${r.code}, ${r.ms} ms]\n`);
  return {
    kind,
    name,
    command: cmd,
    status: r.code === 0 ? 'pass' : 'fail',
    exitCode: r.code,
    durationMs: r.ms,
    tail: tail(r.output),
  };
}

const tail = (text, n = 40) => text.trimEnd().split('\n').slice(-n).join('\n');

function check(args) {
  const root = repoRoot();
  const sha = gitOut(root, ['rev-parse', 'HEAD']);
  if (!sha) throw new UsageError('check needs a git repo with at least one commit');
  const dirty = (gitOut(root, ['status', '--porcelain', '--untracked-files=normal']) ?? '') !== '';
  const { config, problems } = loadConfig(root);
  const steps = [];
  const log = [];
  if (problems.length) steps.push({ kind: 'config', name: 'config', status: 'fail', detail: problems.join('\n') });
  const p = plan(root, config ?? {});
  const timeout = config?.timeoutSeconds ?? 1800;
  const onlyLock = args.includes('--only-lock');

  if (!onlyLock) {
    if (!p.build.length)
      steps.push({
        kind: 'build',
        name: 'build',
        status: 'fail',
        detail: 'no stack detected and config.build is empty: nothing builds the repo',
      });
    for (const cmd of p.build) steps.push(runStep(root, 'build', `build: ${cmd}`, cmd, timeout, log));
  }
  steps.push(lockStep(root));
  if (!onlyLock) {
    const { cmds, uncovered } = lockedTestCommands(root, p);
    if (!readLock(root))
      steps.push({ kind: 'locked-tests', name: 'locked-tests', status: 'skip', detail: 'nothing locked' });
    else if (uncovered.length && !p.test.length)
      steps.push({
        kind: 'locked-tests',
        name: 'locked-tests',
        status: 'fail',
        detail: `no command runs ${uncovered.join(', ')}`,
      });
    else {
      const runs = cmds.map(cmd => runStep(root, 'locked-tests', 'locked-tests', cmd, timeout, log));
      const failed = runs.find(r => r.status === 'fail');
      const detail = uncovered.length ? `run by the test suites: ${uncovered.join(', ')}` : undefined;
      steps.push(
        failed ?? {
          ...(runs[0] ?? { kind: 'locked-tests', name: 'locked-tests', status: 'pass' }),
          command: cmds.join(' && '),
          detail,
        },
      );
    }
    for (const cmd of p.test) steps.push(runStep(root, 'test', `test: ${cmd}`, cmd, timeout, log));
  }

  const ok = steps.every(s => s.status !== 'fail');
  const report = {
    tool: 'apos-lite',
    version: 1,
    sha,
    dirty,
    ok,
    stacks: p.stacks,
    finishedAt: new Date().toISOString(),
    steps,
  };
  const dir = join(root, '.apos-lite', 'results');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${sha}.json`), `${JSON.stringify(report, null, 2)}\n`);
  writeFileSync(join(dir, `${sha}.log`), log.join('\n'));
  process.stdout.write(markdown(report));
  return ok ? 0 : 1;
}

function markdown(report) {
  const mark = { pass: '✅ pass', fail: '❌ fail', skip: '➖ skip', warn: '⚠️ warn' };
  const rows = report.steps.map(s => {
    const what = s.command ?? s.detail ?? '';
    const time = s.durationMs === undefined ? '' : `${(s.durationMs / 1000).toFixed(1)}s`;
    return `| ${s.kind} | ${mark[s.status]} | ${time} | \`${what.replace(/\n/g, ' ').replace(/\|/g, '\\|')}\` |`;
  });
  const failures = report.steps
    .filter(s => s.status === 'fail' || s.status === 'warn')
    .map(s => `<details><summary>${s.name}</summary>\n\n\`\`\`\n${s.tail ?? s.detail}\n\`\`\`\n</details>`);
  return [
    `## apos-lite check: ${report.ok ? 'PASS' : 'FAIL'}`,
    '',
    `HEAD \`${report.sha}\`${report.dirty ? ' — **worktree dirty: result is not tied to this commit alone**' : ''}; stacks: ${report.stacks.join(', ') || 'none'}`,
    '',
    '| step | result | time | command / detail |',
    '|---|---|---|---|',
    ...rows,
    '',
    ...failures,
    `Full log: \`.apos-lite/results/${report.sha}.log\``,
    '',
  ].join('\n');
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  if (!(e instanceof UsageError)) throw e;
  process.stderr.write(`apos-lite: ${e.message}\n`);
  process.exitCode = 2;
}
