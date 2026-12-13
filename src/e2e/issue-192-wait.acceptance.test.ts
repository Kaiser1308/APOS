import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { withDeniedJournal } from './issue-192-permission.test-support.js';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  buildCli,
  buildOldCli,
  cleanup,
  executingProject,
  multiProject,
  selectedProject,
  startArgs,
  waitId,
  verifiedProject,
} from './issue-192-fixture.test-support.js';

beforeAll(() => {
  buildCli();
  buildOldCli();
}, 120_000);
afterAll(cleanup);

function ready() {
  const p = selectedProject();
  const list = p.run('goal', 'list', '--json');
  expect(list.status, list.stderr).toBe(0);
  expect(JSON.parse(list.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'selected' })]),
  );
  writeFileSync(join(p.home, 'wait-writer.json'), JSON.stringify({ enabled: true }));
  return p;
}
function readEvents(p: ReturnType<typeof selectedProject>, initialize = false, recovery = false) {
  const result = (recovery ? p.runRecovery : p.run)(
    'events',
    '--since',
    '0',
    ...(initialize ? ['--initialize'] : []),
    '--json',
  );
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
}

it('AC-1 records an explicit goal wait and resolves it', () => {
  const p = ready();
  readEvents(p, true);
  const start = p.run(...startArgs);
  expect(start.status, start.stderr).toBe(0);
  const end = p.run(
    'wait',
    'end',
    'GOAL-001',
    '--wait-id',
    waitId,
    '--resolution',
    'resolved',
    '--by',
    'tester',
    '--note',
    'done',
  );
  expect(end.status, end.stderr).toBe(0);
  const events = readEvents(p).events.map((entry: { event: { type: string; data: unknown } }) => entry.event);
  expect(events.filter((event: { type: string }) => event.type === 'wait-started')).toHaveLength(1);
  expect(events.filter((event: { type: string }) => event.type === 'wait-ended')).toHaveLength(1);
  expect(JSON.stringify(events)).toContain(waitId);
});

it('AC-2 retry of the same boundary preserves its first event and conflicts on changed payload', () => {
  const p = ready();
  readEvents(p, true);
  const first = p.run(...startArgs);
  expect(first.status, first.stderr).toBe(0);
  const firstEvent = readEvents(p).events.find(
    (entry: { event: { type: string } }) => entry.event.type === 'wait-started',
  ).event;
  const retry = p.run(...startArgs);
  expect(retry.status, retry.stderr).toBe(0);
  const changed = p.run(...startArgs.slice(0, -1), 'different decision');
  expect(changed.status).not.toBe(0);
  expect(changed.stderr).toMatch(/conflict|xung đột/i);
  const starts = readEvents(p).events.filter(
    (entry: { event: { type: string } }) => entry.event.type === 'wait-started',
  );
  expect(starts).toHaveLength(1);
  expect(starts[0].event).toEqual(firstEvent);
});

it('AC-7 writer opt-in exposes the wait in the v1 stream and disabling preserves it', () => {
  const p = selectedProject();
  const disabled = p.run(...startArgs);
  expect(disabled.status).not.toBe(0);
  writeFileSync(join(p.home, 'wait-writer.json'), JSON.stringify({ enabled: true }));
  const oldBefore = p.old('goal', 'list', '--json');
  expect(oldBefore.status, oldBefore.stderr).toBe(0);
  const before = readEvents(p, true);
  const start = p.run(...startArgs);
  expect(start.status, start.stderr).toBe(0);
  const resumed = p.run(
    'events',
    '--since',
    String(before.events.length),
    '--generation',
    before.generation,
    '--anchor',
    before.anchor,
    '--json',
  );
  expect(resumed.status, resumed.stderr).toBe(0);
  const stream = JSON.parse(resumed.stdout);
  expect(stream.schemaVersion).toBe(1);
  expect(stream.events.map((entry: { event: { type: string } }) => entry.event.type)).toContain('wait-started');
  const oldAfter = p.old('goal', 'show', 'GOAL-001', '--json');
  expect(oldAfter.status).not.toBe(0);
  expect(oldAfter.stderr).toMatch(/unknown|unreadable|upgrade|newer/i);
  writeFileSync(join(p.home, 'wait-writer.json'), JSON.stringify({ enabled: false }));
  const end = p.run(
    'wait',
    'end',
    'GOAL-001',
    '--wait-id',
    waitId,
    '--resolution',
    'resolved',
    '--by',
    'tester',
    '--note',
    'done',
  );
  expect(end.status).not.toBe(0);
  expect(readEvents(p).events.map((entry: { event: { type: string } }) => entry.event.type)).toContain('wait-started');
});

const one = '11111111-1111-4111-8111-111111111111';
const two = '22222222-2222-4222-8222-222222222222';
function boundary(id: string, type: 'wait-started' | 'wait-ended', at: string, waitId: string) {
  const ids: Record<string, string> = {
    [`${one}/wait-started`]: '6979b1d0-3ef0-5eee-bcdf-f83f364e26ef',
    [`${one}/wait-ended`]: '0a647ac4-5256-5df3-aab7-4ea7f3d211a7',
    [`${two}/wait-started`]: '949d6deb-30ff-53f8-ae05-f2a9412c61ae',
    [`${two}/wait-ended`]: '6fd7cd7d-f3b9-5ed6-89df-9e9e9fe1ec21',
  };
  return {
    id: ids[`${waitId}/${type}`] ?? id,
    goalId: 'GOAL-001',
    type,
    at,
    data:
      type === 'wait-started'
        ? { waitId, selectionEventId: 'EV-192-3', scope: 'goal', reason: 'external-grant', by: 'tester', note: 'grant' }
        : { waitId, resolution: 'resolved', by: 'tester', note: 'received' },
  };
}

