import { expect, it } from 'vitest';
import { buildWaitReport } from './wait-report.js';
import type { GoalEvent, GoalState } from './transitions.js';

it('keeps selection correlation at snapshot level, not in intervals', () => {
  const at = '2026-12-10T09:00:00.000Z';
  const events: GoalEvent[] = [
    { id: 'selection', goalId: 'GOAL-001', type: 'goal-selected', at },
    {
      id: 'start',
      goalId: 'GOAL-001',
      type: 'wait-started',
      at,
      data: {
        waitId: '11111111-1111-4111-8111-111111111111',
        selectionEventId: 'selection',
        scope: 'goal',
        reason: 'human-decision',
        by: 'lead',
        note: 'decision',
      },
    },
  ];
  const state = { status: 'selected', selected: true, evidence: [], reviews: [] } as GoalState;
  const report = buildWaitReport('GOAL-001', state, events, at);
  expect(report.selectionEventId).toBe('selection');
  expect(report.goal.intervals).toEqual([
    {
      waitId: '11111111-1111-4111-8111-111111111111',
      scope: 'goal',
      reason: 'human-decision',
      by: 'lead',
      note: 'decision',
      startedAt: at,
      endedAt: null,
      status: 'open',
      endBy: null,
      endNote: null,
    },
  ]);
});
