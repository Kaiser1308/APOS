import { afterEach, expect, it, vi } from 'vitest';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { ProjectJournal } from './journal.js';
import { EventLog } from './event-log.js';
import { SqliteStore } from './sqlite.js';
import { join } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { ReadOnlyJournal } from './readonly-journal.js';
import { buildHumanInbox } from '../app/wait.js';
import { buildSnapshot } from '../ui/read-model.js';
import { newEvent } from '../app/events.js';
import { runCli } from '../cli.js';
import { approval, sourceText, spec } from '../domain/fixtures.test-support.js';
import { GoalRegistryService } from '../app/registry.js';
import type { GoalEvent, GoalEventType } from '../domain/transitions.js';

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  cleanProjects();
});

/** What a newer build might write: here, as if it reopened the Goal. */
const reopen = (goalId: string) => ({
  ...newEvent(goalId, 'human-notified', {}),
  type: 'execution-reopened-future' as GoalEventType,
});
const message = (goalId: string) =>
  `${goalId} has events this APOS build does not know (execution-reopened-future): a newer APOS wrote them. Upgrade APOS to read or change this Goal`;

/** A verified Goal plus a second, readable Goal in the same project. */
async function verifiedWithNeighbour() {
  const p = await lockedProject();
  const delivery = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  expect((await p.submit(delivery)).result).toBe('green');
  expect(p.state().status).toBe('verified');
  p.journal.appendWithSource(newEvent('GOAL-002', 'goal-drafted', { ...spec, id: 'GOAL-002' }), sourceText);
  return { ...p, delivery };
}

const acrossGoals = (ids: string[]) =>
  `Some Goals cannot be read by this APOS build (${ids.join(', ')}): a newer APOS wrote events it does not know. Upgrade APOS; commands that need every Goal are refused until then`;

const openJournal = (p: { dir: string; home: string }) => ProjectJournal.open(p.dir, p.home, newEvent);

it('does not present a verified Goal as verified once a newer build added an event, and keeps the other Goals readable', async () => {
  const p = await verifiedWithNeighbour();
  p.close();
  new EventLog(p.home).append(reopen(p.goalId));
  const opened = openJournal(p);
  try {
    expect(() => opened.journal.getGoal(p.goalId)).toThrow(message(p.goalId));
    expect(() => opened.journal.events(p.goalId)).toThrow(message(p.goalId));
    // Nothing that looks across Goals works from a partial list; display paths ask for the readable ones explicitly.
    expect(() => opened.journal.listGoals()).toThrow(acrossGoals([p.goalId]));
    expect(opened.journal.readableGoals().goals.map(state => state.spec.id)).toEqual(['GOAL-002']);
    expect(opened.journal.readableGoals().unreadable).toEqual([{ goalId: p.goalId, reason: message(p.goalId) }]);
    // Writing stays refused on the unreadable Goal (also a fresh draft under its id), and works on the other one.
    expect(() => opened.journal.append(newEvent(p.goalId, 'human-notified', { note: 'x' }))).toThrow(message(p.goalId));
    expect(() =>
      opened.journal.appendWithSource(newEvent(p.goalId, 'goal-drafted', { ...spec, id: p.goalId }), sourceText),
    ).toThrow(message(p.goalId));
    expect(() => opened.journal.assertWritable(p.goalId)).toThrow(message(p.goalId));
    opened.journal.append(newEvent('GOAL-002', 'human-notified', { note: 'neighbour' }));
    expect(opened.journal.getGoal('GOAL-002')?.status).toBe('draft');
  } finally {
    opened.close();
  }
  const readOnly = new ReadOnlyJournal(p.home);
  expect(readOnly.failures.get(p.goalId)).toBe(message(p.goalId));
  expect(readOnly.getGoal(p.goalId)).toBeUndefined();
  expect(readOnly.getGoal('GOAL-002')?.status).toBe('draft');
  expect(buildHumanInbox(readOnly).filter(item => item.goalId === p.goalId)).toEqual([]);
  expect(buildSnapshot(readOnly).goals.find(row => row.id === p.goalId)).toMatchObject({
    integrityError: message(p.goalId),
  });
}, 120_000);