it('AC-3 unions overlapping Goal waits once in a fixed snapshot', async () => {
  const p = selectedProject();
  p.addEvents([
    boundary('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', 'wait-started', '2026-12-10T09:15:00.000Z', one),
    boundary('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2', 'wait-started', '2026-12-10T09:25:00.000Z', two),
    boundary('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', 'wait-ended', '2026-12-10T09:35:00.000Z', one),
    boundary('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4', 'wait-ended', '2026-12-10T09:45:00.000Z', two),
  ]);
  p.setNow('2026-12-10T10:00:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      goalId: 'GOAL-001',
      asOf: '2026-12-10T10:00:00.000Z',
      coverage: 'partial',
      goal: { recordedMinutes: 30, error: null },
    });
  } finally {
    server.child.kill();
  }
});

it('AC-4 reports an invalid historical interval as unknown instead of zero', async () => {
  const p = selectedProject();
  p.addEvents([
    boundary('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'wait-started', '2026-12-10T09:15:00.000Z', one),
    boundary('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', 'wait-ended', '2026-12-10T09:05:00.000Z', one),
  ]);
  p.setNow('2026-12-10T10:00:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.goal.recordedMinutes).toBeNull();
    expect(body.goal.error).toEqual(expect.any(String));
  } finally {
    server.child.kill();
  }
});

it('AC-5 reports the recorded overnight wait with partial coverage', async () => {
  const p = selectedProject();
  p.setSelectedAt('2026-12-09T18:00:00.000Z', 480);
  p.addEvents([
    boundary('cccccccc-cccc-4ccc-8ccc-ccccccccccc1', 'wait-started', '2026-12-09T18:10:00.000Z', one),
    boundary('cccccccc-cccc-4ccc-8ccc-ccccccccccc2', 'wait-ended', '2026-12-10T03:51:00.000Z', one),
  ]);
  p.setNow('2026-12-10T03:51:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      asOf: '2026-12-10T03:51:00.000Z',
      coverage: 'partial',
      goal: { recordedMinutes: 581 },
    });
    const show = p.run('goal', 'show', 'GOAL-001');
    expect(show.stdout).toContain('581');
    expect(show.stdout).toContain('591');
  } finally {
    server.child.kill();
  }
});

it('AC-6 an open wait does not prevent the ask budget from blocking submission', () => {
  const p = executingProject();
  p.setNow('2026-11-07T01:00:00.000Z');
  writeFileSync(join(p.home, 'wait-writer.json'), JSON.stringify({ enabled: true }));
  const start = p.run(...startArgs);
  expect(start.status, start.stderr).toBe(0);
  p.setNow('2026-11-07T04:01:00.000Z');
  const submit = p.run('package', 'submit', 'GOAL-001', 'WP-MAIN', '--commit', p.base, '--json');
  expect(submit.status).toBe(1);
  expect(submit.stderr).toMatch(/blocked: time budget exhausted/i);
  const list = p.run('goal', 'list', '--json');
  expect(JSON.parse(list.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'blocked' })]),
  );
});

it('AC-1 records and cancels a package wait with an external reason', () => {
  const p = executingProject();
  writeFileSync(join(p.home, 'wait-writer.json'), JSON.stringify({ enabled: true }));
  readEvents(p, true);
  const start = p.run(
    'wait',
    'start',
    'GOAL-001',
    '--wait-id',
    waitId,
    '--scope',
    'package:WP-MAIN',
    '--reason',
    'external-grant',
    '--by',
    'tester',
    '--note',
    'grant',
  );
  expect(start.status, start.stderr).toBe(0);
  const end = p.run(
    'wait',
    'end',
    'GOAL-001',
    '--wait-id',
    waitId,
    '--resolution',
    'cancelled',
    '--by',
    'tester',
    '--note',
    'not needed',
  );
  expect(end.status, end.stderr).toBe(0);
  const events = readEvents(p).events.map((item: { event: { type: string; data: unknown } }) => item.event);
  expect(events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        type: 'wait-started',
        data: expect.objectContaining({
          waitId,
          scope: 'package:WP-MAIN',
          reason: 'external-grant',
          by: 'tester',
          note: 'grant',
        }),
      }),
      expect.objectContaining({
        type: 'wait-ended',
        data: expect.objectContaining({ waitId, resolution: 'cancelled', by: 'tester', note: 'not needed' }),
      }),
    ]),
  );
});

it('AC-2 concurrent equal starts and ends append one event per boundary', async () => {
  const p = ready();
  readEvents(p, true);
  const starts = await Promise.all([p.runAsync(...startArgs), p.runAsync(...startArgs)]);
  expect(starts.map(item => item.status)).toEqual([0, 0]);
  const endArgs = [
    'wait',
    'end',
    'GOAL-001',
    '--wait-id',
    waitId,
    '--resolution',
    'resolved',
    '--by',
    'tester',
    '--note',
    'done',
  ];
  const ends = await Promise.all([p.runAsync(...endArgs), p.runAsync(...endArgs)]);
  expect(ends.map(item => item.status)).toEqual([0, 0]);
  const events = readEvents(p).events.map((item: { event: { type: string; id: string } }) => item.event);
  const start = events.filter((item: { type: string }) => item.type === 'wait-started');
  const end = events.filter((item: { type: string }) => item.type === 'wait-ended');
  expect(start).toHaveLength(1);
  expect(end).toHaveLength(1);
  expect(start[0].id).not.toBe(end[0].id);
});

it('AC-2 concurrent different starts result in one success and one conflict', async () => {
  const p = ready();
  readEvents(p, true);
  const results = await Promise.all([p.runAsync(...startArgs), p.runAsync(...startArgs.slice(0, -1), 'different')]);
  expect(results.filter(item => item.status === 0)).toHaveLength(1);
  expect(results.filter(item => item.status !== 0)).toHaveLength(1);
  expect(results.find(item => item.status !== 0)?.stderr).toMatch(/conflict|xung đột/i);
  expect(
    readEvents(p).events.filter((item: { event: { type: string } }) => item.event.type === 'wait-started'),
  ).toHaveLength(1);
});

