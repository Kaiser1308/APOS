import { afterEach, expect, it } from 'vitest';
import { runCli } from '../cli.js';
import { cleanProjects, goodTests, testingProject } from '../app/test-lock.test-support.js';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { newEvent } from '../app/events.js';

afterEach(() => {
  process.exitCode = undefined;
  cleanProjects();
});

async function cli() {
  const p = await testingProject();
  p.close();
  const out: string[] = [];
  const invoke = async (...args: string[]) => {
    process.exitCode = undefined;
    await runCli(['--repo', p.dir, ...args], {
      home: p.home,
      gate: { artifactRoot: p.artifacts },
      write: line => out.push(line),
    });
    return process.exitCode as number | undefined;
  };
  return { ...p, out, invoke };
}

it('says there is no lock yet while the Goal is testing, and a package cannot be submitted', async () => {
  const p = await cli();
  await p.invoke('goal', 'show', p.goalId);
  expect(p.out.slice(0, 3)).toEqual([
    `${p.goalId}\ttesting\tcheck in`,
    'setup v1',
    expect.stringContaining('chưa có khoá test') as unknown,
  ]);
  expect(p.out.join('\n')).toContain('Test đã khoá       không có');
  await expect(p.invoke('package', 'submit', p.goalId, 'WP-MAIN', '--commit', p.base)).rejects.toThrow(
    /acceptance tests are not locked yet: run `apos tests submit` first/,
  );
}, 60_000);

it('allows a proposal revision before locking tests', async () => {
  const p = await testingProject();
  const plan = { ...p.state().proposal!, version: 2 };
  p.close();
  const file = join(p.dir, 'plan.json');
  writeFileSync(file, JSON.stringify(plan));
  await expect(
    runCli(['--repo', p.dir, 'lead', 'propose', '--file', file], { home: p.home, write: () => undefined }),
  ).resolves.toBeUndefined();
}, 60_000);

it('rejects both proposal event types while a lock exists, before writing the event', async () => {
  const { lockedProject } = await import('../app/test-lock.test-support.js');
  const p = await lockedProject();
  const plan = { ...p.state().proposal!, version: 2 };
  const count = p.journal.events(p.goalId).length;
  for (const type of ['proposal-drafted', 'proposal-revised'] as const)
    expect(() => p.journal.append(newEvent(p.goalId, type, plan))).toThrow(/locked tests/);
  expect(p.journal.events(p.goalId)).toHaveLength(count);
  expect(p.state().testLock?.commit).toBe(p.lockCommit);
}, 60_000);

it('replays historical proposal revisions that followed a lock unchanged', async () => {
  const { lockedProject } = await import('../app/test-lock.test-support.js');
  const { EventLog } = await import('../store/event-log.js');
  const { ProjectJournal } = await import('../store/journal.js');
  const p = await lockedProject();
  const plan = { ...p.state().proposal!, version: 2 };
  p.close();
  const event = newEvent(p.goalId, 'proposal-revised', plan);
  new EventLog(p.home).append(event);
  const opened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(opened.journal.events(p.goalId).at(-1)).toEqual(event);
    expect(opened.journal.getGoal(p.goalId)).toMatchObject({ status: 'planned', proposal: { version: 2 } });
    expect(opened.journal.getGoal(p.goalId)?.testLock).toBeUndefined();
  } finally {
    opened.close();
  }
}, 60_000);

it('keeps the lock when a Multi-WP package is revised', async () => {
  const { lockedProject } = await import('../app/test-lock.test-support.js');
  const wp = (id: string, paths: string[], acceptance: object[]) => ({
    id,
    goalId: 'GOAL-001',
    goalVersion: 1,
    version: 1,
    owner: 'worker',
    outcome: 'outcome',
    scope: ['scope'],
    exclusions: [],
    dependencies: [],
    interfaces: ['api@v1'],
    acceptance,
    integration: 'integrate',
    paths,
    stubPaths: id === 'WP-01' ? ['src/stub.txt'] : [],
  });
  const first = wp('WP-01', ['src/**', 'tests/unit/**'], [{ id: 'AC', text: 'works', goalAcceptanceId: 'AC-1' }]);
  const second = wp('WP-02', ['other/**'], [{ id: 'LOCAL', text: 'other' }]);
  const p = await lockedProject({ plan: { mode: 'multi-wp' }, packages: [first, second] });
  p.close();
  const file = join(p.dir, 'package.json');
  writeFileSync(file, JSON.stringify({ ...first, version: 2, scope: ['new approach'] }));
  await runCli(['--repo', p.dir, 'package', 'revise', p.goalId, '--file', file, '--reason', 'pivot'], {
    home: p.home,
    write: () => undefined,
  });
  const { ProjectJournal } = await import('../store/journal.js');
  const opened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(opened.journal.getGoal(p.goalId)?.testLock?.commit).toBe(p.lockCommit);
    expect(opened.journal.getGoal(p.goalId)?.packages?.['WP-01']?.spec.version).toBe(2);
  } finally {
    opened.close();
  }
}, 60_000);

