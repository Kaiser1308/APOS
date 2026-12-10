import { afterAll, beforeAll, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildCli,
  buildOldCli,
  cleanup,
  executingProject,
  multiProject,
  selectedProject,
  startArgs,
  waitId,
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
function readEvents(p: ReturnType<typeof selectedProject>, initialize = false) {
  const result = p.run('events', '--since', '0', ...(initialize ? ['--initialize'] : []), '--json');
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
