import type { GoalEvent, GoalState } from './transitions.js';
import { waitStartSchema, waitEndSchema } from './wait-events.js';

type Interval = {
  waitId: string;
  scope: string;
  reason: string;
  by: string;
  note: string;
  startedAt: string;
  endedAt: string | null;
  status: string;
  endBy: string | null;
  endNote: string | null;
};
type Scope = { recordedMinutes: number | null; error: string | null; intervals: Interval[] };

function summarize(intervals: Interval[], asOf: string): Scope {
  if (!intervals.length) return { recordedMinutes: null, error: null, intervals };
  const ranges: [number, number][] = [];
  let invalid = false;
  for (const item of intervals) {
    const start = Date.parse(item.startedAt);
    const end = Date.parse(item.endedAt ?? asOf);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end > Date.parse(asOf)) invalid = true;
    else ranges.push([start, end]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let current: [number, number] | undefined;
  for (const [start, end] of ranges) {
    if (!current) current = [start, end];
    else if (start > current[1]) {
      total += current[1] - current[0];
      current = [start, end];
    } else current[1] = Math.max(current[1], end);
  }
  if (current) total += current[1] - current[0];
  return {
    recordedMinutes: invalid ? null : Math.round(total / 60_000),
    error: invalid ? 'Invalid wait interval' : null,
    intervals,
  };
}

export function buildWaitReport(goalId: string, state: GoalState, events: GoalEvent[], asOf: string) {
  const selectIndex = events.length - 1 - [...events].reverse().findIndex(event => event.type === 'goal-selected');
  const selected = events[selectIndex]?.type === 'goal-selected' ? events[selectIndex] : undefined;
  const goal: Interval[] = [];
  const packages = new Map<string, { packageId: string; occurrenceId: string; intervals: Interval[] }>();
  const occurrences = new Map<string, string>();
  const active = new Map<string, Interval>();
  const seen = new Set<string>();
  let inconsistent = false;
  if (state.status !== 'legacy' && selected) {
    for (const event of events.slice(selectIndex)) {
      const data = event.data;
      if (event.type === 'package-added' || event.type === 'package-plan-added') {
        const item = data as { id?: string; spec?: { id?: string } } | undefined;
        const id = item?.spec?.id ?? item?.id;
        if (id) occurrences.set(id, event.id);
      }
      if (event.type === 'package-removed') {
        const removed = data as { packageId?: string } | undefined;
        if (removed?.packageId) occurrences.delete(removed.packageId);
      }
      if (event.type === 'proposal-approved' && state.proposal?.mode !== 'multi-wp')
        occurrences.set('WP-MAIN', event.id);
      if (event.type === 'wait-started') {
        const start = waitStartSchema.parse(data);
        if (start.selectionEventId !== selected.id) continue;
        const item: Interval = {
          waitId: start.waitId,
          scope: start.scope,
          reason: start.reason,
          by: start.by,
          note: start.note,
          startedAt: event.at,
          endedAt: null,
          status: 'open',
          endBy: null,
          endNote: null,
        };
        if (seen.has(start.waitId)) inconsistent = true;
        seen.add(start.waitId);
        active.set(start.waitId, item);
        if (start.scope === 'goal') goal.push(item);
        else {
          const packageId = start.scope.slice('package:'.length);
          const occurrenceId = occurrences.get(packageId) ?? 'unknown';
          const key = `${packageId}\0${occurrenceId}`;
          const group = packages.get(key) ?? { packageId, occurrenceId, intervals: [] };
          group.intervals.push(item);
          packages.set(key, group);
        }
      }
      if (event.type === 'wait-ended') {
        const end = waitEndSchema.parse(data);
        const item = active.get(end.waitId);
        if (item) {
          item.endedAt = event.at;
          item.status = end.resolution;
          item.endBy = end.by;
          item.endNote = end.note;
          active.delete(end.waitId);
        } else inconsistent = true;
      }
      if (event.type === 'outcome-stopped' || event.type === 'outcome-accepted' || event.type === 'outcome-revised') {
        for (const item of active.values()) {
          item.endedAt = event.at;
          item.status = 'period-ended';
        }
        active.clear();
      }
    }
  }
  return {
    schemaVersion: 1,
    goalId,
    selectionEventId: state.status === 'legacy' ? null : (selected?.id ?? null),
    asOf,
    coverage: state.status === 'legacy' || inconsistent || (!goal.length && !packages.size) ? 'unknown' : 'partial',
    goal:
      state.status === 'legacy'
        ? { recordedMinutes: null, error: 'legacy history', intervals: [] }
        : inconsistent
          ? { ...summarize(goal, asOf), recordedMinutes: null, error: 'Incomplete wait history' }
          : summarize(goal, asOf),
    packages: [...packages.values()].map(group => ({
      packageId: group.packageId,
      occurrenceId: group.occurrenceId,
      ...summarize(group.intervals, asOf),
      ...(group.occurrenceId === 'unknown' || inconsistent
        ? { recordedMinutes: null, error: inconsistent ? 'Incomplete wait history' : 'Package occurrence unknown' }
        : {}),
    })),
  };
}