it('treats a terminal Goal and a known event that depends on the unknown one the same way, without failing the project', async () => {
  const p = await verifiedWithNeighbour();
  p.journal.append(newEvent(p.goalId, 'outcome-stopped'));
  p.close();
  const log = new EventLog(p.home);
  log.append(reopen(p.goalId));
  // Valid only after the newer build's own event: this build would otherwise fail to replay the whole project.
  log.append(
    newEvent(p.goalId, 'package-submitted', {
      packageId: 'WP-MAIN',
      version: 1,
      commit: p.delivery,
      base: p.delivery,
      by: 'w',
    }),
  );
  const opened = openJournal(p);
  try {
    expect(() => opened.journal.getGoal(p.goalId)).toThrow(message(p.goalId));
    expect(opened.journal.getGoal('GOAL-002')?.status).toBe('draft');
  } finally {
    opened.close();
  }
  expect(new ReadOnlyJournal(p.home).failures.get(p.goalId)).toBe(message(p.goalId));
}, 120_000);

it('keeps legacy Goals readable as legacy', async () => {
  const p = await lockedProject();
  p.close();
  new EventLog(p.home).append({ ...newEvent(p.goalId, 'human-notified', {}), type: 'lead-started' as GoalEventType });
  const opened = openJournal(p);
  try {
    expect(opened.journal.getGoal(p.goalId)?.status).toBe('legacy');
    expect(opened.journal.readableGoals().unreadable).toEqual([]);
  } finally {
    opened.close();
  }
}, 120_000);

/** GOAL-001 stays readable (tests locked, ready to gate); GOAL-002 gets an event from a newer build. */
async function readableAndUnreadable() {
  const p = await lockedProject();
  p.journal.appendWithSource(newEvent('GOAL-002', 'goal-drafted', { ...spec, id: 'GOAL-002' }), sourceText);
  new EventLog(p.home).append(reopen('GOAL-002'));
  const out: string[] = [];
  const invoke = (...args: string[]) =>
    runCli(['--repo', p.dir, ...args], {
      home: p.home,
      gate: { artifactRoot: p.artifacts },
      write: line => out.push(line),
      io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
    });
  return { ...p, out, invoke };
}

it('goal list shows the unreadable Goal in text, refuses a partial JSON list, and goal show warns on the readable one', async () => {
  const p = await readableAndUnreadable();
  p.close();
  await p.invoke('goal', 'list');
  expect(p.out).toContain(`GOAL-002\tunreadable\t${message('GOAL-002')}`);
  expect(p.out.some(line => line.startsWith(`${p.goalId}\texecuting\t`))).toBe(true);
  p.out.length = 0;
  await expect(p.invoke('goal', 'list', '--json')).rejects.toThrow(acrossGoals(['GOAL-002']));
  expect(p.out).toEqual([]);
  await expect(p.invoke('goal', 'show', 'GOAL-002')).rejects.toThrow(message('GOAL-002'));
  await expect(p.invoke('goal', 'show', 'GOAL-002', '--json')).rejects.toThrow(message('GOAL-002'));
  await p.invoke('goal', 'show', p.goalId);
  expect(p.out).toContain(`warning: ${acrossGoals(['GOAL-002'])}`);
  expect(p.out.some(line => line.startsWith(`${p.goalId}\texecuting\t`))).toBe(true);
}, 120_000);

it('refuses what depends on every Goal: approval, planning and a gate of another Goal', async () => {
  const p = await readableAndUnreadable();
  const delivery = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  p.close();
  // A gate also looks at other Goals' locked tests, so it cannot run from a partial list; nothing is recorded.
  await expect(p.invoke('package', 'submit', p.goalId, 'WP-MAIN', '--commit', delivery)).rejects.toThrow(
    acrossGoals(['GOAL-002']),
  );
  expect(new EventLog(p.home).read(p.goalId).some(event => event.type === 'package-submitted')).toBe(false);
  await expect(p.invoke('plan')).rejects.toThrow(acrossGoals(['GOAL-002']));
  const opened = openJournal(p);
  try {
    expect(() => new GoalRegistryService(opened.journal).approve(p.goalId, approval.appetite)).toThrow(
      acrossGoals(['GOAL-002']),
    );
  } finally {
    opened.close();
  }
}, 120_000);

