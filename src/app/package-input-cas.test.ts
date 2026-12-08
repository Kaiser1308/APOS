import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolve } from 'node:path';
import { cleanProjects, lockedProject } from './test-lock.test-support.js';
import { ProjectJournal } from '../store/journal.js';
import { EventLog } from '../store/event-log.js';
import { newEvent } from './events.js';
import { sourceDigest } from '../domain/gate.js';
import type { GoalEvent } from '../domain/transitions.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanProjects();
});

beforeAll(() => {
  execFileSync(process.execPath, [resolve('node_modules', 'typescript', 'bin', 'tsc'), '-p', '.']);
}, 180_000);

it('rejects a gate after the Goal state changes and returns to the same value', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  const original = p.gate.runPackage.bind(p.gate);
  const before = p.state();
  try {
    vi.spyOn(p.gate, 'runPackage').mockImplementation((goal, wp, repo, sha, base) => {
      const report = original(goal, wp, repo, sha, base);
      const appetite = before.appetite!;
      other.journal.append(
        newEvent(goal, 'appetite-set', {
          appetite: { ...appetite, maxWallMinutes: appetite.maxWallMinutes + 1 },
          reason: 'fixture',
        }),
      );
      other.journal.append(newEvent(goal, 'appetite-set', { appetite, reason: 'fixture' }));
      expect(other.journal.getGoal(goal)).toEqual(before);
      return report;
    });
    await expect(p.submit(commit)).rejects.toThrow(
      `Goal history changed while the package gate was running for ${p.goalId}; rerun the gate`,
    );
    expect(p.state().status).toBe('executing');
    expect(p.state().testLock).toEqual(before.testLock);
    expect(p.state().appetite).toEqual(before.appetite);
  } finally {
    other.close();
  }
}, 120_000);

it('rejects a report after state changes and returns to its post-submission value', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  const append = p.journal.append.bind(p.journal);
  try {
    vi.spyOn(p.journal, 'append').mockImplementation(event => {
      append(event);
      if (event.type !== 'package-submitted') return;
      const submitted = other.journal.getGoal(p.goalId)!;
      const appetite = submitted.appetite!;
      other.journal.append(
        newEvent(p.goalId, 'appetite-set', {
          appetite: { ...appetite, maxWallMinutes: appetite.maxWallMinutes + 1 },
          reason: 'fixture',
        }),
      );
      other.journal.append(newEvent(p.goalId, 'appetite-set', { appetite, reason: 'fixture' }));
      expect(other.journal.getGoal(p.goalId)).toEqual(submitted);
    });
    await expect(p.submit(commit)).rejects.toThrow(/changed.*gate/i);
    expect(p.state().status).toBe('executing');
    expect(p.state().packages?.['WP-MAIN']?.status).toBe('submitted');
    expect(p.state().testLock?.commit).toBe(p.lockCommit);
  } finally {
    other.close();
  }
}, 120_000);

it('rejects a package result when a pending revision appears during its gate', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  const original = p.gate.runPackage.bind(p.gate);
  try {
    vi.spyOn(p.gate, 'runPackage').mockImplementation((goal, wp, repo, sha, base) => {
      const report = original(goal, wp, repo, sha, base);
      other.journal.append(
        newEvent(goal, 'tests-revision-pending', {
          commit: sha,
          reason: 'fixture',
          problems: ['fixture'],
          by: 'tester',
        }),
      );
      return report;
    });
    const before = p.journal.events(p.goalId).length;
    await expect(p.submit(commit)).rejects.toThrow(/changed.*gate/i);
    expect(p.state().status).toBe('executing');
    expect(p.state().testLock?.commit).toBe(p.lockCommit);
    expect(p.state().pendingRevision?.commit).toBe(commit);
    expect(
      p.journal
        .events(p.goalId)
        .slice(before)
        .map(event => event.type),
    ).toEqual(['tests-revision-pending']);
  } finally {
    other.close();
  }
}, 120_000);

it('rechecks a revision written by another process while the gate is held', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const original = p.gate.runPackage.bind(p.gate);
  vi.spyOn(p.gate, 'runPackage').mockImplementation((goal, wp, repo, sha, base) => {
    const report = original(goal, wp, repo, sha, base);
    const script = `
      import { ProjectJournal } from './dist/store/journal.js';
      import { newEvent } from './dist/app/events.js';
      const [repo, home, goal, commit] = process.argv.slice(1);
      const opened = ProjectJournal.open(repo, home, newEvent);
      opened.journal.append(newEvent(goal, 'tests-revision-pending', { commit, reason: 'fixture', problems: ['fixture'], by: 'tester' }));
      process.stdout.write(String(process.pid));
      opened.close();
    `;
    const pid = execFileSync(process.execPath, ['--input-type=module', '-e', script, repo, p.home, goal, sha], {
      encoding: 'utf8',
    });
    expect(Number(pid)).not.toBe(process.pid);
    return report;
  });
  await expect(p.submit(commit)).rejects.toThrow(/changed.*gate/i);
  expect(p.state().status).toBe('executing');
  expect(p.state().testLock?.commit).toBe(p.lockCommit);
  expect(p.state().pendingRevision?.commit).toBe(commit);
}, 120_000);