it('AC-2 retry after stop succeeds without adding another boundary', () => {
  const p = ready();
  readEvents(p, true);
  const first = p.run(...startArgs);
  expect(first.status, first.stderr).toBe(0);
  const before = readEvents(p).events.find(
    (item: { event: { type: string } }) => item.event.type === 'wait-started',
  ).event;
  p.addEvents([{ id: 'EV-192-STOP', goalId: 'GOAL-001', type: 'outcome-stopped', at: '2026-12-10T04:00:00.000Z' }]);
  p.setNow('2026-12-10T04:01:00.000Z');
  const retry = p.run(...startArgs);
  expect(retry.status, retry.stderr).toBe(0);
  const starts = readEvents(p).events.filter((item: { event: { type: string } }) => item.event.type === 'wait-started');
  expect(starts).toHaveLength(1);
  expect(starts[0].event).toEqual(before);
});

it('AC-3 open wait is clipped at stop without inventing an end', async () => {
  const p = selectedProject();
  p.addEvents([
    boundary('unused', 'wait-started', '2026-12-10T09:10:00.000Z', one),
    { id: 'EV-192-STOP', goalId: 'GOAL-001', type: 'outcome-stopped', at: '2026-12-10T09:15:00.000Z' },
  ]);
  p.setNow('2026-12-10T09:20:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      goal: {
        recordedMinutes: 5,
        intervals: [
          expect.objectContaining({
            waitId: one,
            status: 'period-ended',
            endedAt: '2026-12-10T09:15:00.000Z',
            endBy: null,
          }),
        ],
      },
    });
  } finally {
    server.child.kill();
  }
});

it('AC-3 rounds once after the union of subminute intervals', async () => {
  const p = selectedProject();
  p.addEvents([
    boundary('unused', 'wait-started', '2026-12-10T09:00:00.000Z', one),
    boundary('unused', 'wait-ended', '2026-12-10T09:00:20.000Z', one),
    boundary('unused', 'wait-started', '2026-12-10T09:01:00.000Z', two),
    boundary('unused', 'wait-ended', '2026-12-10T09:01:20.000Z', two),
  ]);
  p.setNow('2026-12-10T09:02:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ goal: { recordedMinutes: 1 } });
  } finally {
    server.child.kill();
  }
});

it('AC-4 asOf before an open start reports unknown instead of zero', async () => {
  const p = selectedProject();
  p.addEvents([boundary('unused', 'wait-started', '2026-12-10T09:15:00.000Z', one)]);
  p.setNow('2026-12-10T09:10:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.goal.recordedMinutes).toBeNull();
    expect(result.goal.error).toEqual(expect.any(String));
  } finally {
    server.child.kill();
  }
});

it('AC-3 package waits stay with their original occurrence after removal and recreation', async () => {
  const p = multiProject();
  const list = p.run('package', 'list', 'GOAL-001');
  expect(list.status, list.stderr).toBe(0);
  expect(JSON.parse(list.stdout)).toHaveProperty('WP-01');
  const start = boundary('unused', 'wait-started', '2026-12-10T09:10:00.000Z', one);
  start.data = { ...start.data, scope: 'package:WP-01' };
  p.addEvents([
    {
      id: 'EV-192-EXTRA',
      goalId: 'GOAL-001',
      type: 'package-plan-added',
      at: '2026-12-10T09:09:00.000Z',
      data: { spec: p.packageSpec('WP-03'), reason: 'preserve package count', by: 'lead' },
    },
    start,
    {
      id: 'EV-192-REMOVE',
      goalId: 'GOAL-001',
      type: 'package-removed',
      at: '2026-12-10T09:20:00.000Z',
      data: { packageId: 'WP-01', reason: 'replan' },
    },
    {
      id: 'EV-192-RECREATE',
      goalId: 'GOAL-001',
      type: 'package-plan-added',
      at: '2026-12-10T09:25:00.000Z',
      data: { spec: p.packageSpec('WP-01'), reason: 'restore', by: 'lead' },
    },
    boundary('unused', 'wait-ended', '2026-12-10T09:40:00.000Z', one),
  ]);
  p.setNow('2026-12-10T10:00:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.goal.recordedMinutes).toBeNull();
    expect(result.packages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ packageId: 'WP-01', occurrenceId: 'EV-192-PKG-A', recordedMinutes: 30 }),
      ]),
    );
    expect(result.packages).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ packageId: 'WP-01', occurrenceId: 'EV-192-RECREATE', recordedMinutes: 30 }),
      ]),
    );
  } finally {
    server.child.kill();
  }
});

it('AC-3 recreated package occurrences keep distinct totals', async () => {
  const p = multiProject();
  const list = p.run('package', 'list', 'GOAL-001');
  expect(list.status, list.stderr).toBe(0);
  expect(JSON.parse(list.stdout)).toHaveProperty('WP-01');
  const start = boundary('unused', 'wait-started', '2026-12-10T09:10:00.000Z', one);
  start.data = { ...start.data, scope: 'package:WP-01' };
  p.addEvents([
    {
      id: 'EV-192-EXTRA',
      goalId: 'GOAL-001',
      type: 'package-plan-added',
      at: '2026-12-10T09:09:00.000Z',
      data: { spec: p.packageSpec('WP-03'), reason: 'preserve package count', by: 'lead' },
    },
    start,
    {
      id: 'EV-192-REMOVE',
      goalId: 'GOAL-001',
      type: 'package-removed',
      at: '2026-12-10T09:20:00.000Z',
      data: { packageId: 'WP-01', reason: 'replan' },
    },
    {
      id: 'EV-192-RECREATE',
      goalId: 'GOAL-001',
      type: 'package-plan-added',
      at: '2026-12-10T09:25:00.000Z',
      data: { spec: p.packageSpec('WP-01'), reason: 'restore', by: 'lead' },
    },
    boundary('unused', 'wait-ended', '2026-12-10T09:40:00.000Z', one),
    { ...boundary('unused', 'wait-started', '2026-12-10T09:41:00.000Z', two), data: { ...start.data, waitId: two } },
    boundary('unused', 'wait-ended', '2026-12-10T09:55:00.000Z', two),
  ]);
  p.setNow('2026-12-10T10:00:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.goal.recordedMinutes).toBeNull();
    expect(result.packages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ packageId: 'WP-01', occurrenceId: 'EV-192-PKG-A', recordedMinutes: 30 }),
        expect.objectContaining({ packageId: 'WP-01', occurrenceId: 'EV-192-RECREATE', recordedMinutes: 14 }),
      ]),
    );
    expect(result.packages).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ packageId: 'WP-01', occurrenceId: 'EV-192-RECREATE', recordedMinutes: 30 }),
      ]),
    );
  } finally {
    server.child.kill();
  }
});

