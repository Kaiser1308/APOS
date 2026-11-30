import { afterEach, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { ProjectJournal } from './journal.js';
import { EventLog } from './event-log.js';
import { SqliteStore } from './sqlite.js';
import { ReadOnlyJournal } from './readonly-journal.js';
import { newEvent } from '../app/events.js';
import { approval, sourceText, spec } from '../domain/fixtures.test-support.js';
import type { GoalEventType } from '../domain/transitions.js';

afterEach(cleanProjects);
const at = '2026-11-07T00:00:00.000Z';

/** Commits APOS v1 histories (events.jsonl + source.md in the repo) for the given Goals, with chosen event ids. */
function commitLegacy(p: Awaited<ReturnType<typeof lockedProject>>, goals: Record<string, [string, string]>) {
  for (const [goalId, [draftId, approveId]] of Object.entries(goals)) {
    const dir = join(p.dir, '.apos', 'goals', goalId);
    mkdirSync(dir, { recursive: true });
    const events = [
      { id: draftId, goalId, type: 'goal-drafted', data: { ...spec, id: goalId }, at },
      { id: approveId, goalId, type: 'goal-approved', data: approval, at },
    ];
    writeFileSync(join(dir, 'events.jsonl'), events.map(item => JSON.stringify(item)).join('\n') + '\n');
    writeFileSync(join(dir, 'source.md'), sourceText);
  }
  p.git('add', '-A');
  p.git('commit', '-qm', 'v1 history');
}

const nothingWritten = (p: { home: string }, goalId: string) => {
  expect(existsSync(join(p.home, 'events', `${goalId}.jsonl`))).toBe(false);
  expect(existsSync(join(p.home, 'sources', goalId))).toBe(false);
  const store = SqliteStore.open(join(p.home, 'state.sqlite'));
  try {
    expect(store.eventIds(goalId)).toEqual([]);
  } finally {
    store.close();
  }
};

it('does not import a legacy Goal that reuses an event id from the log of a Goal this build cannot read', async () => {
  const p = await lockedProject();
  const foreign = { ...newEvent(p.goalId, 'human-notified', {}), type: 'execution-reopened-future' as GoalEventType };
  new EventLog(p.home).append(foreign);
  commitLegacy(p, { 'GOAL-LEG': [foreign.id, 'LEG-2'] });
  p.close();
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    const result = opened.journal.importLegacy();
    expect(result.imported).toEqual([]);
    expect(result.skipped).toContainEqual({
      goalId: 'GOAL-LEG',
      reason: `Event ${foreign.id} is already recorded for ${p.goalId}`,
    });
  } finally {
    opened.close();
  }
  nothingWritten(p, 'GOAL-LEG');
}, 120_000);

it('does not import a legacy Goal that reuses an id already indexed for another Goal, leaving the log whole', async () => {
  const p = await lockedProject();
  const taken = p.journal.events(p.goalId)[0]!.id;
  commitLegacy(p, { 'GOAL-LEG': [taken, 'LEG-2'] });
  p.close();
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    const result = opened.journal.importLegacy();
    expect(result.imported).toEqual([]);
    expect(result.skipped).toContainEqual({ goalId: 'GOAL-LEG', reason: `Event ${taken} is already recorded` });
  } finally {
    opened.close();
  }
  nothingWritten(p, 'GOAL-LEG');
  // The project still opens: no half-imported log makes the next rebuild fail.
  ProjectJournal.open(p.dir, p.home, newEvent).close();
}, 120_000);

it('imports only the first of two legacy Goals that share an event id', async () => {
  const p = await lockedProject();
  commitLegacy(p, { 'GOAL-LEGA': ['SHARED-1', 'LEGA-2'], 'GOAL-LEGB': ['SHARED-1', 'LEGB-2'] });
  p.close();
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    const result = opened.journal.importLegacy();
    expect(result.imported).toEqual(['GOAL-LEGA']);
    expect(result.skipped).toContainEqual({ goalId: 'GOAL-LEGB', reason: 'Event SHARED-1 is already recorded' });
    expect(opened.journal.getGoal('GOAL-LEGA')?.status).toBe('approved');
  } finally {
    opened.close();
  }
  nothingWritten(p, 'GOAL-LEGB');
}, 120_000);

