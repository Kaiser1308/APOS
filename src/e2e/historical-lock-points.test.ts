import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  ONE_TEST,
  approveSetup,
  branchCommit,
  brief,
  closedThenLocked,
  goalOneClosed,
  goalTwoLocked,
  historicalLines,
  lockGoal,
  names,
  openHistProject,
  packageGate,
  parseJson,
  returns,
  selectAndPlan,
  sha256,
  startGoal,
  stub,
  testFile,
  testerCommit,
  violationsOf,
  weakenedOne,
  type Project,
  type Violation,
} from './historical-lock.test-support.js';

/**
 * GOAL-HIST-001 AC-5: the historical check runs at every point where a candidate commit is accepted, whatever the
 * later Goal's setup: the initial tests submit (before any lock), tests revise, lead activate-how, package submit for a
 * setup-less Goal and for a smaller floor, the Multi-WP integration gate, outcome close, and the post-merge gate of
 * outcome close --merge-to against the target's obligations too.
 */
const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const TWO = {
  path: 'tests/acceptance/two.test.cjs',
  name: 'two returns exactly 4',
  module: 'two.cjs',
  expr: 'assert.equal(value(),4);',
};

/** The violations name the origin Goal, its lock commit and the path. */
const naming = (violations: Violation[] | undefined, origin: string, lock: string, path: string) =>
  (violations ?? []).some(item => item.originGoal === origin && item.lockCommit === lock && item.path === path);

