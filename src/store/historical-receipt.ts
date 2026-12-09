import { UserError } from '../domain/errors.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';
import { sourceDigest } from '../domain/gate.js';
import type { EventLog } from './event-log.js';
import type { SqliteStore } from './sqlite.js';
import type { ProjectLog } from './project-log.js';
import type { UnreadableGoals } from './unreadable-goals.js';

export function historicalDigest(
  log: EventLog,
  store: SqliteStore,
  project: ProjectLog,
  unreadable: UnreadableGoals,
  consumer: string,
): string {
  unreadable.refuseAny();
  const goals = log
    .goals()
    .filter(id => id !== consumer)
    .map(id => [id, store.events(id).map(event => event.id)]);
  return sourceDigest(JSON.stringify({ goals, project: project.read().map(event => event.id) }));
}

/** Validate both the history snapshot and candidate under the append lock. */
export function assertHistoricalReceipt(event: GoalEvent, current: GoalState | undefined, digest: () => string): void {
  const receipt = (event.data as { expectedHistoricalDigest?: unknown } | undefined)?.expectedHistoricalDigest;
  if (receipt !== undefined && (typeof receipt !== 'string' || receipt !== digest()))
    throw new UserError('Historical Goal or setup history changed during the check; rerun it');
  const closeReceipt = (event.data as { closeBinding?: { expectedHistoricalDigest?: unknown } } | undefined)
    ?.closeBinding?.expectedHistoricalDigest;
  if (
    event.type === 'outcome-accepted' &&
    closeReceipt !== undefined &&
    (typeof closeReceipt !== 'string' || closeReceipt !== digest())
  )
    throw new UserError('Historical Goal or setup history changed during close; rerun it');
  const binding = event.data as
    | {
        expectedHistoricalCommit?: unknown;
        commit?: unknown;
        deliveryCommit?: unknown;
        report?: { deliveryCommit?: unknown };
      }
    | undefined;
  if (binding?.expectedHistoricalCommit !== undefined) {
    const actual =
      event.type === 'solo-how-activated'
        ? current?.soloHowCandidate?.commit
        : (binding.commit ?? binding.deliveryCommit ?? binding.report?.deliveryCommit);
    if (
      typeof binding.expectedHistoricalCommit !== 'string' ||
      typeof actual !== 'string' ||
      actual.toLowerCase() !== binding.expectedHistoricalCommit.toLowerCase()
    )
      throw new UserError('Historical receipt candidate changed; rerun the check');
  }
}