it('AC-2 concurrent conflicting ends produce one durable resolution', async () => {
  const p = ready();
  readEvents(p, true);
  const start = p.run(...startArgs);
  expect(start.status, start.stderr).toBe(0);
  const args = ['wait', 'end', 'GOAL-001', '--wait-id', waitId, '--resolution'];
  const results = await Promise.all([
    p.runAsync(...args, 'resolved', '--by', 'tester', '--note', 'done'),
    p.runAsync(...args, 'cancelled', '--by', 'tester', '--note', 'done'),
  ]);
  expect(results.filter(item => item.status === 0)).toHaveLength(1);
  expect(results.filter(item => item.status !== 0)).toHaveLength(1);
  expect(results.find(item => item.status !== 0)?.stderr).toMatch(/conflict|xung đột/i);
  expect(
    readEvents(p).events.filter((item: { event: { type: string } }) => item.event.type === 'wait-ended'),
  ).toHaveLength(1);
});

it('AC-7 invalid config is writer-off and opt-in later records exactly one wait', () => {
  const p = selectedProject();
  readEvents(p, true);
  writeFileSync(join(p.home, 'wait-writer.json'), '{invalid');
  const disabled = p.run(...startArgs);
  expect(disabled.status).not.toBe(0);
  expect(
    readEvents(p).events.filter((item: { event: { type: string } }) => item.event.type === 'wait-started'),
  ).toHaveLength(0);
  writeFileSync(join(p.home, 'wait-writer.json'), JSON.stringify({ enabled: true }));
  const enabled = p.run(...startArgs);
  expect(enabled.status, enabled.stderr).toBe(0);
  expect(
    readEvents(p).events.filter((item: { event: { type: string } }) => item.event.type === 'wait-started'),
  ).toHaveLength(1);
});

it('AC-7 cursor catches up exactly once after a durable wait precedes index refresh', () => {
  const p = ready();
  const cursor = readEvents(p, true);
  const start = p.run(...startArgs);
  expect(start.status, start.stderr).toBe(0);
  const resume = () =>
    p.run(
      'events',
      '--since',
      String(cursor.events.length),
      '--generation',
      cursor.generation,
      '--anchor',
      cursor.anchor,
      '--json',
    );
  const first = resume();
  expect(first.status, first.stderr).toBe(0);
  const firstBody = JSON.parse(first.stdout);
  expect(
    firstBody.events.filter((item: { event: { type: string } }) => item.event.type === 'wait-started'),
  ).toHaveLength(1);
  const again = resume();
  expect(again.status, again.stderr).toBe(0);
  expect(JSON.parse(again.stdout)).toEqual(firstBody);
});

it('AC-6 a closed wait does not change the stop policy over budget', () => {
  const p = executingProject();
  p.setSelectedAt('2026-11-07T00:00:00.000Z', 240, 'stop');
  p.setNow('2026-11-07T01:00:00.000Z');
  writeFileSync(join(p.home, 'wait-writer.json'), JSON.stringify({ enabled: true }));
  const start = p.run(...startArgs);
  expect(start.status, start.stderr).toBe(0);
  p.setNow('2026-11-07T02:00:00.000Z');
  const end = p.run(
    'wait',
    'end',
    'GOAL-001',
    '--wait-id',
    waitId,
    '--resolution',
    'resolved',
    '--by',
    'tester',
    '--note',
    'done',
  );
  expect(end.status, end.stderr).toBe(0);
  p.setNow('2026-11-07T04:00:30.000Z');
  const submit = p.run('package', 'submit', 'GOAL-001', 'WP-MAIN', '--commit', p.base, '--json');
  expect(submit.status).toBe(1);
  expect(submit.stderr).toMatch(/time budget exhausted.*policy is stop/i);
  const list = p.run('goal', 'list', '--json');
  expect(JSON.parse(list.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'executing' })]),
  );
});

it('AC-3 overlapping package waits do not become a Goal wait', async () => {
  const p = multiProject();
  const list = p.run('package', 'list', 'GOAL-001');
  expect(list.status, list.stderr).toBe(0);
  const a = boundary('unused', 'wait-started', '2026-12-10T09:10:00.000Z', one);
  const b = boundary('unused', 'wait-started', '2026-12-10T09:20:00.000Z', two);
  a.data = { ...a.data, scope: 'package:WP-01' };
  b.data = { ...b.data, scope: 'package:WP-02' };
  p.addEvents([
    a,
    b,
    boundary('unused', 'wait-ended', '2026-12-10T09:40:00.000Z', one),
    boundary('unused', 'wait-ended', '2026-12-10T09:50:00.000Z', two),
  ]);
  p.setNow('2026-12-10T10:00:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.goal.recordedMinutes).toBeNull();
    expect(result.packages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ packageId: 'WP-01', occurrenceId: 'EV-192-PKG-A', recordedMinutes: 30 }),
        expect.objectContaining({ packageId: 'WP-02', occurrenceId: 'EV-192-PKG-B', recordedMinutes: 30 }),
      ]),
    );
  } finally {
    server.child.kill();
  }
});