it('refuses a bad suite with exit 1 and every problem, then locks a good one and shows it', async () => {
  const p = await cli();
  const bad = p.commit({ ...goodTests(p.goalId), 'tests/acceptance/calc.t': 'case add pass\n' }, 'bad tests');
  expect(await p.invoke('tests', 'submit', p.goalId, '--commit', bad)).toBe(1);
  expect(p.out[0]).toBe(`tests refused on ${bad}: nothing is locked`);
  expect(p.out[1]).toMatch(/already green/);
  p.out.length = 0;
  const good = p.commit(goodTests(p.goalId), 'good tests');
  expect(await p.invoke('tests', 'submit', p.goalId, '--commit', good)).toBeUndefined();
  expect(p.out[0]).toBe('Locked 1 tests in 1 files on ' + good + '. Packages are gated on top of this commit.');
  p.out.length = 0;
  await p.invoke('tests', 'show', p.goalId);
  expect(p.out.join('\n')).toMatch(/khoá test: commit [0-9a-f]{40}, 1 test, 1 file, 1 assert/);
  expect(p.out).toContain('  app.L2: 1 tests');
  expect(p.out).toContain('  AC-1 -> app.L2: tests.acceptance.calc::add');
  p.out.length = 0;
  await p.invoke('goal', 'show', p.goalId);
  expect(p.out[0]).toBe(`${p.goalId}\texecuting\tcheck in`);
}, 90_000);

it('revise: exit 3 with the command to approve when weaker, exit 1 when refused, exit 0 when locked', async () => {
  const { lockedProject, mapFor, ids } = await import('../app/test-lock.test-support.js');
  const p = await lockedProject();
  p.close();
  const out: string[] = [];
  const invoke = async (...args: string[]) => {
    process.exitCode = undefined;
    await runCli(['--repo', p.dir, ...args], {
      home: p.home,
      gate: { artifactRoot: p.artifacts },
      write: line => out.push(line),
    });
    return process.exitCode as number | undefined;
  };
  const revise = (files: Record<string, string>) => {
    p.git('checkout', '-q', '--detach', p.lockCommit);
    return p.commit({ ...files, [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, [ids.add]) }, 'revision');
  };
  const renamed = p.commit(
    {
      'tests/acceptance/calc.t': 'case plus needs add\n',
      [`.apos/goals/${p.goalId}/tests.json`]: mapFor(p.goalId, ['tests.acceptance.calc::plus']),
    },
    'rename',
  );
  p.git('checkout', '-q', '--detach', p.lockCommit);
  expect(await invoke('tests', 'revise', p.goalId, '--commit', renamed, '--reason', 'rename')).toBe(3);
  expect(out.at(-1)).toBe(
    `Approve with: apos exception approve ${p.goalId} --kind tests-weakened --ref ${renamed} --reason <why> (--by agent:<name> | --human), then run this command again.`,
  );
  out.length = 0;
  const green = revise({ 'tests/acceptance/calc.t': 'case add pass\n' });
  expect(await invoke('tests', 'revise', p.goalId, '--commit', green, '--reason', 'x')).toBe(1);
  expect(out[0]).toBe(`tests revision refused on ${green}: nothing changed`);
  out.length = 0;
  const stronger = revise({ 'tests/acceptance/calc.t': 'case add needs add\ncase extra needs add\n' });
  expect(await invoke('tests', 'revise', p.goalId, '--commit', stronger, '--reason', 'more')).toBeUndefined();
  expect(out[0]).toMatch(/^Tests locked on [0-9a-f]{40} \(revision\)/);
  const { ProjectJournal } = await import('../store/journal.js');
  const opened = ProjectJournal.open(p.dir, p.home);
  try {
    const lock = opened.journal.getGoal(p.goalId)?.testLock;
    expect(lock?.commit).toBe(stronger);
    expect(lock?.map).toEqual(JSON.parse(mapFor(p.goalId, [ids.add])));
    expect(lock?.asserts['tests/acceptance/calc.t']).toBe(2);
  } finally {
    opened.close();
  }
}, 240_000);
