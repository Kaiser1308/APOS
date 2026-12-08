import { afterEach, expect, it } from 'vitest';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../cli.js';
import { cleanProjects, lockedProject, setupDocument, RUNNER } from '../app/test-lock.test-support.js';

afterEach(() => {
  process.exitCode = undefined;
  cleanProjects();
});

async function closing(l3Exit: number) {
  const part = setupDocument.parts.app;
  const setup = {
    ...setupDocument,
    parts: {
      app: {
        ...part,
        layers: { ...part.layers, L3: [{ id: 'integ', command: `node -e "process.exit(${l3Exit})"`, format: 'exit' }] },
      },
    },
  };
  const p = await lockedProject({ setup });
  const commit = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  expect((await p.submit(commit)).result).toBe('green');
  p.close();
  const out: string[] = [];
  const invoke = async (...args: string[]) => {
    await runCli(['--repo', p.dir, ...args], {
      home: p.home,
      gate: { artifactRoot: p.artifacts },
      write: line => out.push(line),
      io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
    });
  };
  return { ...p, commit, out, invoke };
}

it('outcome close runs the close-stage layers on the verified commit, then closes', async () => {
  const p = await closing(0);
  await p.invoke('outcome', 'close', p.goalId, '--on-behalf', 'item 1');
  expect(p.out).toContain(`Close-stage layers green on ${p.commit}`);
  expect(p.out.at(-1)).toBe(`close ${p.goalId}`);
  // The Goal's committed record carries the assurance table, with the close stage in it.
  const doc = readFileSync(join(p.dir, '.apos', 'goals', p.goalId, 'assurance.md'), 'utf8');
  expect(doc).toContain(`${p.goalId}  setup v1`);
  expect(doc).toMatch(/Lớp khâu đóng\s+L1 unit ✓ · L2 acceptance ✓ · L3 integ ✓/);
  // goal show prints the same table.
  p.out.length = 0;
  await p.invoke('goal', 'show', p.goalId);
  expect(p.out.join('\n')).toMatch(/Lớp khâu đóng\s+L1 unit ✓ · L2 acceptance ✓ · L3 integ ✓/);
  expect(p.out.join('\n')).toContain('Chỉ có mã thoát');
}, 240_000);

it('refuses to close while a close layer is red, names it, and an agent-approved exception unblocks the same commit', async () => {
  const p = await closing(9);
  await expect(p.invoke('outcome', 'close', p.goalId, '--on-behalf', 'item 1')).rejects.toThrow(
    /app\.L3\.integ fail: app\.L3 integ: exit 9[\s\S]*Outcome revision is unavailable while tests are locked/,
  );
  await p.invoke(
    'exception',
    'approve',
    p.goalId,
    '--kind',
    'floor-reduced',
    '--ref',
    `${p.goalId}:close:L3`,
    '--reason',
    'env down',
    '--by',
    'agent:lead',
  );
  await p.invoke('outcome', 'close', p.goalId, '--on-behalf', 'item 1');
  expect(p.out.at(-1)).toBe(`close ${p.goalId}`);
}, 360_000);