it('AC-1 invalid start input never appends to a healthy journal', () => {
  const p = ready();
  readEvents(p, true);
  const valid = p.run(...startArgs);
  expect(valid.status, valid.stderr).toBe(0);
  const before = readEvents(p).events;
  const another = '33333333-3333-4333-8333-333333333333';
  const args = (id: string, scope: string, reason: string, by: string, note: string) => [
    'wait',
    'start',
    'GOAL-001',
    '--wait-id',
    id,
    '--scope',
    scope,
    '--reason',
    reason,
    '--by',
    by,
    '--note',
    note,
  ];
  for (const invalid of [
    args('not-a-uuid', 'goal', 'human-decision', 'tester', 'note'),
    args(another, 'package:WP-MISSING', 'human-decision', 'tester', 'note'),
    args(another, 'invalid-scope', 'human-decision', 'tester', 'note'),
    args(another, 'package:', 'human-decision', 'tester', 'note'),
    args(another, 'goal', 'other', 'tester', 'note'),
    args(another, 'goal', 'human-decision', ' ', 'note'),
    args(another, 'goal', 'human-decision', 'tester', ' '),
    [...args(another, 'goal', 'human-decision', 'tester', 'note'), '--at', '2026-01-01T00:00:00Z'],
  ]) {
    expect(p.run(...invalid).status).not.toBe(0);
    expect(readEvents(p).events).toEqual(before);
  }
});

it('AC-2 completed end retries retain first event and changed resolution conflicts', () => {
  const p = ready();
  readEvents(p, true);
  const start = p.run(...startArgs);
  expect(start.status, start.stderr).toBe(0);
  const args = [
    'wait',
    'end',
    'GOAL-001',
    '--wait-id',
    waitId,
    '--resolution',
    'resolved',
    '--by',
    'tester',
    '--note',
    'done',
  ];
  const end = p.run(...args);
  expect(end.status, end.stderr).toBe(0);
  const saved = readEvents(p).events.find(
    (item: { event: { type: string } }) => item.event.type === 'wait-ended',
  ).event;
  p.addEvents([{ id: 'EV-192-STOP-END', goalId: 'GOAL-001', type: 'outcome-stopped', at: '2026-12-10T04:00:00.000Z' }]);
  p.setNow('2026-12-10T04:01:00.000Z');
  const retry = p.run(...args);
  expect(retry.status, retry.stderr).toBe(0);
  const conflict = p.run(
    'wait',
    'end',
    'GOAL-001',
    '--wait-id',
    waitId,
    '--resolution',
    'cancelled',
    '--by',
    'tester',
    '--note',
    'done',
  );
  expect(conflict.status).not.toBe(0);
  expect(conflict.stderr).toMatch(/conflict|xung đột/i);
  const ends = readEvents(p).events.filter((item: { event: { type: string } }) => item.event.type === 'wait-ended');
  expect(ends).toHaveLength(1);
  expect(ends[0].event).toEqual(saved);
});

it('AC-4 mixed valid and invalid intervals retain evidence but have unknown total', async () => {
  const p = selectedProject();
  p.addEvents([
    boundary('unused', 'wait-started', '2026-12-10T09:00:00.000Z', one),
    boundary('unused', 'wait-ended', '2026-12-10T09:10:00.000Z', one),
    boundary('unused', 'wait-started', '2026-12-10T09:30:00.000Z', two),
    boundary('unused', 'wait-ended', '2026-12-10T09:20:00.000Z', two),
  ]);
  p.setNow('2026-12-10T10:00:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.goal.recordedMinutes).toBeNull();
    expect(result.goal.error).toEqual(expect.any(String));
    expect(result.goal.intervals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          waitId: one,
          startedAt: '2026-12-10T09:00:00.000Z',
          endedAt: '2026-12-10T09:10:00.000Z',
        }),
      ]),
    );
  } finally {
    server.child.kill();
  }
});

it('AC-4 a backwards end clock is rejected without a new journal event', () => {
  const p = ready();
  readEvents(p, true);
  p.setNow('2026-12-10T09:10:00.000Z');
  const start = p.run(...startArgs);
  expect(start.status, start.stderr).toBe(0);
  const before = readEvents(p).events;
  p.setNow('2026-12-10T09:05:00.000Z');
  const end = p.run(
    'wait',
    'end',
    'GOAL-001',
    '--wait-id',
    waitId,
    '--resolution',
    'resolved',
    '--by',
    'tester',
    '--note',
    'done',
  );
  expect(end.status).not.toBe(0);
  expect(readEvents(p).events).toEqual(before);
});

it('AC-4 legacy history has unknown wait coverage without backfill', async () => {
  const p = selectedProject();
  p.addEvents([
    { id: 'EV-192-LEGACY', goalId: 'GOAL-001', type: 'execution-started', at: '2026-11-07T00:01:00.000Z', data: {} },
  ]);
  const list = p.run('goal', 'list', '--json');
  expect(list.status, list.stderr).toBe(0);
  expect(JSON.parse(list.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'legacy' })]),
  );
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      selectionEventId: null,
      coverage: 'unknown',
      goal: { recordedMinutes: null, intervals: [], error: 'legacy history' },
      packages: [],
    });
  } finally {
    server.child.kill();
  }
});

it('AC-3 reopen preserves the selected period and its open wait', async () => {
  const p = verifiedProject();
  const verified = p.run('goal', 'list', '--json');
  expect(verified.status, verified.stderr).toBe(0);
  expect(JSON.parse(verified.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'verified' })]),
  );
  p.addEvents([
    boundary('unused', 'wait-started', '2026-12-10T09:10:00.000Z', one),
    {
      id: 'EV-V-REOPEN',
      goalId: 'GOAL-001',
      type: 'solo-execution-reopened',
      at: '2026-12-10T09:15:00.000Z',
      data: { confirmation: { by: 'human' } },
    },
  ]);
  p.setNow('2026-12-10T09:20:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      selectionEventId: 'EV-192-3',
      goal: { recordedMinutes: 10, intervals: [expect.objectContaining({ waitId: one, status: 'open' })] },
    });
  } finally {
    server.child.kill();
  }
});

