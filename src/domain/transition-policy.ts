import type { GoalState } from './transitions.js';

export function requireThat(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
/** How far past the approved minutes `at` is, as text; undefined while inside the budget (or when there is none). */
export function minutesOverBudget(state: GoalState, at: string): string | undefined {
  if (!state.appetite || !state.selectedAt) return undefined;
  const used = Math.round((Date.parse(at) - Date.parse(state.selectedAt)) / 60_000);
  return used > state.appetite.maxWallMinutes
    ? `${used} min since goal select, approved ${state.appetite.maxWallMinutes} min`
    : undefined;
}

export const attemptLimit = (state: GoalState): number => state.appetite?.maxAttempts ?? 3;

export const FULL_SHA = /^[0-9a-fA-F]{40,64}$/;