describe('historical lock at every acceptance point', () => {
  it('AC5 tests submit is refused before any lock when the tester commit weakens an ancestor locked test', async () => {
    const p = await openHistProject(dirs);
    const one = await goalOneClosed(p);
    await startGoal(p, 'GOAL-2', { module: 'two.cjs', value: 4 });
    const commit = testerCommit(p, 'GOAL-2', TWO, { [ONE_TEST]: weakenedOne() });
    const text = await p.invoke('tests', 'submit', 'GOAL-2', '--commit', commit);
    expect(text.code).not.toBe(0);
    expect(names(historicalLines(text.text), 'GOAL-1', one.lock, ONE_TEST)).toBe(true);
    const json = await p.invoke('tests', 'submit', 'GOAL-2', '--commit', commit, '--json');
    expect(json.code).not.toBe(0);
    expect(naming(violationsOf(parseJson(json.text)), 'GOAL-1', one.lock, ONE_TEST)).toBe(true);
    // Nothing was locked.
    expect(await p.status('GOAL-2')).toBe('testing');
  }, 300_000);

  it('AC5 tests revise is refused when the revision changes an ancestor locked test', async () => {
    const { p, one, two } = await closedThenLocked(dirs);
    const revision = p.commit(
      { [ONE_TEST]: weakenedOne(), [TWO.path]: `${testFile(TWO.name, TWO.module, TWO.expr)}// clarified\n` },
      'GOAL-2 revision that also weakens GOAL-1',
    );
    const said = await p.invoke('tests', 'revise', 'GOAL-2', '--commit', revision, '--reason', 'clarify the test');
    expect(said.code, brief(said.text)).not.toBe(0);
    expect(names(historicalLines(said.text), 'GOAL-1', one.lock, ONE_TEST)).toBe(true);
    expect(JSON.stringify((await p.show('GOAL-2')).lockSummary ?? '').includes(two.lock)).toBe(true);
  }, 300_000);

  it('AC5 lead activate-how does not activate a staged HOW candidate that changes an ancestor locked test', async () => {
    const { p, one, two } = await closedThenLocked(dirs);
    const candidate = p.commit({ [ONE_TEST]: weakenedOne() }, 'HOW candidate that weakens GOAL-1');
    const plan = JSON.parse(readFileSync(join(p.root, 'GOAL-2.plan.1.json'), 'utf8')) as Record<string, unknown>;
    // The recorded plan carries the brief's digest; a new HOW may change only its paths, stubs, entries and approach.
    const sourceSha256 = sha256(readFileSync(join(p.root, 'GOAL-2.brief.md')));
    const paths = [...(plan.paths as string[]), 'docs/**'];
    const file = p.scratch('GOAL-2.plan.2.json', JSON.stringify({ ...plan, version: 2, paths, sourceSha256 }));
    const staged = await p.invoke(
      'lead',
      'stage-how',
      'GOAL-2',
      '--file',
      file,
      '--commit',
      candidate,
      '--reason',
      'pivot',
    );
    const shown = parseJson((await p.invoke('lead', 'show-how', 'GOAL-2', '--json')).text);
    const id = typeof shown?.candidateId === 'string' ? shown.candidateId : 'none';
    const activated = await p.invoke('lead', 'activate-how', 'GOAL-2', '--candidate', id);
    expect(staged.code !== 0 || activated.code !== 0).toBe(true);
    const lines = historicalLines(`${staged.text}\n${activated.text}`);
    expect(names(lines, 'GOAL-1', one.lock, ONE_TEST)).toBe(true);
    expect(JSON.stringify((await p.show('GOAL-2')).lockSummary ?? '').includes(two.lock)).toBe(true);
  }, 300_000);

  it('AC5 a goal approved with no setup in a project whose only setup is a risk setup is red naming GOAL-A', async () => {
    // GOAL-2 is approved with --no-setup while the project has no setup; then the only setup ever approved is a risk
    // setup (schemaVersion 3), under which GOAL-1 locks, delivers and closes. GOAL-2's delivery comes later.
    const p = await openHistProject(dirs, { schemaVersion: 3 }, false);
    const goalTwo = { module: 'two.cjs', value: 4, noSetup: true };
    await startGoal(p, 'GOAL-2', { ...goalTwo, approveOnly: true });
    await approveSetup(p);
    const one = await goalOneClosed(p, 'GOAL-1', '1');
    await selectAndPlan(p, 'GOAL-2', goalTwo);
    const delivery = p.commit({ 'src/two.cjs': returns(4), [ONE_TEST]: weakenedOne() }, 'GOAL-2 delivery, no setup');
    const gate = await packageGate(p, 'GOAL-2', delivery);
    expect(gate.code).not.toBe(0);
    expect(naming(gate.violations, 'GOAL-1', one.lock, ONE_TEST)).toBe(true);
  }, 300_000);

  it('AC5 a goal pinned to a setup version whose floor omits the layer of T is red naming GOAL-A', async () => {
    const p = await openHistProject(dirs);
    const one = await goalOneClosed(p);
    // Setup v2: the same layers, but the floor runs L1 only, so the layer that holds T never runs.
    await approveSetup(p, { floor: { submit: ['L1'], integrate: ['L1'], close: ['L1'] } });
    await startGoal(p, 'GOAL-2', { module: 'two.cjs', value: 4, setupVersion: '2' });
    const two = await lockGoal(p, 'GOAL-2', TWO);
    const delivery = branchCommit(p, 'goal-2', two.lock, { 'src/two.cjs': returns(4), [ONE_TEST]: weakenedOne() });
    const gate = await packageGate(p, 'GOAL-2', delivery);
    expect(gate.code).not.toBe(0);
    expect(naming(gate.violations, 'GOAL-1', one.lock, ONE_TEST)).toBe(true);
  }, 300_000);

  it('AC5 the integration gate is red when only the integration commit changes T', async () => {
    const p = await openHistProject(dirs);
    const one = await goalOneClosed(p);
    const { locked } = await multiWpLocked(p, 'GOAL-2');
    const doneA = branchCommit(p, 'wp-a', locked, { 'src/wa.cjs': returns(10) });
    const doneB = branchCommit(p, 'wp-b', locked, { 'src/wb.cjs': returns(20) });
    expect((await packageGate(p, 'GOAL-2', doneA, 'WP-A')).code).toBe(0);
    expect((await packageGate(p, 'GOAL-2', doneB, 'WP-B')).code).toBe(0);
    // The Lead's integration merge also rewrites GOAL-1's test; neither package touched it.
    p.git('checkout', '-q', '-B', 'integration', 'wp-a');
    p.git('merge', '-q', '--no-edit', 'wp-b');
    const integration = p.commit({ [ONE_TEST]: weakenedOne() }, 'integration resolves and weakens GOAL-1');
    const said = await p.invoke(
      'integration',
      'gate',
      'GOAL-2',
      '--commit',
      integration,
      '--reason',
      'merge of WP-A and WP-B',
      '--json',
    );
    expect(said.code).not.toBe(0);
    expect(naming(violationsOf(parseJson(said.text)), 'GOAL-1', one.lock, ONE_TEST)).toBe(true);
  }, 300_000);

  it('AC5 outcome close is red for a change that no earlier gate accepted', async () => {
    const p = await openHistProject(dirs);
    // GOAL-3's tester commit is on main, but GOAL-3 does not lock it yet.
    await startGoal(p, 'GOAL-3', { module: 'three.cjs', value: 3 });
    const D = 'tests/acceptance/three.test.cjs';
    const testerThree = testerCommit(p, 'GOAL-3', {
      path: D,
      name: 'three returns exactly 3',
      module: 'three.cjs',
      expr: 'assert.equal(value(),3);',
    });
    const two = await goalTwoLocked(p);
    // GOAL-2's delivery rewrites GOAL-3's future oracle; no lock covers it yet, so its package gate is green.
    const delivery = branchCommit(p, 'goal-2', two.lock, {
      'src/two.cjs': returns(4),
      [D]: testFile('three returns exactly 3', 'three.cjs', 'assert.ok(true);'),
    });
    await p.must('package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', delivery);
    expect(await p.status('GOAL-2')).toBe('verified');
    // Then GOAL-3 locks its commit, which is an ancestor of GOAL-2's delivery: close must not let the change through.
    await p.must('tests', 'submit', 'GOAL-3', '--commit', testerThree);
    const text = await p.invoke('outcome', 'close', 'GOAL-2', ...p.human);
    expect(text.code).not.toBe(0);
    expect(await p.status('GOAL-2')).toBe('verified');
    expect(names(historicalLines(text.text), 'GOAL-3', testerThree, D)).toBe(true);
    const json = await p.invoke('outcome', 'close', 'GOAL-2', '--json', ...p.human);
    expect(naming(violationsOf(parseJson(json.text)), 'GOAL-3', testerThree, D)).toBe(true);
    expect(await p.status('GOAL-2')).toBe('verified');
  }, 300_000);

  it('AC5 the post-merge gate enforces the target obligations and leaves the goal unclosed', async () => {
    const p = await openHistProject(dirs);
    const U = 'tests/acceptance/u.test.cjs';
    const head = '// u: a shared test file\n// a\n// b\n// c\n// d\n// e\n// f\n';
    const body =
      "const {test}=require('node:test');const assert=require('node:assert/strict');\ntest('u base',()=>assert.equal(1,1));\n";
    p.commit({ [U]: `${head}${body}` }, 'a shared test file');
    const two = await goalTwoLocked(p);
    // GOAL-2's branch edits the top of U; no lock covers U on that branch.
    const delivery = branchCommit(p, 'goal-2', two.lock, {
      'src/two.cjs': returns(4),
      [U]: `${head.replace('a shared test file', 'a shared test file, edited by GOAL-2')}${body}`,
    });
    await p.must('package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', delivery);
    expect(await p.status('GOAL-2')).toBe('verified');
    // Meanwhile the target gains GOAL-3's lock of U, which appends its own test at the bottom.
    p.git('checkout', '-q', 'main');
    await startGoal(p, 'GOAL-3', { module: 'three.cjs', value: 3 });
    const three = await lockGoal(
      p,
      'GOAL-3',
      {
        path: 'tests/acceptance/three.test.cjs',
        name: 'three returns exactly 3',
        module: 'three.cjs',
        expr: 'assert.equal(value(),3);',
      },
      {
        [U]: `${head}${body}test('u three',()=>assert.equal(require('../../src/three.cjs')(),3));\n`,
        [`.apos/goals/GOAL-3/tests.json`]: JSON.stringify([
          {
            acceptanceId: 'AC-1',
            part: 'app',
            layer: 'L2',
            testIds: ['tests/acceptance/three.test.cjs::three returns exactly 3', `${U}::u three`],
          },
        ]),
      },
    );
    // GOAL-3 is delivered on main, so the merge commit's own tests are green.
    p.commit({ 'src/three.cjs': returns(3) }, 'GOAL-3 delivery on main');
    // A clean merge: GOAL-2's edit at the top and GOAL-3's test at the bottom both land in U.
    const said = await p.invoke('outcome', 'close', 'GOAL-2', '--merge-to', 'main', '--json', ...p.human);
    const merged = spawnSync('git', ['-C', p.dir, 'show', `main:${U}`], { encoding: 'utf8' }).stdout;
    expect(merged.includes('edited by GOAL-2') && merged.includes('u three')).toBe(true);
    expect(await p.status('GOAL-2')).not.toBe('closed');
    expect(naming(violationsOf(parseJson(said.text)), 'GOAL-3', three.lock, U)).toBe(true);
  }, 300_000);
});