it('AC-3 close clips an open wait at the close event', async () => {
  const validation = verifiedProject();
  validation.addEvents([
    { id: 'EV-CHECK-CLOSE', goalId: 'GOAL-001', type: 'outcome-accepted', at: '2026-12-10T09:15:00.000Z', data: {} },
  ]);
  const list = validation.run('goal', 'list', '--json');
  expect(list.status, list.stderr).toBe(0);
  expect(JSON.parse(list.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'closed' })]),
  );
  const p = verifiedProject();
  p.addEvents([
    boundary('unused', 'wait-started', '2026-12-10T09:10:00.000Z', one),
    { id: 'EV-V-CLOSE', goalId: 'GOAL-001', type: 'outcome-accepted', at: '2026-12-10T09:15:00.000Z', data: {} },
  ]);
  p.setNow('2026-12-10T09:20:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      goal: {
        recordedMinutes: 5,
        intervals: [
          expect.objectContaining({ waitId: one, status: 'period-ended', endedAt: '2026-12-10T09:15:00.000Z' }),
        ],
      },
    });
  } finally {
    server.child.kill();
  }
});

it('AC-3 revision and reselect start a fresh period without carrying an old open wait', async () => {
  const p = verifiedProject();
  const before = p.run('goal', 'list', '--json');
  expect(before.status, before.stderr).toBe(0);
  expect(JSON.parse(before.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'verified' })]),
  );
  const newer = boundary('unused', 'wait-started', '2026-12-10T09:20:00.000Z', two);
  newer.data = { ...newer.data, selectionEventId: 'EV-V-SELECT-2' };
  p.addEvents([
    boundary('unused', 'wait-started', '2026-12-10T09:10:00.000Z', one),
    { id: 'EV-V-REVISE', goalId: 'GOAL-001', type: 'outcome-revised', at: '2026-12-10T09:15:00.000Z', data: {} },
    {
      id: 'EV-V-APPROVE-2',
      goalId: 'GOAL-001',
      type: 'goal-approved',
      at: '2026-12-10T09:16:00.000Z',
      data: { appetite: { size: 'M', maxWallMinutes: 240, maxAttempts: 3, overrun: 'ask' } },
    },
    { id: 'EV-V-SELECT-2', goalId: 'GOAL-001', type: 'goal-selected', at: '2026-12-10T09:17:00.000Z' },
    newer,
  ]);
  p.setNow('2026-12-10T09:30:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.selectionEventId).toBe('EV-V-SELECT-2');
    expect(result.goal.recordedMinutes).toBe(10);
    expect(result.goal.intervals).toEqual([expect.objectContaining({ waitId: two, status: 'open' })]);
  } finally {
    server.child.kill();
  }
});

it.each(['ask', 'stop'] as const)(
  'AC-6 %s policy is unchanged at and over threshold for open closed and overlapping waits',
  policy => {
    for (const scenario of ['open', 'closed', 'overlap'] as const) {
      for (const now of ['2026-11-07T04:00:00.000Z', '2026-11-07T04:00:30.000Z']) {
        const baseline = executingProject();
        const withWait = executingProject();
        baseline.setSelectedAt('2026-11-07T00:00:00.000Z', 240, policy);
        withWait.setSelectedAt('2026-11-07T00:00:00.000Z', 240, policy);
        writeFileSync(join(withWait.home, 'wait-writer.json'), JSON.stringify({ enabled: true }));
        withWait.setNow('2026-11-07T01:00:00.000Z');
        const start = withWait.run(...startArgs);
        expect(start.status, start.stderr).toBe(0);
        if (scenario === 'overlap') {
          withWait.setNow('2026-11-07T01:30:00.000Z');
          const secondArgs = [...startArgs];
          secondArgs[secondArgs.indexOf('--wait-id') + 1] = two;
          const second = withWait.run(...secondArgs);
          expect(second.status, second.stderr).toBe(0);
        }
        if (scenario === 'closed') {
          withWait.setNow('2026-11-07T02:00:00.000Z');
          const end = withWait.run(
            'wait',
            'end',
            'GOAL-001',
            '--wait-id',
            waitId,
            '--resolution',
            'resolved',
            '--by',
            'tester',
            '--note',
            'done',
          );
          expect(end.status, end.stderr).toBe(0);
        }
        baseline.setNow(now);
        withWait.setNow(now);
        const submit = (p: ReturnType<typeof executingProject>) =>
          p.run('package', 'submit', 'GOAL-001', 'WP-MAIN', '--commit', p.base, '--json');
        const normal = submit(baseline);
        const observed = submit(withWait);
        expect(observed.status).toBe(normal.status);
        expect(/time budget exhausted/i.test(observed.stderr)).toBe(/time budget exhausted/i.test(normal.stderr));
        const state = (p: ReturnType<typeof executingProject>) =>
          JSON.parse(p.run('package', 'list', 'GOAL-001').stdout)['WP-MAIN'];
        expect(state(withWait)).toMatchObject({ status: state(baseline).status, attempts: state(baseline).attempts });
        const list = (p: ReturnType<typeof executingProject>) =>
          JSON.parse(p.run('goal', 'list', '--json').stdout).find((item: { id: string }) => item.id === 'GOAL-001')
            .status;
        expect(list(withWait)).toBe(list(baseline));
        const eventTypes = (p: ReturnType<typeof executingProject>) => {
          const events = p.run('events', '--since', '0', '--initialize', '--json');
          expect(events.status, events.stderr).toBe(0);
          return JSON.parse(events.stdout)
            .events.map((item: { event: { type: string } }) => item.event.type)
            .filter((type: string) => type !== 'wait-started' && type !== 'wait-ended');
        };
        expect(eventTypes(withWait)).toEqual(eventTypes(baseline));
      }
    }
  },
  120_000,
);

it('AC-1 stopped Goals reject new waits and new ends without appending', () => {
  const p = ready();
  readEvents(p, true);
  const start = p.run(...startArgs);
  expect(start.status, start.stderr).toBe(0);
  p.addEvents([
    { id: 'EV-192-STATE-STOP', goalId: 'GOAL-001', type: 'outcome-stopped', at: '2026-12-10T04:00:00.000Z' },
  ]);
  p.setNow('2026-12-10T04:01:00.000Z');
  const before = readEvents(p).events;
  const newArgs = [...startArgs];
  newArgs[newArgs.indexOf('--wait-id') + 1] = two;
  expect(p.run(...newArgs).status).not.toBe(0);
  expect(
    p.run(
      'wait',
      'end',
      'GOAL-001',
      '--wait-id',
      waitId,
      '--resolution',
      'resolved',
      '--by',
      'tester',
      '--note',
      'done',
    ).status,
  ).not.toBe(0);
  expect(readEvents(p).events).toEqual(before);
});

