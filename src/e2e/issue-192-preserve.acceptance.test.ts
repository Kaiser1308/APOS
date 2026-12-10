import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildCli, buildOldCli, cleanup, executingProject, selectedProject } from './issue-192-fixture.test-support.js';

beforeAll(() => {
  buildCli();
  buildOldCli();
}, 120_000);
afterAll(cleanup);

it('AC-9 preserves selected goal JSON and event stream on old history', () => {
  const p = selectedProject();
  const list = p.run('goal', 'list', '--json');
  expect(list.status, list.stderr).toBe(0);
  expect(JSON.parse(list.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'selected' })]),
  );
  const show = p.run('goal', 'show', 'GOAL-001', '--json');
  expect(show.status).toBe(3);
  expect(JSON.parse(show.stdout)).toMatchObject({ goalId: 'GOAL-001' });
  const events = p.run('events', '--since', '0', '--initialize', '--json');
  expect(events.status, events.stderr).toBe(0);
  const stream = JSON.parse(events.stdout);
  expect(stream.schemaVersion).toBe(1);
  expect(stream.events.map((entry: { event: { type: string } }) => entry.event.type)).toEqual([
    'goal-drafted',
    'goal-approved',
    'documents-published',
    'goal-selected',
  ]);
});

it('AC-8 preserves ask policy when the wall clock exceeds the budget without waits', () => {
  const p = executingProject();
  p.setNow('2026-11-07T04:01:00.000Z');
  const list = p.run('goal', 'list', '--json');
  expect(list.status, list.stderr).toBe(0);
  expect(JSON.parse(list.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'executing' })]),
  );
  const result = p.run('package', 'submit', 'GOAL-001', 'WP-MAIN', '--commit', p.base, '--json');
  expect(result.status).toBe(1);
  expect(result.stderr).toMatch(/blocked: time budget exhausted/i);
  const state = p.run('goal', 'list', '--json');
  expect(JSON.parse(state.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'blocked' })]),
  );
  const events = p.run('events', '--since', '0', '--initialize', '--json');
  expect(events.status, events.stderr).toBe(0);
  expect(JSON.parse(events.stdout).events.map((item: { event: { type: string } }) => item.event.type)).toContain(
    'blocked',
  );
});

it('AC-8 stop policy refuses an over-budget submission without a blocker', () => {
  const p = executingProject();
  p.setSelectedAt('2026-11-07T00:00:00.000Z', 240, 'stop');
  p.setNow('2026-11-07T04:00:30.000Z');
  const submit = p.run('package', 'submit', 'GOAL-001', 'WP-MAIN', '--commit', p.base, '--json');
  expect(submit.status).toBe(1);
  expect(submit.stderr).toMatch(/time budget exhausted.*policy is stop/i);
  const list = p.run('goal', 'list', '--json');
  expect(JSON.parse(list.stdout)).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'executing' })]),
  );
  const events = p.run('events', '--since', '0', '--initialize', '--json');
  expect(events.status, events.stderr).toBe(0);
  expect(JSON.parse(events.stdout).events.map((item: { event: { type: string } }) => item.event.type)).not.toContain(
    'blocked',
  );
});

it('AC-8 exactly the budget and below half-minute do not block on time', () => {
  for (const now of ['2026-11-07T04:00:00.000Z', '2026-11-07T04:00:29.000Z']) {
    const p = executingProject();
    p.setNow(now);
    const submit = p.run('package', 'submit', 'GOAL-001', 'WP-MAIN', '--commit', p.base, '--json');
    expect(submit.status).toBe(1);
    expect(submit.stderr).not.toMatch(/time budget exhausted/i);
    expect(JSON.parse(submit.stdout)).toMatchObject({
      command: 'package submit',
      verdict: 'red',
      result: 'red',
      goalStatus: 'executing',
    });
    const packages = p.run('package', 'list', 'GOAL-001');
    expect(packages.status, packages.stderr).toBe(0);
    expect(JSON.parse(packages.stdout)['WP-MAIN']).toMatchObject({ status: 'red', attempts: 1 });
    const events = p.run('events', '--since', '0', '--initialize', '--json');
    expect(events.status, events.stderr).toBe(0);
    const types = JSON.parse(events.stdout).events.map((item: { event: { type: string } }) => item.event.type);
    expect(types).toEqual(expect.arrayContaining(['package-submitted', 'package-gate-recorded']));
    expect(types).not.toContain('blocked');
    const list = p.run('goal', 'list', '--json');
    expect(JSON.parse(list.stdout)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'GOAL-001', status: 'executing' })]),
    );
  }
}, 120_000);

it('AC-9 preserves HTTP detail and snapshot on old history', async () => {
  const p = selectedProject();
  const server = await p.ui();
  try {
    const detail = await fetch(`${server.url}/api/goals/GOAL-001`);
    expect(detail.status).toBe(200);
    const body = await detail.json();
    expect(JSON.stringify(body)).toContain('GOAL-001');
    const snapshot = await fetch(`${server.url}/api/snapshot`);
    expect(snapshot.status).toBe(200);
    expect(JSON.stringify(await snapshot.json())).toContain('GOAL-001');
  } finally {
    server.child.kill();
  }
});

it('AC-9 preserves existing metrics and cursor resume on old history', () => {
  const p = selectedProject();
  p.setNow('2026-11-07T01:00:00.000Z');
  const metrics = p.run('metrics', 'show', 'GOAL-001');
  expect(metrics.status, metrics.stderr).toBe(0);
  expect(JSON.parse(metrics.stdout)).toEqual({
    goalId: 'GOAL-001',
    status: 'selected',
    submitsByPackage: {},
    redGates: 0,
    minutes: 60,
  });
  const first = p.run('events', '--since', '0', '--initialize', '--json');
  expect(first.status, first.stderr).toBe(0);
  const cursor = JSON.parse(first.stdout);
  p.addEvents([
    {
      id: 'EV-192-HUMAN',
      goalId: 'GOAL-001',
      type: 'human-notified',
      at: '2026-11-07T01:00:00.000Z',
      data: { note: 'fixture' },
    },
  ]);
  const resume = p.run(
    'events',
    '--since',
    String(cursor.events.length),
    '--generation',
    cursor.generation,
    '--anchor',
    cursor.anchor,
    '--json',
  );
  expect(resume.status, resume.stderr).toBe(0);
  const result = JSON.parse(resume.stdout);
  expect(result.schemaVersion).toBe(1);
  expect(result.generation).toBe(cursor.generation);
  expect(result.events.map((item: { event: { type: string } }) => item.event.type)).toEqual(['human-notified']);
});

it('AC-9 show and list JSON and metrics remain identical to the base reader on old history', () => {
  const p = selectedProject();
  p.setNow('2026-11-07T01:00:00.000Z');
  for (const args of [
    ['goal', 'list', '--json'],
    ['goal', 'show', 'GOAL-001', '--json'],
    ['metrics', 'show', 'GOAL-001'],
  ]) {
    const old = p.old(...args);
    const current = p.run(...args);
    expect(current.status, current.stderr).toBe(old.status);
    expect(JSON.parse(current.stdout)).toEqual(JSON.parse(old.stdout));
  }
});
