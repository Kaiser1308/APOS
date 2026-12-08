import { z } from 'zod';
import { sourceDigest } from '../domain/gate.js';
import { UserError } from '../domain/errors.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';

const schema = z.object({
  confirmedEvents: z.array(z.string()),
  expectedGoalEventsDigest: z.string(),
  deliveryGateId: z.string(),
  verifiedCommit: z.string(),
  closeGateId: z.string().optional(),
  postMergeGateId: z.string().optional(),
});

/** Current writers bind a close to its confirmation and gates; historical events replay unchanged. */
export function assertCloseBinding(event: GoalEvent, state: GoalState | undefined, events: GoalEvent[]): void {
  const input = (event.data as { closeBinding?: unknown } | undefined)?.closeBinding;
  if (input === undefined) throw new UserError('A close confirmation binding is required for new outcome events');
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new UserError('Invalid close confirmation binding');
  const binding = parsed.data;
  const ids = events.map(item => item.id);
  if (
    sourceDigest(JSON.stringify(ids)) !== binding.expectedGoalEventsDigest ||
    binding.confirmedEvents.some((id, index) => ids[index] !== id) ||
    events
      .slice(binding.confirmedEvents.length)
      .some(item =>
        ['solo-execution-reopened', 'outcome-revised', 'goal-revised', 'solo-how-activated'].includes(item.type),
      ) ||
    state?.verifiedCommit !== binding.verifiedCommit ||
    state?.gate?.gateId !== binding.deliveryGateId ||
    (binding.closeGateId !== undefined && state?.closeGate?.gateId !== binding.closeGateId) ||
    (binding.postMergeGateId !== undefined && state?.postMergeGate?.gateId !== binding.postMergeGateId)
  )
    throw new UserError(
      `Goal history or gate changed since close confirmation for ${event.goalId}; confirm and run close again`,
    );
}