it('names the unreadable Goal in the inbox text, JSON and --wait instead of dropping it silently', async () => {
  const p = await readableAndUnreadable();
  p.close();
  await p.invoke('inbox');
  expect(p.out).toContain(`warning: Goal GOAL-002 is not shown: ${message('GOAL-002')}`);
  p.out.length = 0;
  await p.invoke('inbox', '--json');
  expect(process.exitCode).toBe(3);
  const listed = JSON.parse(p.out.at(-1)!) as { verdict: string; assuranceLimitations: string[]; items: unknown[] };
  expect(listed.verdict).toBe('unverifiable');
  expect(listed.assuranceLimitations).toContain(`Goal GOAL-002 is not shown: ${message('GOAL-002')}`);
  process.exitCode = undefined;
  p.out.length = 0;
  // A wait ends at once: the Human has to upgrade APOS before this Goal can be seen again.
  await p.invoke('inbox', '--wait', '--timeout', '30s', '--json');
  expect(process.exitCode).toBe(3);
  const waited = JSON.parse(p.out.at(-1)!) as { timeout?: boolean; assuranceLimitations: string[] };
  expect(waited.timeout).toBeUndefined();
  expect(waited.assuranceLimitations).toContain(`Goal GOAL-002 is not shown: ${message('GOAL-002')}`);
}, 120_000);

it('leaves the shared SQLite index of an unreadable Goal untouched, so a newer build sharing it still sees the Goal', async () => {
  const p = await verifiedWithNeighbour();
  p.close();
  const indexed = () => {
    const store = SqliteStore.open(join(p.home, 'state.sqlite'));
    try {
      return store.eventIds(p.goalId);
    } finally {
      store.close();
    }
  };
  const before = indexed();
  expect(before.length).toBeGreaterThan(0);
  new EventLog(p.home).append(reopen(p.goalId));
  const opened = openJournal(p);
  try {
    expect(() => opened.journal.getGoal(p.goalId)).toThrow(message(p.goalId));
    opened.journal.append(newEvent('GOAL-002', 'human-notified', { note: 'triggers a rebuild' }));
  } finally {
    opened.close();
  }
  expect(indexed()).toEqual(before);
}, 120_000);

it('keeps event identities global: an id already in an unreadable Goal log cannot be appended to another Goal', async () => {
  const p = await verifiedWithNeighbour();
  p.close();
  const foreign = reopen(p.goalId);
  new EventLog(p.home).append(foreign);
  const opened = openJournal(p);
  try {
    expect(() =>
      opened.journal.append({ ...newEvent('GOAL-002', 'human-notified', { note: 'reused id' }), id: foreign.id }),
    ).toThrow(`Event ${foreign.id} is already recorded for ${p.goalId}`);
    expect(new EventLog(p.home).read('GOAL-002').some(event => event.id === foreign.id)).toBe(false);
  } finally {
    opened.close();
  }
}, 120_000);

/** Appends one event to a Goal log from a separate Node process (another PID), extending the hash chain as APOS does. */
function appendFromChildProcess(home: string, event: GoalEvent) {
  const script = `
    const fs = require('fs'), crypto = require('crypto');
    const [path, json] = process.argv.slice(1);
    const lines = fs.readFileSync(path, 'utf8').split('\\n').filter(Boolean);
    const prev = lines.length ? JSON.parse(lines.at(-1)).hash : '0'.repeat(64);
    const event = JSON.parse(json);
    const hash = crypto.createHash('sha256').update(prev).update(JSON.stringify(event)).digest('hex');
    fs.appendFileSync(path, JSON.stringify({ event, prev, hash }) + '\\n');
    process.stdout.write(String(process.pid));`;
  const done = spawnSync(
    process.execPath,
    ['-e', script, join(home, 'events', `${event.goalId}.jsonl`), JSON.stringify(event)],
    {
      encoding: 'utf8',
    },
  );
  expect(done.status, done.stderr).toBe(0);
  expect(Number(done.stdout)).not.toBe(process.pid);
}

it('a journal opened before another journal adds the event stops showing the Goal at its next read, without writing', async () => {
  const p = await verifiedWithNeighbour();
  const other = openJournal(p);
  try {
    expect(other.journal.getGoal(p.goalId)?.status).toBe('verified');
    new EventLog(p.home).append(reopen(p.goalId));
    expect(() => other.journal.getGoal(p.goalId)).toThrow(message(p.goalId));
    expect(() => other.journal.events(p.goalId)).toThrow(message(p.goalId));
    expect(() => other.journal.listGoals()).toThrow(acrossGoals([p.goalId]));
    expect(other.journal.readableGoals().goals.map(state => state.spec.id)).toEqual(['GOAL-002']);
  } finally {
    other.close();
  }
}, 120_000);

