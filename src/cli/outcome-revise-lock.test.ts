import { afterEach, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { runCli } from '../cli.js';
import { cleanProjects, lockedProject, testingProject } from '../app/test-lock.test-support.js';
import { newEvent } from '../app/events.js';
import { ProjectJournal } from '../store/journal.js';
import { EventLog } from '../store/event-log.js';
import { gateReport } from '../domain/fixtures.test-support.js';

afterEach(() => {
  process.exitCode = undefined;
  cleanProjects();
});

it('keeps verified state, the lock, event log and repository unchanged when outcome revision is refused', async () => {
  const p = await lockedProject();
  const delivery = p.commit({ 'src/impl.txt': 'add\n' }, 'implement');
  expect((await p.submit(delivery)).result).toBe('green');
  const state = p.state();
  const events = p.journal.events(p.goalId);
  const log = readFileSync(join(p.home, 'events', `${p.goalId}.jsonl`), 'utf8');
  const head = p.git('rev-parse', 'HEAD');
  p.close();
  const invoke = (...args: string[]) =>
    runCli(['--repo', p.dir, ...args], {
      home: p.home,
      write: () => undefined,
      io: { isTTY: false, prompt: async () => '' },
    });
  await expect(invoke('outcome', 'revise', p.goalId)).rejects.toThrow(/Human decision/);
  await expect(invoke('outcome', 'revise', p.goalId, '--on-behalf', 'fixture synthetic decision')).rejects.toThrow(
    /locked tests or a pending test revision/,
  );
  const reopened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(reopened.journal.getGoal(p.goalId)).toEqual(state);
    expect(reopened.journal.events(p.goalId)).toEqual(events);
    expect(readFileSync(join(p.home, 'events', `${p.goalId}.jsonl`), 'utf8')).toBe(log);
    expect(p.git('rev-parse', 'HEAD')).toBe(head);
  } finally {
    reopened.close();
  }
}, 120_000);

it('rechecks a stale journal after another writer locks and verifies the Goal', async () => {
  const p = await testingProject();
  const stale = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    const candidate = newEvent(p.goalId, 'outcome-revised', { confirmation: { by: 'on-behalf', onBehalf: 'fixture' } });
    const { goodTests } = await import('../app/test-lock.test-support.js');
    const lock = p.commit(goodTests(p.goalId));
    expect((await p.service.submit(p.goalId, lock, 'tester')).ok).toBe(true);
    p.journal.append(
      newEvent(p.goalId, 'package-submitted', {
        packageId: 'WP-MAIN',
        version: 1,
        commit: lock,
        base: lock,
        by: 'lead',
      }),
    );
    p.journal.append(
      newEvent(p.goalId, 'package-gate-recorded', {
        packageId: 'WP-MAIN',
        report: { ...gateReport(lock), baseCommit: lock },
      }),
    );
    expect(p.state().status).toBe('verified');
    const script = `
      const fs = require('node:fs'), path = require('node:path');
      const lock = path.join(process.argv[1], '.apos.lock');
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, 'owner.json'), JSON.stringify({pid: process.pid, token: 'fixture'}));
      process.stdout.write('ready\\n');
      setTimeout(() => fs.rmSync(lock, {recursive: true}), 500);
    `;
    const child = spawn(process.execPath, ['-e', script, p.home], { stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      const [ready] = await once(child.stdout, 'data');
      expect(String(ready)).toContain('ready');
      expect(() => stale.journal.append(candidate)).toThrow(/locked tests or a pending test revision/);
      if (child.exitCode === null) await once(child, 'exit');
      expect(child.exitCode).toBe(0);
    } finally {
      if (child.exitCode === null) child.kill();
    }
    expect(stale.journal.getGoal(p.goalId)?.testLock?.commit).toBe(lock);
  } finally {
    stale.close();
  }
}, 60_000);

it('allows outcome revision on a verified Goal without a lock', async () => {
  const p = await testingProject();
  const plan = { ...p.state().proposal!, version: 2 };
  p.journal.append(newEvent(p.goalId, 'proposal-revised', plan));
  p.journal.append(newEvent(p.goalId, 'proposal-approved', { by: 'lead', testing: false }));
  p.journal.append(
    newEvent(p.goalId, 'package-submitted', {
      packageId: 'WP-MAIN',
      version: 1,
      commit: p.base,
      base: p.base,
      by: 'lead',
    }),
  );
  p.journal.append(
    newEvent(p.goalId, 'package-gate-recorded', {
      packageId: 'WP-MAIN',
      report: { ...gateReport(p.base), baseCommit: p.base },
    }),
  );
  expect(p.state().status).toBe('verified');
  p.close();
  await runCli(['--repo', p.dir, 'outcome', 'revise', p.goalId, '--on-behalf', 'fixture synthetic decision'], {
    home: p.home,
    write: () => undefined,
  });
  const reopened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.status).toBe('draft');
  } finally {
    reopened.close();
  }
}, 60_000);

it('replays a historical outcome revision after a lock as originally recorded', async () => {
  const p = await lockedProject();
  const delivery = p.commit({ 'src/impl.txt': 'add\n' }, 'implement');
  expect((await p.submit(delivery)).result).toBe('green');
  p.close();
  const event = newEvent(p.goalId, 'outcome-revised', {
    confirmation: { by: 'on-behalf', onBehalf: 'historical fixture' },
  });
  new EventLog(p.home).append(event);
  const reopened = ProjectJournal.open(p.dir, p.home);
  try {
    expect(reopened.journal.events(p.goalId).at(-1)).toEqual(event);
    expect(reopened.journal.getGoal(p.goalId)?.status).toBe('draft');
    expect(reopened.journal.getGoal(p.goalId)?.testLock).toBeUndefined();
  } finally {
    reopened.close();
  }
}, 120_000);