it('does not reserve the ids of a legacy Goal skipped for another reason', async () => {
  const p = await lockedProject();
  commitLegacy(p, { 'GOAL-LEGA': ['SHARED-1', 'LEGA-2'], 'GOAL-LEGB': ['SHARED-1', 'LEGB-2'] });
  // GOAL-LEGA's source no longer matches, so it is skipped; GOAL-LEGB may then use the id.
  writeFileSync(join(p.dir, '.apos', 'goals', 'GOAL-LEGA', 'source.md'), 'changed\n');
  p.git('add', '-A');
  p.git('commit', '-qm', 'source changed');
  p.close();
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    const result = opened.journal.importLegacy();
    expect(result.imported).toEqual(['GOAL-LEGB']);
    expect(result.skipped).toContainEqual({ goalId: 'GOAL-LEGA', reason: 'source snapshot missing or mismatched' });
  } finally {
    opened.close();
  }
  nothingWritten(p, 'GOAL-LEGA');
}, 120_000);

/** Chained log lines as APOS writes them, for building crash states by hand. */
function chainedLines(events: object[]): string[] {
  let prev = '0'.repeat(64);
  return events.map(event => {
    const hash = createHash('sha256').update(prev).update(JSON.stringify(event)).digest('hex');
    const line = JSON.stringify({ event, prev, hash });
    prev = hash;
    return line;
  });
}
const legacyEvents = (goalId: string, ids: [string, string]) => [
  { id: ids[0], goalId, type: 'goal-drafted', data: { ...spec, id: goalId }, at },
  { id: ids[1], goalId, type: 'goal-approved', data: approval, at },
];

it('never extends a controller log that matches a prefix of a legacy history: the Human approval in it is not applied', async () => {
  const p = await lockedProject();
  commitLegacy(p, { 'GOAL-LEG': ['LEG-1', 'LEG-2'] });
  p.close();
  // A valid controller Goal whose only event equals the legacy draft; the legacy suffix holds a Human approval.
  const lines = chainedLines(legacyEvents('GOAL-LEG', ['LEG-1', 'LEG-2']));
  const path = join(p.home, 'events', 'GOAL-LEG.jsonl');
  writeFileSync(path, `${lines[0]}\n`);
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(opened.journal.importLegacy().skipped).toContainEqual({
      goalId: 'GOAL-LEG',
      reason: 'already in controller log',
    });
    expect(opened.journal.getGoal('GOAL-LEG')?.status).toBe('draft');
  } finally {
    opened.close();
  }
  expect(readFileSync(path, 'utf8')).toBe(`${lines[0]}\n`);
}, 120_000);

it('leaves a controller log that is not a prefix of the legacy history alone', async () => {
  const p = await lockedProject();
  commitLegacy(p, { 'GOAL-LEG': ['LEG-1', 'LEG-2'] });
  p.close();
  const other = chainedLines([{ ...legacyEvents('GOAL-LEG', ['OTHER-1', 'LEG-2'])[0] }]);
  const path = join(p.home, 'events', 'GOAL-LEG.jsonl');
  writeFileSync(path, `${other[0]}\n`);
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(opened.journal.importLegacy().skipped).toContainEqual({
      goalId: 'GOAL-LEG',
      reason: 'already in controller log',
    });
  } finally {
    opened.close();
  }
  expect(readFileSync(path, 'utf8')).toBe(`${other[0]}\n`);
}, 120_000);

it('ignores a temporary file a crash left before the log was moved into place', async () => {
  const p = await lockedProject();
  commitLegacy(p, { 'GOAL-LEG': ['LEG-1', 'LEG-2'] });
  p.close();
  writeFileSync(join(p.home, 'events', 'GOAL-LEG.jsonl.tmp-crashed'), 'half a log');
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(opened.journal.importLegacy().imported).toEqual(['GOAL-LEG']);
    expect(opened.journal.getGoal('GOAL-LEG')?.status).toBe('approved');
  } finally {
    opened.close();
  }
  expect(new ReadOnlyJournal(p.home).failures.size).toBe(0);
}, 120_000);

