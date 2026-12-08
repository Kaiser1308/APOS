import { afterEach, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { runCli } from '../cli.js';
import { cleanProjects, goodTests, ids, lockedProject, mapFor, testingProject } from '../app/test-lock.test-support.js';
import { newEvent } from '../app/events.js';
import { ProjectJournal } from '../store/journal.js';
import { EventLog } from '../store/event-log.js';
import { sourceDigest } from '../domain/gate.js';

afterEach(() => {
  process.exitCode = undefined;
  cleanProjects();
});

it('refuses Goal revision with an active lock even before any test revision is pending', async () => {
  const p = await lockedProject();
  const goal = { ...p.state().spec, source: undefined };
  const goalFile = join(p.dir, 'goal-input.json');
  const source = join(p.dir, 'source-input.md');
  writeFileSync(goalFile, JSON.stringify({ ...goal, version: 2 }));
  writeFileSync(source, 'new source\n');
  p.close();
  await expect(
    runCli(['--repo', p.dir, 'goal', 'revise', '--file', goalFile, '--source', source], {
      home: p.home,
      write: () => undefined,
    }),
  ).rejects.toThrow(/locked tests or a pending test revision/);
}, 60_000);

it('refuses a Goal revision with a pending weaker suite without resetting the lock or writing a source', async () => {
  const p = await testingProject();
  const mapPath = `.apos/goals/${p.goalId}/tests.json`;
  const locked = p.commit({
    ...goodTests(p.goalId),
    'tests/acceptance/calc.t': 'case add needs add\ncase sub needs sub\n',
    [mapPath]: mapFor(p.goalId, [ids.add, ids.sub]),
  });
  expect((await p.service.submit(p.goalId, locked, 'tester')).ok).toBe(true);
  const weak = p.commit({ 'tests/acceptance/calc.t': 'case add needs add\n', [mapPath]: mapFor(p.goalId) });
  p.close();
  const invoke = (...args: string[]) =>
    runCli(['--repo', p.dir, ...args], {
      home: p.home,
      gate: { artifactRoot: p.artifacts },
      write: () => undefined,
      io: { isTTY: false, prompt: async () => '' },
    });
  await invoke('tests', 'revise', p.goalId, '--commit', weak, '--reason', 'remove test');
  expect(process.exitCode).toBe(3);
  process.exitCode = undefined;
  const before = ProjectJournal.open(p.dir, p.home);
  const state = before.journal.getGoal(p.goalId)!;
  const count = before.journal.events(p.goalId).length;
  before.close();
  expect(state.pendingRevision?.commit).toBe(weak);
  const goalFile = join(p.dir, 'revised-goal.json');
  const source = join(p.dir, 'revised-source.md');
  const goal = { ...state.spec, source: undefined };
  writeFileSync(goalFile, JSON.stringify({ ...goal, version: 2 }));
  writeFileSync(source, 'new source\n');
  const log = readFileSync(join(p.home, 'events', `${p.goalId}.jsonl`), 'utf8');
  await expect(invoke('goal', 'revise', '--file', goalFile, '--source', source)).rejects.toThrow(
    /locked tests or a pending test revision/,
  );
  await expect(invoke('tests', 'submit', p.goalId, '--commit', weak)).rejects.toThrow(/already has locked tests/);
  const reopened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(reopened.journal.getGoal(p.goalId)).toEqual(state);
    expect(reopened.journal.events(p.goalId)).toHaveLength(count);
    expect(readFileSync(join(p.home, 'events', `${p.goalId}.jsonl`), 'utf8')).toBe(log);
    expect(existsSync(join(p.home, 'sources', p.goalId, 'v2.md'))).toBe(false);
  } finally {
    reopened.close();
  }
}, 60_000);

