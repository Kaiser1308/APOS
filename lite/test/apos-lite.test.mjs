// Tests for lite/bin/apos-lite.mjs. Fixtures are written to temp dirs at run time, so no broken Go or TS file is
// ever committed where the repo's own tsc, eslint or prettier would read it.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, '..', 'bin', 'apos-lite.mjs');
const REPO_NODE_MODULES = join(here, '..', '..', 'node_modules');
const hasGo = spawnSync('go', ['version'], { shell: process.platform === 'win32' }).status === 0;
const hasTsc = existsSync(join(REPO_NODE_MODULES, 'typescript', 'bin', 'tsc'));
const TIMEOUT = 180_000;

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    // Remove the node_modules junction first so a recursive delete can never walk into the repo's own node_modules.
    const link = join(dir, 'node_modules');
    if (existsSync(link)) {
      try {
        unlinkSync(link);
      } catch {
        rmdirSync(link); // a Windows junction
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }
});

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function project(files) {
  const dir = mkdtempSync(join(tmpdir(), 'apos-lite-'));
  dirs.push(dir);
  write(dir, files);
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 'lite@example.invalid');
  git(dir, 'config', 'user.name', 'lite');
  git(dir, 'config', 'core.autocrlf', 'false');
  return dir;
}

function write(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
}

function commitAll(dir, message = 'fixture') {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
}

function run(dir, ...args) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, GOFLAGS: '-mod=mod', GOTOOLCHAIN: 'local', GOWORK: 'off' },
  });
  return { code: result.status, out: `${result.stdout}${result.stderr}` };
}

function results(dir) {
  const sha = git(dir, 'rev-parse', 'HEAD');
  return JSON.parse(readFileSync(join(dir, '.apos-lite', 'results', `${sha}.json`), 'utf8'));
}

const step = (report, name) => report.steps.find(s => s.name === name);

// --- Go fixture: module example.com/shop, parent package shop, child package shop/price.
const GO = {
  'go.mod': 'module example.com/shop\n\ngo 1.21\n',
  'shop.go': 'package shop\n\nimport "example.com/shop/price"\n\nfunc Total(n int) int { return price.Of(n) }\n',
  'price/price.go': 'package price\n\nfunc Of(n int) int { return n * 10 }\n',
  'price/price_test.go':
    'package price\n\nimport "testing"\n\nfunc TestOf(t *testing.T) {\n\tif Of(2) != 20 {\n\t\tt.Fatal("want 20")\n\t}\n}\n',
};

function lockedGoProject() {
  const dir = project(GO);
  expect(run(dir, 'init').code).toBe(0);
  commitAll(dir);
  const lock = run(dir, 'lock', 'price/price_test.go');
  expect(lock.code, lock.out).toBe(0);
  return dir;
}