it('sees what another process appended, known or unknown, at the next read', async () => {
  const p = await verifiedWithNeighbour();
  const other = openJournal(p);
  try {
    const before = other.journal.events('GOAL-002').length;
    appendFromChildProcess(p.home, newEvent('GOAL-002', 'human-notified', { note: 'from another process' }));
    expect(other.journal.events('GOAL-002')).toHaveLength(before + 1);
    appendFromChildProcess(p.home, reopen(p.goalId));
    expect(() => other.journal.getGoal(p.goalId)).toThrow(message(p.goalId));
    // Its own write still works on the readable Goal, and its next read does not need another rebuild to be right.
    other.journal.append(newEvent('GOAL-002', 'human-notified', { note: 'mine' }));
    expect(other.journal.events('GOAL-002')).toHaveLength(before + 2);
  } finally {
    other.close();
  }
}, 120_000);

it('a locked section that does not rebuild the Goal index (a project event) does not hide a newer unknown event', async () => {
  const p = await verifiedWithNeighbour();
  const other = openJournal(p);
  try {
    expect(other.journal.getGoal(p.goalId)?.status).toBe('verified');
    new EventLog(p.home).append(reopen(p.goalId));
    other.journal.appendProjectEvent({
      id: 'P-unreadable-probe',
      type: 'setup-probed',
      at: new Date().toISOString(),
      data: { sha256: 'a'.repeat(64), commit: 'b'.repeat(40), ok: false, results: [] },
    });
    expect(() => other.journal.getGoal(p.goalId)).toThrow(message(p.goalId));
    expect(() => other.journal.listGoals()).toThrow(acrossGoals([p.goalId]));
  } finally {
    other.close();
  }
}, 120_000);

it('a refused write does not mark the index as in sync with logs it did not rebuild from', async () => {
  const p = await verifiedWithNeighbour();
  const other = openJournal(p);
  try {
    // The write is refused by its transition before anything is written; another process then appends.
    expect(() => other.journal.append(newEvent('GOAL-002', 'goal-selected'))).toThrow();
    new EventLog(p.home).append(reopen(p.goalId));
    expect(() => other.journal.getGoal(p.goalId)).toThrow(message(p.goalId));
  } finally {
    other.close();
  }
}, 120_000);

it('gives no source digest for an unreadable Goal, so approval cannot compare against a stale record', async () => {
  const p = await verifiedWithNeighbour();
  expect(p.journal.currentSourceDigest(p.goalId)).toBeDefined();
  new EventLog(p.home).append(reopen(p.goalId));
  expect(() => p.journal.currentSourceDigest(p.goalId)).toThrow(message(p.goalId));
  expect(p.journal.currentSourceDigest('GOAL-002')).toBeDefined();
}, 120_000);

it('reads the shared index only while holding the project lock, so no APOS writer can change it between check and read', async () => {
  const p = await verifiedWithNeighbour();
  const lockOwner = () => {
    const owner = join(p.home, '.apos.lock', 'owner.json');
    return existsSync(owner) ? (JSON.parse(readFileSync(owner, 'utf8')) as { pid?: number }).pid : undefined;
  };
  const seen: (number | undefined)[] = [];
  for (const method of ['getGoal', 'events', 'listGoals', 'eventIds'] as const) {
    const original = SqliteStore.prototype[method] as (...args: unknown[]) => unknown;
    vi.spyOn(SqliteStore.prototype, method).mockImplementation(function (this: SqliteStore, ...args: unknown[]) {
      seen.push(lockOwner());
      return original.apply(this, args);
    });
  }
  // Another process appended since this journal last rebuilt, so every read below starts from a changed log.
  new EventLog(p.home).append(newEvent('GOAL-002', 'human-notified', { note: 'elsewhere' }));
  p.journal.getGoal(p.goalId);
  p.journal.events(p.goalId);
  p.journal.listGoals();
  p.journal.readableGoals();
  p.journal.currentSourceDigest(p.goalId);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.filter(pid => pid !== process.pid)).toEqual([]);
}, 120_000);