it('rechecks the lock inside the journal lock before writing a Goal revision from a stale journal', async () => {
  const p = await testingProject();
  const stale = ProjectJournal.open(p.dir, p.home);
  try {
    const text = 'new source\n';
    const goal = { ...p.state().spec, version: 2, source: { ...p.state().spec.source, sha256: sourceDigest(text) } };
    const candidate = newEvent(p.goalId, 'goal-revised', goal);
    const locked = p.commit(goodTests(p.goalId));
    expect((await p.service.submit(p.goalId, locked, 'tester')).ok).toBe(true);
    expect(() => stale.journal.appendWithSource(candidate, text)).toThrow(/locked tests or a pending test revision/);
    expect(existsSync(join(p.home, 'sources', p.goalId, 'v2.md'))).toBe(false);
    expect(p.state().testLock?.commit).toBe(locked);
  } finally {
    stale.close();
  }
}, 60_000);

it('waits for a concurrent writer and sees its new lock before recording a Goal revision', async () => {
  const p = await testingProject();
  const stale = ProjectJournal.open(p.dir, p.home);
  const text = 'new source\n';
  const goal = { ...p.state().spec, version: 2, source: { ...p.state().spec.source, sha256: sourceDigest(text) } };
  const lockEvent = newEvent(p.goalId, 'tests-locked', {
    commit: p.base,
    files: {},
    asserts: {},
    map: [],
    by: 'fixture-tester',
  });
  const childCode = `
    const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
    const [home, goal, encoded] = process.argv.slice(1);
    const lock = path.join(home, '.apos.lock'), file = path.join(home, 'events', goal + '.jsonl');
    fs.mkdirSync(lock);
    fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({pid: process.pid, token: 'fixture'}));
    process.stdout.write('ready\\n');
    setTimeout(() => {
      const event = JSON.parse(encoded), lines = fs.readFileSync(file, 'utf8').trim().split('\\n');
      const prev = JSON.parse(lines.at(-1)).hash;
      const hash = crypto.createHash('sha256').update(prev).update(JSON.stringify(event)).digest('hex');
      fs.appendFileSync(file, JSON.stringify({event, prev, hash}) + '\\n');
      fs.rmSync(lock, {recursive: true});
    }, 500);
  `;
  const child = spawn(process.execPath, ['-e', childCode, p.home, p.goalId, JSON.stringify(lockEvent)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const [ready] = await once(child.stdout, 'data');
    expect(String(ready)).toContain('ready');
    expect(() => stale.journal.appendWithSource(newEvent(p.goalId, 'goal-revised', goal), text)).toThrow(
      /locked tests or a pending test revision/,
    );
    if (child.exitCode === null) await once(child, 'exit');
    expect(child.exitCode).toBe(0);
    expect(existsSync(join(p.home, 'sources', p.goalId, 'v2.md'))).toBe(false);
    expect(stale.journal.getGoal(p.goalId)?.testLock?.commit).toBe(p.base);
  } finally {
    if (child.exitCode === null) child.kill();
    stale.close();
  }
}, 60_000);

it('allows Goal revision before tests lock', async () => {
  const p = await testingProject();
  const text = 'new source\n';
  const goal = { ...p.state().spec, version: 2, source: { ...p.state().spec.source, sha256: sourceDigest(text) } };
  p.journal.appendWithSource(newEvent(p.goalId, 'goal-revised', goal), text);
  expect(p.state()).toMatchObject({ status: 'draft', spec: { version: 2 } });
}, 60_000);

it('replays historical Goal revision after a test lock using the original transition', async () => {
  const p = await testingProject();
  const locked = p.commit(goodTests(p.goalId));
  expect((await p.service.submit(p.goalId, locked, 'tester')).ok).toBe(true);
  const goal = { ...p.state().spec, version: 2 };
  p.close();
  const event = newEvent(p.goalId, 'goal-revised', goal);
  new EventLog(p.home).append(event);
  const opened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(opened.journal.events(p.goalId).at(-1)).toEqual(event);
    expect(opened.journal.getGoal(p.goalId)).toMatchObject({ status: 'draft', spec: { version: 2 } });
    expect(opened.journal.getGoal(p.goalId)?.testLock).toBeUndefined();
  } finally {
    opened.close();
  }
}, 60_000);