it('AC-1 missing wait ID and end before start are rejected without appending', () => {
  const p = ready();
  readEvents(p, true);
  const first = p.run(...startArgs);
  expect(first.status, first.stderr).toBe(0);
  const before = readEvents(p).events;
  const end = ['wait', 'end', 'GOAL-001', '--resolution', 'resolved', '--by', 'tester', '--note', 'done'];
  const startMissing = startArgs.filter((_, index) => index !== 3 && index !== 4);
  expect(p.run(...startMissing).status).not.toBe(0);
  expect(p.run(...end).status).not.toBe(0);
  expect(p.run(...end, '--wait-id', two).status).not.toBe(0);
  expect(readEvents(p).events).toEqual(before);
});

it('AC-1 unselected, closed and legacy Goals reject new wait boundaries', () => {
  const projects = (['draft', 'approved', 'closed', 'legacy'] as const).map(state => {
    const p = state === 'closed' ? verifiedProject() : selectedProject();
    if (state === 'draft') p.truncateAt('goal-drafted');
    if (state === 'approved') p.truncateAt('goal-approved');
    if (state === 'closed')
      p.addEvents([
        { id: 'EV-CLOSED', goalId: 'GOAL-001', type: 'outcome-accepted', at: '2026-12-10T03:50:00.000Z', data: {} },
      ]);
    if (state === 'legacy')
      p.addEvents([
        { id: 'EV-LEGACY', goalId: 'GOAL-001', type: 'execution-started', at: '2026-12-10T03:50:00.000Z', data: {} },
      ]);
    const list = p.run('goal', 'list', '--json');
    expect(list.status, list.stderr).toBe(0);
    expect(JSON.parse(list.stdout)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: state })]),
    );
    writeFileSync(join(p.home, 'wait-writer.json'), JSON.stringify({ enabled: true }));
    return p;
  });
  const usable = ready();
  const valid = usable.run(...startArgs);
  expect(valid.status, valid.stderr).toBe(0);
  for (const p of projects) {
    const before = readFileSync(join(p.home, 'events', 'GOAL-001.jsonl'), 'utf8');
    expect(p.run(...startArgs).status).not.toBe(0);
    expect(readFileSync(join(p.home, 'events', 'GOAL-001.jsonl'), 'utf8')).toBe(before);
  }
}, 120_000);

it('AC-1 filesystem refusal leaves the event journal intact', () => {
  const p = ready();
  readEvents(p, true);
  const valid = p.run(...startArgs);
  expect(valid.status, valid.stderr).toBe(0);
  const file = join(p.home, 'events', 'GOAL-001.jsonl');
  const before = readFileSync(file, 'utf8');
  const beforeDb = new DatabaseSync(join(p.home, 'state.sqlite'), { readOnly: true });
  const beforeRows = beforeDb.prepare('SELECT id FROM events ORDER BY seq').all();
  beforeDb.close();
  const second = [...startArgs];
  second[second.indexOf('--wait-id') + 1] = two;
  withDeniedJournal(file, () => {
    const failed = p.run(...second);
    expect(failed.status).not.toBe(0);
    expect(failed.stderr).toMatch(/EACCES|permission|denied/i);
    expect(readFileSync(file, 'utf8')).toBe(before);
    const afterDb = new DatabaseSync(join(p.home, 'state.sqlite'), { readOnly: true });
    try {
      expect(afterDb.prepare('SELECT id FROM events ORDER BY seq').all()).toEqual(beforeRows);
    } finally {
      afterDb.close();
    }
  });
});

it('AC-5 wait endpoint reports package scopes, open and resolved intervals and asOf', async () => {
  const p = multiProject();
  const packages = p.run('package', 'list', 'GOAL-001');
  expect(packages.status, packages.stderr).toBe(0);
  expect(JSON.parse(packages.stdout)).toMatchObject({ 'WP-01': { status: 'pending' }, 'WP-02': { status: 'pending' } });
  const first = boundary('unused', 'wait-started', '2026-12-10T09:10:00.000Z', one);
  const second = boundary('unused', 'wait-started', '2026-12-10T09:20:00.000Z', two);
  first.data = { ...first.data, scope: 'package:WP-01' };
  second.data = { ...second.data, scope: 'package:WP-02' };
  p.addEvents([first, second, boundary('unused', 'wait-ended', '2026-12-10T09:40:00.000Z', one)]);
  p.setNow('2026-12-10T10:00:00.000Z');
  const server = await p.ui();
  try {
    const response = await fetch(`${server.url}/api/goals/GOAL-001/waits`);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      asOf: '2026-12-10T10:00:00.000Z',
      coverage: 'partial',
      goal: { recordedMinutes: null },
    });
    expect(body.packages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          packageId: 'WP-01',
          recordedMinutes: 30,
          intervals: [expect.objectContaining({ waitId: one, status: 'resolved' })],
        }),
        expect.objectContaining({
          packageId: 'WP-02',
          recordedMinutes: 40,
          intervals: [expect.objectContaining({ waitId: two, status: 'open', endedAt: null })],
        }),
      ]),
    );
  } finally {
    server.child.kill();
  }
});

function expectIndexedOnce(p: ReturnType<typeof selectedProject>, eventId: string) {
  const db = new DatabaseSync(join(p.home, 'state.sqlite'), { readOnly: true });
  try {
    expect(db.prepare('SELECT COUNT(*) AS n FROM events WHERE id = ?').get(eventId)?.n).toBe(1);
  } finally {
    db.close();
  }
}

