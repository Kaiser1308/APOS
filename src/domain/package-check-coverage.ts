import { UserError } from './errors.js';
import { parseWorkPackage } from './packages.js';
import type { GoalState } from './transitions.js';

/** Append-time policy: preserve the package's check set without changing historical event replay. */
export function assertPackageCheckCoverage(state: GoalState | undefined, value: unknown): void {
  if (state?.proposal?.mode !== 'multi-wp' || state.status === 'planned') return;
  const next = parseWorkPackage(value);
  const current = state.packages?.[next.id];
  if (!current) return; // The transition reports an unknown package.
  const retained = new Set(next.acceptance.flatMap(criterion => criterion.checkIds ?? []));
  const removed = [...new Set(current.spec.acceptance.flatMap(criterion => criterion.checkIds ?? []))].filter(
    checkId => !retained.has(checkId),
  );
  if (removed.length)
    throw new UserError(
      `Package ${next.id} revision cannot remove checkIds: ${removed.join(', ')}. Retain them and re-gate. Without locked tests or a pending test revision, use a new proposal to replan check ownership; otherwise retain the lock and escalate. Changes to WHAT require Goal reapproval`,
    );
}