describe.skipIf(!hasGo)('check on a Go repo', () => {
  it(
    'is green on a clean repo and records HEAD sha, dirty flag and every step',
    () => {
      const dir = lockedGoProject();
      const { code, out } = run(dir, 'check');
      expect(code, out).toBe(0);
      const report = results(dir);
      expect(report.sha).toBe(git(dir, 'rev-parse', 'HEAD'));
      expect(report.dirty).toBe(false);
      expect(report.ok).toBe(true);
      expect(step(report, 'lock').status).toBe('pass');
      expect(step(report, 'locked-tests').status).toBe('pass');
      expect(out).toContain('| build |');
    },
    TIMEOUT,
  );

  it(
    'is red when the parent package does not compile while the locked child test is green (gitea case)',
    () => {
      const dir = lockedGoProject();
      write(dir, { 'shop.go': 'package shop\n\nfunc Total(n int) int { return missing(n) }\n' });
      commitAll(dir, 'break parent');
      const { code, out } = run(dir, 'check');
      expect(code, out).not.toBe(0);
      const report = results(dir);
      expect(step(report, 'locked-tests').status).toBe('pass');
      expect(report.steps.filter(s => s.kind === 'build').some(s => s.status === 'fail')).toBe(true);
    },
    TIMEOUT,
  );

  it(
    'is red when a _test.go file of another package does not compile (go build skips test files)',
    () => {
      const dir = lockedGoProject();
      write(dir, {
        'cart/cart.go': 'package cart\n\nfunc Count() int { return 1 }\n',
        'cart/cart_test.go': 'package cart\n\nimport "testing"\n\nfunc TestCount(t *testing.T) { _ = Count(1) }\n',
      });
      commitAll(dir, 'broken test file');
      const { code, out } = run(dir, 'check');
      expect(code, out).not.toBe(0);
      expect(step(results(dir), 'build: go vet -atomic ./...').status).toBe('fail');
    },
    TIMEOUT,
  );

  it(
    'is red when a locked test file is modified',
    () => {
      const dir = lockedGoProject();
      write(dir, { 'price/price_test.go': 'package price\n\nimport "testing"\n\nfunc TestOf(t *testing.T) {}\n' });
      commitAll(dir, 'weaken test');
      const { code, out } = run(dir, 'check');
      expect(code, out).not.toBe(0);
      expect(step(results(dir), 'lock').status).toBe('fail');
      expect(out).toContain('price/price_test.go');
    },
    TIMEOUT,
  );

  it(
    'is red when a locked test file is deleted',
    () => {
      const dir = lockedGoProject();
      unlinkSync(join(dir, 'price', 'price_test.go'));
      commitAll(dir, 'drop test');
      const { code, out } = run(dir, 'check');
      expect(code, out).not.toBe(0);
      expect(step(results(dir), 'lock').status).toBe('fail');
      expect(out).toContain('missing');
    },
    TIMEOUT,
  );

  it(
    'stays green when a worker adds a new test file',
    () => {
      const dir = lockedGoProject();
      write(dir, {
        'price/extra_test.go':
          'package price\n\nimport "testing"\n\nfunc TestZero(t *testing.T) {\n\tif Of(0) != 0 {\n\t\tt.Fatal("want 0")\n\t}\n}\n',
      });
      commitAll(dir, 'more tests');
      const { code, out } = run(dir, 'check');
      expect(code, out).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'cannot be narrowed: a config that names one package still builds the whole repo',
    () => {
      const dir = lockedGoProject();
      const configPath = join(dir, '.apos-lite', 'config.json');
      const config = JSON.parse(readFileSync(configPath, 'utf8'));
      config.build = ['go build ./price/...'];
      writeFileSync(configPath, JSON.stringify(config, null, 2));
      write(dir, { 'shop.go': 'package shop\n\nfunc Total(n int) int { return missing(n) }\n' });
      commitAll(dir, 'narrow and break');
      const { code, out } = run(dir, 'check');
      expect(code, out).not.toBe(0);
      expect(step(results(dir), 'build: go build ./...').status).toBe('fail');
    },
    TIMEOUT,
  );

  it(
    'rejects config keys that would scope the check to some paths',
    () => {
      const dir = lockedGoProject();
      const configPath = join(dir, '.apos-lite', 'config.json');
      const config = JSON.parse(readFileSync(configPath, 'utf8'));
      config.paths = ['price'];
      writeFileSync(configPath, JSON.stringify(config, null, 2));
      commitAll(dir, 'scope');
      const { code, out } = run(dir, 'check');
      expect(code).not.toBe(0);
      expect(out).toContain('paths');
    },
    TIMEOUT,
  );

  it(
    'reports a dirty worktree in the result',
    () => {
      const dir = lockedGoProject();
      write(dir, { 'notes.txt': 'wip\n' });
      run(dir, 'check');
      expect(results(dir).dirty).toBe(true);
    },
    TIMEOUT,
  );
});

describe('lock', () => {
  it('hashes files with LF line endings so a CRLF checkout keeps the same hash', () => {
    const dir = project({ 'a_test.go': 'line1\nline2\n' });
    run(dir, 'init');
    commitAll(dir);
    expect(run(dir, 'lock', 'a_test.go').code).toBe(0);
    write(dir, { 'a_test.go': 'line1\r\nline2\r\n' });
    const report = run(dir, 'check', '--only-lock');
    expect(report.code, report.out).toBe(0);
  });

  it('commits the locked files and lock.json', () => {
    const dir = project({ 't/a.test.ts': 'x\n' });
    run(dir, 'init');
    commitAll(dir);
    expect(run(dir, 'lock', 't/a.test.ts').code).toBe(0);
    const lock = JSON.parse(readFileSync(join(dir, '.apos-lite', 'lock.json'), 'utf8'));
    expect(Object.keys(lock.files)).toEqual(['t/a.test.ts']);
    expect(git(dir, 'status', '--porcelain')).toBe('');
    expect(git(dir, 'log', '-1', '--format=%s')).toContain('lock');
  });

  it('refuses to change the hash of an already locked file without --update', () => {
    const dir = project({ 'a_test.go': 'one\n' });
    run(dir, 'init');
    commitAll(dir);
    run(dir, 'lock', 'a_test.go');
    write(dir, { 'a_test.go': 'two\n' });
    const again = run(dir, 'lock', 'a_test.go');
    expect(again.code).not.toBe(0);
    expect(again.out).toContain('--update');
    expect(run(dir, 'lock', '--update', 'a_test.go').code).toBe(0);
  });

  it('warns, naming file and commit, when a locked hash was changed or dropped after the first lock', () => {
    const dir = project({ 'a_test.go': 'one\n', 'b_test.go': 'b\n' });
    run(dir, 'init');
    commitAll(dir);
    run(dir, 'lock', 'a_test.go', 'b_test.go');
    let report = run(dir, 'check', '--only-lock');
    expect(report.out).not.toContain('relocked');
    write(dir, { 'a_test.go': 'weaker\n' });
    expect(run(dir, 'lock', '--update', 'a_test.go').code).toBe(0);
    report = run(dir, 'check', '--only-lock');
    expect(report.code, report.out).toBe(0);
    expect(report.out).toContain('a_test.go: relocked');
    expect(report.out).not.toContain('b_test.go: relocked');
    const lockFile = join(dir, '.apos-lite', 'lock.json');
    const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
    delete lock.files['b_test.go'];
    writeFileSync(lockFile, JSON.stringify(lock));
    report = run(dir, 'check', '--only-lock');
    expect(report.out).toContain('b_test.go: removed from lock');
  });

  it('refuses a file outside the repo or missing', () => {
    const dir = project({ 'a_test.go': 'x\n' });
    run(dir, 'init');
    commitAll(dir);
    expect(run(dir, 'lock', 'nope_test.go').code).not.toBe(0);
    expect(run(dir, 'lock', '../outside_test.go').code).not.toBe(0);
  });
});

describe('init', () => {
  const detect = files => {
    const dir = project(files);
    const { code, out } = run(dir, 'init');
    expect(code, out).toBe(0);
    return { config: JSON.parse(readFileSync(join(dir, '.apos-lite', 'config.json'), 'utf8')), out };
  };

  it('detects Go', () => {
    const { config, out } = detect({ 'go.mod': 'module x\n' });
    expect(config.stacks).toEqual(['go']);
    expect(config.test).toEqual(['go test ./...']);
    expect(out).toContain('go build ./...');
  });

  it('detects TypeScript with pnpm and vitest', () => {
    const { config, out } = detect({
      'package.json': JSON.stringify({ scripts: { test: 'vitest run' }, devDependencies: { vitest: '1' } }),
      'pnpm-lock.yaml': '',
      'tsconfig.json': '{}',
    });
    expect(config.stacks).toEqual(['node']);
    expect(config.test).toEqual(['pnpm test']);
    expect(config.lockedTest).toEqual({ node: 'pnpm exec vitest run {files}' });
    expect(out).toContain('tsc --noEmit -p tsconfig.json');
  });

  it('detects yarn and npm', () => {
    expect(detect({ 'package.json': '{"scripts":{"test":"jest"}}', 'yarn.lock': '' }).config.test).toEqual([
      'yarn test',
    ]);
    expect(detect({ 'package.json': '{"scripts":{"test":"node --test"}}' }).config.test).toEqual(['npm test']);
  });

  it('detects Python, Maven and Gradle', () => {
    expect(detect({ 'pyproject.toml': '[project]\nname="x"\n' }).config.stacks).toEqual(['python']);
    expect(detect({ 'pom.xml': '<project/>' }).out).toContain('mvn -q test-compile');
    expect(detect({ 'build.gradle.kts': '' }).out).toContain('testClasses');
  });

  it('detects several stacks in one repo', () => {
    expect(detect({ 'go.mod': 'module x\n', 'package.json': '{}', 'tsconfig.json': '{}' }).config.stacks).toEqual([
      'go',
      'node',
    ]);
  });

  it('works from a directory with no package.json (the file is plain ESM)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'apos-lite-bare-'));
    dirs.push(dir);
    const { code, out } = run(dir, '--help');
    expect(code, out).toBe(0);
    expect(out).toContain('apos-lite');
  });
});