it('refuses a legacy folder whose events belong to another Goal, writes nothing, and the project still opens', async () => {
  const p = await lockedProject();
  // A valid GOAL-B history committed under GOAL-A's folder: it replays on its own, but not as GOAL-A.
  const dir = join(p.dir, '.apos', 'goals', 'GOAL-A');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'events.jsonl'),
    legacyEvents('GOAL-B', ['B-1', 'B-2'])
      .map(item => JSON.stringify(item))
      .join('\n') + '\n',
  );
  writeFileSync(join(dir, 'source.md'), sourceText);
  p.git('add', '-A');
  p.git('commit', '-qm', 'misplaced history');
  p.close();
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(opened.journal.importLegacy().skipped).toContainEqual({
      goalId: 'GOAL-A',
      reason: 'Event B-1 belongs to GOAL-B, not GOAL-A',
    });
  } finally {
    opened.close();
  }
  nothingWritten(p, 'GOAL-A');
  nothingWritten(p, 'GOAL-B');
  ProjectJournal.open(p.dir, p.home, newEvent).close();
}, 120_000);

it.each([
  { name: 'empty', content: '' },
  { name: 'torn-only', content: '{"event":{"id":"half' },
])(
  'never imports a legacy history into an existing $name controller log',
  async ({ content }) => {
    const p = await lockedProject();
    commitLegacy(p, { 'GOAL-LEG': ['LEG-1', 'LEG-2'] });
    p.close();
    const path = join(p.home, 'events', 'GOAL-LEG.jsonl');
    writeFileSync(path, content);
    const opened = ProjectJournal.open(p.dir, p.home, newEvent);
    try {
      const result = opened.journal.importLegacy();
      expect(result.imported).toEqual([]);
      expect(result.skipped).toContainEqual({ goalId: 'GOAL-LEG', reason: 'already in controller log' });
    } finally {
      opened.close();
    }
    // The file stays (a torn final line is dropped on read, as for every log); no legacy event or source is added.
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, 'utf8')).toBe('');
    expect(existsSync(join(p.home, 'sources', 'GOAL-LEG'))).toBe(false);
  },
  120_000,
);

it.each([
  { name: 'an unknown event (as if reopened)', dependent: false },
  { name: 'an unknown event and a known one that depends on it', dependent: true },
])(
  'does not import a legacy history holding $name, and other Goals import as usual',
  async ({ dependent }) => {
    const p = await lockedProject();
    commitLegacy(p, { 'GOAL-OK': ['OK-1', 'OK-2'] });
    const dir = join(p.dir, '.apos', 'goals', 'GOAL-LEG');
    mkdirSync(dir, { recursive: true });
    const events = [
      ...legacyEvents('GOAL-LEG', ['LEG-1', 'LEG-2']),
      { id: 'LEG-3', goalId: 'GOAL-LEG', type: 'execution-reopened-future', data: {}, at },
      ...(dependent ? [{ id: 'LEG-4', goalId: 'GOAL-LEG', type: 'goal-selected', at }] : []),
    ];
    writeFileSync(join(dir, 'events.jsonl'), events.map(item => JSON.stringify(item)).join('\n') + '\n');
    writeFileSync(join(dir, 'source.md'), sourceText);
    p.git('add', '-A');
    p.git('commit', '-qm', 'legacy with a future event');
    p.close();
    const opened = ProjectJournal.open(p.dir, p.home, newEvent);
    try {
      const result = opened.journal.importLegacy();
      expect(result.imported).toEqual(['GOAL-OK']);
      expect(result.skipped).toContainEqual({
        goalId: 'GOAL-LEG',
        reason: 'GOAL-LEG has events this APOS build does not know (execution-reopened-future)',
      });
      expect(opened.journal.getGoal('GOAL-OK')?.status).toBe('approved');
    } finally {
      opened.close();
    }
    nothingWritten(p, 'GOAL-LEG');
  },
  120_000,
);
