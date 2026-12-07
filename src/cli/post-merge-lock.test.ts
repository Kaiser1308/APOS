import { afterEach, expect, it } from 'vitest';
import { runCli } from '../cli.js';
import { cleanProjects, lockedProject, setupDocument } from '../app/test-lock.test-support.js';
import { ProjectJournal } from '../store/journal.js';

afterEach(() => {
  process.exitCode = undefined;
  cleanProjects();
});

it.each([
  { file: 'tests/acceptance/calc.t', content: 'case add pass\n', check: 'APOS-LOCKED', status: 'fail' },
  { file: 'tests/infra.cfg', content: 'changed helper\n', check: 'APOS-INFRA', status: 'needs-human' },
])(
  'blocks close when target independently changes locked $file',
  async ({ file, content, check, status }) => {
    const p = await lockedProject();
    p.git('checkout', '-qb', 'worker');
    const delivery = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
    expect((await p.submit(delivery)).result).toBe('green');
    expect(p.state().testLock?.files['tests/acceptance/calc.t']).toBeDefined();
    expect(p.state().testLock?.infra?.['tests/infra.cfg']).toBeDefined();
    p.close();
    p.git('checkout', '-q', 'main');
    p.git('merge', '--ff-only', p.lockCommit);
    p.commit({ [file]: content }, 'target changes locked test asset');
    const output: string[] = [];
    await runCli(
      ['--repo', p.dir, 'outcome', 'close', p.goalId, '--merge-to', 'main', '--on-behalf', 'fixture', '--json'],
      {
        home: p.home,
        gate: { artifactRoot: p.artifacts },
        write: line => output.push(line),
        io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
      },
    );
    const opened = ProjectJournal.open(p.dir, p.home);
    try {
      const state = opened.journal.getGoal(p.goalId)!;
      expect(state.status).toBe('verified');
      expect(state.postMergeGate?.deliveryCommit).toBe(state.merge?.mergeCommit);
      expect(state.postMergeGate?.result).not.toBe('green');
      expect(state.postMergeGate?.checks).toContainEqual(expect.objectContaining({ checkId: check, status }));
    } finally {
      opened.close();
    }
  },
  240_000,
);

it('refuses an ambiguous locked-test report introduced by the target branch', async () => {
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
const impl = fs.existsSync('src/impl.txt') && fs.readFileSync('src/impl.txt', 'utf8').includes('add');
const test = { id: 'tests.acceptance.calc::add', file: 'tests/acceptance/calc.t', status: impl ? 'pass' : 'fail', message: impl ? '' : 'NotImplementedError: add' };
const bad = fs.existsSync('target-red') && impl;
fs.writeFileSync(process.argv[2], JSON.stringify({ tests: bad ? [{ ...test, status: 'fail', message: 'AssertionError: add' }, test] : [test] }));
`;
  const p = await lockedProject({ setup, files: { 'json-runner.cjs': runner } });
  p.git('checkout', '-qb', 'worker');
  const delivery = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  expect((await p.submit(delivery)).result).toBe('green');
  p.close();
  p.git('checkout', '-q', 'main');
  p.commit({ 'target-red': 'yes' }, 'target change');
  const output: string[] = [];
  await runCli(
    ['--repo', p.dir, 'outcome', 'close', p.goalId, '--merge-to', 'main', '--on-behalf', 'fixture', '--json'],
    {
      home: p.home,
      gate: { artifactRoot: p.artifacts },
      write: line => output.push(line),
      io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
    },
  );
  const opened = ProjectJournal.open(p.dir, p.home);
  try {
    const state = opened.journal.getGoal(p.goalId)!;
    expect(state.status).toBe('verified');
    expect(state.merge?.mergeCommit).toBeDefined();
    expect(state.postMergeGate?.deliveryCommit).toBe(state.merge?.mergeCommit);
    expect(state.postMergeGate?.result).not.toBe('green');
    expect(state.postMergeGate?.checks).toContainEqual(
      expect.objectContaining({
        checkId: 'app.L2.acceptance',
        status: 'unverifiable',
        reason: 'duplicate locked test ID tests.acceptance.calc::add in app.L2.acceptance report',
      }),
    );
  } finally {
    opened.close();
  }
}, 240_000);