describe.skipIf(!hasTsc)('check on a TypeScript repo', () => {
  const TS = {
    'package.json': JSON.stringify({ name: 'shop', private: true, type: 'module', scripts: { test: 'node --test' } }),
    'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: 'NodeNext' } }),
    'src/price.ts': 'export function of(n: number): number {\n  return n * 10;\n}\n',
    'src/cart.ts': "import { of } from './price.js';\nexport const total = (n: number): number => of(n);\n",
    'test/price.test.mjs':
      "import test from 'node:test';\nimport assert from 'node:assert';\ntest('of', () => assert.equal(2 * 10, 20));\n",
  };

  function tsProject() {
    const dir = project(TS);
    symlinkSync(REPO_NODE_MODULES, join(dir, 'node_modules'), 'junction');
    write(dir, { '.gitignore': 'node_modules\n' });
    expect(run(dir, 'init').code).toBe(0);
    commitAll(dir);
    expect(run(dir, 'lock', 'test/price.test.mjs').code).toBe(0);
    return dir;
  }

  it(
    'is green when everything typechecks',
    () => {
      const dir = tsProject();
      const { code, out } = run(dir, 'check');
      expect(code, out).toBe(0);
    },
    TIMEOUT,
  );

  it(
    'is red when a file no test touches has a type error',
    () => {
      const dir = tsProject();
      write(dir, {
        'src/cart.ts': "import { of } from './price.js';\nexport const total = (n: number): string => of(n);\n",
      });
      commitAll(dir, 'type error');
      const { code, out } = run(dir, 'check');
      expect(code, out).not.toBe(0);
      expect(step(results(dir), 'locked-tests').status).toBe('pass');
      expect(step(results(dir), 'build: npx --no-install tsc --noEmit -p tsconfig.json').status).toBe('fail');
    },
    TIMEOUT,
  );
});