it('rejects an ABA history written by another process while the gate is held', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const before = p.state();
  const original = p.gate.runPackage.bind(p.gate);
  vi.spyOn(p.gate, 'runPackage').mockImplementation((goal, wp, repo, sha, base) => {
    const report = original(goal, wp, repo, sha, base);
    const script = `
      import { ProjectJournal } from './dist/store/journal.js';
      import { newEvent } from './dist/app/events.js';
      const [repo, home, goal] = process.argv.slice(1);
      const opened = ProjectJournal.open(repo, home, newEvent);
      const appetite = opened.journal.getGoal(goal).appetite;
      opened.journal.append(newEvent(goal, 'appetite-set', { appetite: { ...appetite, maxWallMinutes: appetite.maxWallMinutes + 1 }, reason: 'fixture' }));
      opened.journal.append(newEvent(goal, 'appetite-set', { appetite, reason: 'fixture' }));
      process.stdout.write(String(process.pid));
      opened.close();
    `;
    const pid = execFileSync(process.execPath, ['--input-type=module', '-e', script, repo, p.home, goal], {
      encoding: 'utf8',
    });
    expect(Number(pid)).not.toBe(process.pid);
    expect(p.state()).toEqual(before);
    return report;
  });
  await expect(p.submit(commit)).rejects.toThrow(/history changed.*gate/i);
  expect(p.state().status).toBe('executing');
  expect(p.state().testLock).toEqual(before.testLock);
  expect(p.state().appetite).toEqual(before.appetite);
}, 120_000);

it('does not record a report if Goal state changes after submission', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  const original = p.journal.append.bind(p.journal);
  try {
    vi.spyOn(p.journal, 'append').mockImplementation(event => {
      original(event);
      if (event.type === 'package-submitted')
        other.journal.append(
          newEvent(p.goalId, 'tests-revision-pending', {
            commit,
            reason: 'fixture',
            problems: ['fixture'],
            by: 'tester',
          }),
        );
    });
    await expect(p.submit(commit)).rejects.toThrow(/changed.*gate/i);
    const events = p.journal.events(p.goalId);
    expect(events.at(-1)?.type).toBe('tests-revision-pending');
    expect(p.state().status).toBe('executing');
    expect(p.state().testLock?.commit).toBe(p.lockCommit);
    expect(readFileSync(join(p.home, 'events', `${p.goalId}.jsonl`), 'utf8')).not.toContain('package-gate-recorded');
  } finally {
    other.close();
  }
}, 120_000);

it('replays an existing submission even if its historical digest does not match', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const event = newEvent(p.goalId, 'package-submitted', {
    packageId: 'WP-MAIN',
    version: 1,
    commit,
    base: p.lockCommit,
    by: 'fixture',
    submissionId: 'fixture',
    expectedGoalStateDigest: sourceDigest(JSON.stringify(p.state())),
    expectedGoalEventsDigest: 'old-digest',
  });
  expect(() => p.journal.append(event)).toThrow(/changed.*gate/i);
  p.close();
  new EventLog(p.home).append(event);
  const reopened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.packages?.['WP-MAIN']?.status).toBe('submitted');
  } finally {
    reopened.close();
  }
}, 120_000);

it('replays after an interruption between the submission and report', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const originalState = p.state();
  const append = p.journal.append.bind(p.journal);
  const spy = vi.spyOn(p.journal, 'append').mockImplementation(event => {
    if (event.type === 'package-gate-recorded') throw new Error('fixture interrupted');
    append(event);
  });
  await expect(p.submit(commit)).rejects.toThrow('fixture interrupted');
  spy.mockRestore();
  p.close();
  const replay = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    const state = replay.journal.getGoal(p.goalId)!;
    expect(state.packages?.['WP-MAIN']?.status).toBe('submitted');
    expect(state.testLock).toEqual(originalState.testLock);
    expect(state.appetite).toEqual(originalState.appetite);
    expect(state.selectedAt).toBe(originalState.selectedAt);
    expect(state.packages?.['WP-MAIN']?.attempts).toBe(originalState.packages?.['WP-MAIN']?.attempts);
  } finally {
    replay.close();
  }
}, 120_000);

it('refuses a package report belonging to a different Goal without breaking replay', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const original = p.gate.runPackage.bind(p.gate);
  vi.spyOn(p.gate, 'runPackage').mockImplementation((...args) => ({ ...original(...args), goalId: 'GOAL-OTHER' }));
  let rejected: GoalEvent | undefined;
  const append = p.journal.append.bind(p.journal);
  vi.spyOn(p.journal, 'append').mockImplementation(event => {
    if (event.type === 'package-gate-recorded') rejected = event;
    append(event);
  });
  await expect(p.submit(commit)).rejects.toThrow(/report.*goal/i);
  expect(p.state().packages?.['WP-MAIN']?.status).toBe('submitted');
  expect(rejected).toBeDefined();
  p.close();
  new EventLog(p.home).append(rejected!);
  const reopened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.status).toBe('verified');
  } finally {
    reopened.close();
  }
}, 120_000);

it('does not block from an outdated budget snapshot', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  const appetite = p.state().appetite!;
  other.journal.append(
    newEvent(p.goalId, 'appetite-set', { appetite: { ...appetite, maxWallMinutes: 1 }, reason: 'fixture' }),
  );
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(Date.now() + 120_000));
  const append = p.journal.append.bind(p.journal);
  vi.spyOn(p.journal, 'append').mockImplementation(event => {
    if (event.type === 'blocked')
      other.journal.append(newEvent(p.goalId, 'appetite-set', { appetite, reason: 'raised' }));
    append(event);
  });
  try {
    await expect(p.submit(commit)).rejects.toThrow(/changed/i);
    expect(p.state().status).toBe('executing');
  } finally {
    vi.useRealTimers();
    other.close();
  }
}, 120_000);
