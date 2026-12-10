import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildCli, cleanup, executingProject, selectedProject } from './issue-192-fixture.test-support.js';

beforeAll(buildCli, 120_000);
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