it('AC-2 actual start crash recovers one boundary and same W retry', () => {
  const p = ready();
  readEvents(p, true);
  const journal = join(p.home, 'events', 'GOAL-001.jsonl');
  const control = p.injectCrash(join(p.home, 'not-the-journal'), [
    'decision',
    'record',
    'GOAL-001',
    '--note',
    'wrong target control',
  ]);
  expect(control.result.status, control.result.stderr).toBe(0);
  expect(readFileSync(control.loaded, 'utf8')).toBe('loaded');
  expect(existsSync(control.marker)).toBe(false);
  const initial = p.run(...startArgs);
  expect(initial.status, initial.stderr).toBe(0);
  const args = [...startArgs];
  args[args.indexOf('--wait-id') + 1] = two;
  const crash = p.injectCrash(journal, args);
  expect(crash.result.error).toBeUndefined();
  expect(readFileSync(crash.loaded, 'utf8')).toBe('loaded');
  expect(crash.result.status).not.toBe(0);
  expect(readFileSync(crash.marker, 'utf8')).toBe('synced');
  const events = readFileSync(journal, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line).event);
  const matches = events.filter(event => event.type === 'wait-started' && event.data.waitId === two);
  expect(matches).toHaveLength(1);
  const db = new DatabaseSync(join(p.home, 'state.sqlite'), { readOnly: true });
  try {
    expect(db.prepare('SELECT COUNT(*) AS n FROM events WHERE id = ?').get(matches[0].id)?.n).toBe(0);
  } finally {
    db.close();
  }
  const resumed = readEvents(p, false, true);
  expectIndexedOnce(p, matches[0].id);
  const retry = p.run(...args);
  expect(retry.status, retry.stderr).toBe(0);
  const final = readEvents(p).events.filter((entry: { event: { id: string } }) => entry.event.id === matches[0].id);
  expect(final).toHaveLength(1);
  expect(final[0].event).toEqual(matches[0]);
  expect(resumed.events.filter((entry: { event: { id: string } }) => entry.event.id === matches[0].id)).toHaveLength(1);
}, 40_000);

it('AC-2 actual end crash recovers one boundary and same W retry', () => {
  const p = ready();
  readEvents(p, true);
  p.setNow('2026-12-10T10:00:00.000Z');
  p.addEvents([
    boundary('unused', 'wait-started', '2026-12-10T09:15:00.000Z', one),
    boundary('unused', 'wait-started', '2026-12-10T09:20:00.000Z', two),
  ]);
  const end = (id: string) => [
    'wait',
    'end',
    'GOAL-001',
    '--wait-id',
    id,
    '--resolution',
    'resolved',
    '--by',
    'tester',
    '--note',
    'received',
  ];
  const initial = p.run(...end(one));
  expect(initial.status, initial.stderr).toBe(0);
  const journal = join(p.home, 'events', 'GOAL-001.jsonl');
  const crash = p.injectCrash(journal, end(two));
  expect(crash.result.error).toBeUndefined();
  expect(readFileSync(crash.loaded, 'utf8')).toBe('loaded');
  expect(crash.result.status).not.toBe(0);
  expect(readFileSync(crash.marker, 'utf8')).toBe('synced');
  const events = readFileSync(journal, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line).event);
  const matches = events.filter(event => event.type === 'wait-ended' && event.data.waitId === two);
  expect(matches).toHaveLength(1);
  const db = new DatabaseSync(join(p.home, 'state.sqlite'), { readOnly: true });
  try {
    expect(db.prepare('SELECT COUNT(*) AS n FROM events WHERE id = ?').get(matches[0].id)?.n).toBe(0);
  } finally {
    db.close();
  }
  readEvents(p, false, true);
  expectIndexedOnce(p, matches[0].id);
  const retry = p.run(...end(two));
  expect(retry.status, retry.stderr).toBe(0);
  const final = readEvents(p).events.filter((entry: { event: { id: string } }) => entry.event.id === matches[0].id);
  expect(final).toHaveLength(1);
  expect(final[0].event).toEqual(matches[0]);
  const different = end(two);
  different[different.indexOf('--resolution') + 1] = 'cancelled';
  const conflict = p.run(...different);
  expect(conflict.status).not.toBe(0);
  expect(conflict.stderr).toMatch(/conflict|xung đột/i);
}, 40_000);

it('AC-7 cursor resumes once after actual wait crash', () => {
  const p = ready();
  readEvents(p, true);
  const initial = p.run(...startArgs);
  expect(initial.status, initial.stderr).toBe(0);
  const before = readEvents(p);
  const args = [...startArgs];
  args[args.indexOf('--wait-id') + 1] = two;
  const journal = join(p.home, 'events', 'GOAL-001.jsonl');
  const crash = p.injectCrash(journal, args);
  expect(crash.result.error).toBeUndefined();
  expect(readFileSync(crash.loaded, 'utf8')).toBe('loaded');
  expect(crash.result.status).not.toBe(0);
  expect(readFileSync(crash.marker, 'utf8')).toBe('synced');
  const events = readFileSync(journal, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line).event);
  const matches = events.filter(event => event.type === 'wait-started' && event.data.waitId === two);
  expect(matches).toHaveLength(1);
  const db = new DatabaseSync(join(p.home, 'state.sqlite'), { readOnly: true });
  try {
    expect(db.prepare('SELECT COUNT(*) AS n FROM events WHERE id = ?').get(matches[0].id)?.n).toBe(0);
  } finally {
    db.close();
  }
  const resumeArgs = [
    'events',
    '--since',
    String(before.events.length),
    '--generation',
    before.generation,
    '--anchor',
    before.anchor,
    '--json',
  ];
  const first = p.runRecovery(...resumeArgs);
  expect(first.status, first.stderr).toBe(0);
  expectIndexedOnce(p, matches[0].id);
  const stream = JSON.parse(first.stdout);
  expect(stream.events.filter((entry: { event: { id: string } }) => entry.event.id === matches[0].id)).toHaveLength(1);
  const retry = p.run(...args);
  expect(retry.status, retry.stderr).toBe(0);
  const second = p.run(...resumeArgs);
  expect(second.status, second.stderr).toBe(0);
  expect(JSON.parse(second.stdout)).toEqual(stream);
}, 40_000);
