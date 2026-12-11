import { UserError } from '../domain/errors.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';

export function prepareWaitAppend(
  goalId: string,
  state: GoalState | undefined,
  events: GoalEvent[],
  create: (state: GoalState, events: GoalEvent[]) => GoalEvent | undefined,
): GoalEvent | undefined {
  if (!state) throw new UserError(`Unknown Goal: ${goalId}`);
  return create(state, events);
}