it.each(['omitted', 'reduced', 'flagged'])(
  'outcome close enforces locked tests when the layer is %s and retries when green',
  async variant => {
    const marker = join(tmpdir(), `apos-close-red-${randomUUID()}`);
    try {
      const setup = {
        ...setupDocument,
        floor: { close: variant === 'reduced' ? ['L1', 'L2'] : ['L1'] },
        parts: {
          app: {
            ...setupDocument.parts.app,
            layers: {
              ...setupDocument.parts.app.layers,
              L2: setupDocument.parts.app.layers.L2.map(tool => ({
                ...tool,
                ...(variant === 'flagged' ? { when: 'flag:optional' } : {}),
              })),
            },
          },
        },
      };
      const runner = RUNNER.replace(
        "const impl = fs.existsSync('src/impl.txt')",
        `const mode = fs.existsSync(${JSON.stringify(marker)}) ? fs.readFileSync(${JSON.stringify(marker)}, 'utf8') : '';\nconst impl = mode !== 'red' && fs.existsSync('src/impl.txt')`,
      ).replace(
        "fs.writeFileSync(out, '<testsuite name=\"s\">' + cases + '</testsuite>');",
        `if (dir === 'tests/acceptance' && mode === 'base-unreadable' && !impl.includes('add')) { fs.writeFileSync(out, 'bad report'); process.exit(0); }
if (dir === 'tests/acceptance' && mode === 'base-missing' && !impl.includes('add')) cases = '<testcase classname="other" name="other"/>';
if (dir === 'tests/acceptance' && impl.includes('add')) {
  if (mode === 'skip') cases = '<testcase classname="tests.acceptance.calc" name="add"><skipped/></testcase>';
  if (mode === 'missing') cases = '<testcase classname="other" name="other"/>';
  if (mode === 'unreadable') { fs.writeFileSync(out, 'bad report'); process.exit(0); }
}
fs.writeFileSync(out, '<testsuite name="s">' + cases + '</testsuite>');`,
      );
      const p = await lockedProject({ setup, files: { 'runner.js': runner } });
      const commit = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
      expect((await p.submit(commit)).result).toBe('green');
      p.close();
      const out: string[] = [];
      const close = () =>
        runCli(['--repo', p.dir, 'outcome', 'close', p.goalId, '--on-behalf', 'item 1'], {
          home: p.home,
          gate: { artifactRoot: p.artifacts },
          write: line => out.push(line),
          io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
        });
      if (variant === 'reduced')
        await runCli(
          [
            '--repo',
            p.dir,
            'exception',
            'approve',
            p.goalId,
            '--kind',
            'floor-reduced',
            '--ref',
            `${p.goalId}:close:L2`,
            '--reason',
            'temporary',
            '--by',
            'agent:lead',
          ],
          {
            home: p.home,
            gate: { artifactRoot: p.artifacts },
            write: line => out.push(line),
            io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
          },
        );
      for (const [mode, reason] of [
        ['red', /tests\.acceptance\.calc::add/],
        ['skip', /no test ran|skip/],
        ['missing', /tests\.acceptance\.calc::add/],
        ['unreadable', /report|layer did not run/],
        ['base-unreadable', /lock-commit report unreadable/],
        ['base-missing', /ownership could not be established/],
      ] as const) {
        writeFileSync(marker, mode);
        await expect(close()).rejects.toThrow(reason);
      }
      rmSync(marker);
      await close();
      expect(out.at(-1)).toBe(`close ${p.goalId}`);
    } finally {
      rmSync(marker, { force: true });
    }
  },
  240_000,
);

it.each(['fail-first', 'pass-first'])(
  'refuses ambiguous duplicate locked IDs in one APOS JSON report (%s)',
  async mode => {
    const marker = join(tmpdir(), `apos-close-duplicate-${randomUUID()}`);
    try {
      const setup = {
        ...setupDocument,
        floor: { close: ['L1'] },
        parts: {
          app: {
            ...setupDocument.parts.app,
            layers: {
              ...setupDocument.parts.app.layers,
              L2: [{ id: 'acceptance', command: 'node json-runner.cjs {report}', format: 'apos-json' }],
            },
          },
        },
      };
      const runner = `
const fs = require('fs');
const path = 'tests/acceptance/calc.t';
const impl = fs.existsSync('src/impl.txt') && fs.readFileSync('src/impl.txt', 'utf8').includes('add');
const test = { id: 'tests.acceptance.calc::add', file: path, status: impl ? 'pass' : 'fail', message: impl ? '' : 'NotImplementedError: add' };
let tests = [test];
if (impl && fs.existsSync(${JSON.stringify(marker)})) {
  const red = { ...test, status: 'fail', message: 'AssertionError: add' };
  tests = fs.readFileSync(${JSON.stringify(marker)}, 'utf8') === 'fail-first' ? [red, test] : [test, red];
}
fs.writeFileSync(process.argv[2], JSON.stringify({ tests }));
`;
      const p = await lockedProject({ setup, files: { 'json-runner.cjs': runner } });
      const commit = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
      expect((await p.submit(commit)).result).toBe('green');
      p.close();
      writeFileSync(marker, mode);
      await expect(
        runCli(['--repo', p.dir, 'outcome', 'close', p.goalId, '--on-behalf', 'item 1'], {
          home: p.home,
          gate: { artifactRoot: p.artifacts },
          write: () => {},
          io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
        }),
      ).rejects.toThrow(/duplicate|tests\.acceptance\.calc::add/);
    } finally {
      rmSync(marker, { force: true });
    }
  },
  240_000,
);

