import { afterAll, beforeAll, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildCli,
  buildOldCli,
  cleanup,
  executingProject,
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