/** A Multi-WP Goal with two packages (WP-A: wa.cjs, WP-B: wb.cjs), its two tests locked; returns the lock commit. */
async function multiWpLocked(p: Project, id: string) {
  const text = 'Return 10 from wa and 20 from wb.';
  const brief = p.scratch(`${id}.brief.md`, `${text}\n`);
  const check = (name: string, module: string, value: number) => ({
    id: name,
    kind: 'command',
    command: `node -e "require('node:assert/strict').equal(require('./src/${module}')(),${value})"`,
    expect: 'pass',
  });
  const criterion = (ac: string, checkId: string) => ({
    id: ac,
    text,
    requirementIds: ['R-1'],
    checkIds: [checkId],
    given: 'a module',
    when: 'called',
    then: 'returns the exact number',
  });
  const goal = {
    id,
    version: 1,
    outcome: text,
    requirements: [{ id: 'R-1', sourceSpan: 'line 1', text, disposition: 'acceptance' }],
    scope: ['src/**', 'tests/**'],
    exclusions: [],
    acceptance: [criterion('AC-1', 'CHK-A'), criterion('AC-2', 'CHK-B')],
    checks: [check('CHK-A', 'wa.cjs', 10), check('CHK-B', 'wb.cjs', 20)],
    dependencies: [],
  };
  await p.must('goal', 'create', '--file', p.scratch(`${id}.goal.json`, JSON.stringify(goal)), '--source', brief);
  await p.must('goal', 'approve', id, '--size', 'M', '--max-minutes', '600', '--max-attempts', '10', ...p.human);
  await p.must('goal', 'select', id, ...p.human);
  const plan = {
    id: `EXEC-${id}`,
    version: 1,
    goalId: id,
    goalVersion: 1,
    mode: 'multi-wp',
    approach: 'two modules',
    rationale: 'two modules, two owners',
    splitRationale: 'the modules share nothing',
    estimatedCost: { wallMinutes: 90 },
    risks: [],
    baseCommit: p.head(),
    entries: ['src/wa.cjs', 'src/wb.cjs'],
    acceptanceMapping: [
      { acceptanceId: 'AC-1', verification: 'node tests' },
      { acceptanceId: 'AC-2', verification: 'node tests' },
    ],
    verificationStrategy: 'locked acceptance tests, then the integration gate',
  };
  await p.must('lead', 'propose', '--file', p.scratch(`${id}.plan.1.json`, JSON.stringify(plan)));
  const wp = (pkg: string, ac: string, checkId: string, module: string) => ({
    id: pkg,
    goalId: id,
    goalVersion: 1,
    version: 1,
    owner: pkg.toLowerCase(),
    outcome: `${pkg} done`,
    scope: [pkg],
    exclusions: [],
    dependencies: [],
    interfaces: [`${pkg}-api@v1`],
    acceptance: [{ id: `${pkg}-AC`, text: 'works', goalAcceptanceId: ac, checkIds: [checkId] }],
    integration: 'the Lead merges the two branches',
    paths: [`src/${module}`],
    stubPaths: [`src/${module}`],
  });
  for (const item of [wp('WP-A', 'AC-1', 'CHK-A', 'wa.cjs'), wp('WP-B', 'AC-2', 'CHK-B', 'wb.cjs')])
    await p.must(
      'package',
      'add',
      '--file',
      p.scratch(`${id}.${item.id}.json`, JSON.stringify(item)),
      '--reason',
      'split',
    );
  await p.must('lead', 'commit', id);
  const locked = p.commit(
    {
      'tests/acceptance/wa.test.cjs': testFile('wa returns 10', 'wa.cjs', 'assert.equal(value(),10);'),
      'tests/acceptance/wb.test.cjs': testFile('wb returns 20', 'wb.cjs', 'assert.equal(value(),20);'),
      'src/wa.cjs': stub,
      'src/wb.cjs': stub,
      [`.apos/goals/${id}/tests.json`]: JSON.stringify([
        { acceptanceId: 'AC-1', part: 'app', layer: 'L2', testIds: ['tests/acceptance/wa.test.cjs::wa returns 10'] },
        { acceptanceId: 'AC-2', part: 'app', layer: 'L2', testIds: ['tests/acceptance/wb.test.cjs::wb returns 20'] },
      ]),
    },
    `${id} tests and stubs`,
  );
  await p.must('tests', 'submit', id, '--commit', locked);
  return { locked };
}