it('close preserves overlapping IDs owned by each tool and rejects a missing or unstable owner', async () => {
  const marker = join(tmpdir(), `apos-close-owners-${randomUUID()}`);
  const counter = `${marker}-counter`;
  try {
    const setup = {
      ...setupDocument,
      floor: { close: ['L1'] },
      parts: {
        app: {
          ...setupDocument.parts.app,
          layers: {
            ...setupDocument.parts.app.layers,
            L2: ['a', 'b'].map(id => ({
              id,
              command: `node owners.cjs {report} ${id}`,
              format: 'apos-json',
              runs: 2,
            })),
          },
        },
      },
    };
    const runner = `
const fs = require('fs');
const [out, tool] = process.argv.slice(2);
const impl = fs.existsSync('src/impl.txt') && fs.readFileSync('src/impl.txt', 'utf8').includes('add');
const mode = fs.existsSync(${JSON.stringify(marker)}) ? fs.readFileSync(${JSON.stringify(marker)}, 'utf8') : '';
let status = impl ? 'pass' : 'fail';
if (impl && mode === tool + '-fail') status = 'fail';
if (impl && mode === tool + '-unstable') {
  const count = fs.existsSync(${JSON.stringify(counter)}) ? Number(fs.readFileSync(${JSON.stringify(counter)}, 'utf8')) : 0;
  fs.writeFileSync(${JSON.stringify(counter)}, String(count + 1));
  if (count % 2) status = 'fail';
}
const id = impl && mode === tool + '-missing' ? 'other::test' : 'tests.acceptance.calc::add';
fs.writeFileSync(out, JSON.stringify({ tests: [{ id, status, file: 'tests/acceptance/calc.t', message: status === 'fail' ? 'NotImplementedError: add' : '' }] }));
`;
    const p = await lockedProject({ setup, files: { 'owners.cjs': runner } });
    const commit = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
    expect((await p.submit(commit)).result).toBe('green');
    p.close();
    const output: string[] = [];
    const close = () =>
      runCli(['--repo', p.dir, 'outcome', 'close', p.goalId, '--on-behalf', 'item 1'], {
        home: p.home,
        gate: { artifactRoot: p.artifacts },
        write: line => output.push(line),
        io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
      });
    for (const mode of ['a-fail', 'b-fail', 'a-missing', 'b-missing', 'a-unstable', 'b-unstable']) {
      writeFileSync(marker, mode);
      rmSync(counter, { force: true });
      const detail = mode.endsWith('unstable') ? 'runs disagree' : 'tests\\.acceptance\\.calc::add';
      await expect(close()).rejects.toThrow(new RegExp(`app\\.L2\\.${mode[0]}[\\s\\S]*${detail}`));
      if (mode.endsWith('unstable')) expect(readFileSync(counter, 'utf8')).toBe('2');
    }
    rmSync(marker);
    await close();
    expect(output.at(-1)).toBe(`close ${p.goalId}`);
  } finally {
    rmSync(marker, { force: true });
    rmSync(counter, { force: true });
  }
}, 240_000);

it.each(['missing-tool', 'missing-owner'])(
  'reports %s for a mapped lock at close',
  async kind => {
    const p = await lockedProject();
    const commit = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
    expect((await p.submit(commit)).result).toBe('green');
    const state = p.state();
    const lock = state.testLock!;
    const mapped = lock.map[0]!;
    const entry = kind === 'missing-tool' ? { ...mapped, part: 'absent' } : { ...mapped, testIds: ['missing::id'] };
    const result = p.assurance.layerChecks(
      { ...state, testLock: { ...lock, map: [entry] } },
      {
        stage: 'close',
        scope: p.goalId,
        head: commit,
        base: p.lockCommit,
        changed: ['src/impl.txt'],
      },
    );
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        checkId: 'APOS-LOCKED',
        status: 'unverifiable',
        reason: expect.stringContaining('ownership could not be established'),
      }),
    );
  },
  120_000,
);
