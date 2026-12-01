import { isWritableEventType } from './transitions.js';
import { LEGACY_EVENT_TYPES } from './legacy-events.js';

/** Event types in `events` that are neither written by this APOS nor legacy history: a newer APOS wrote them. */
export function unknownEventTypes(events: readonly { type: string }[]): string[] {
  return [
    ...new Set(
      events.map(item => item.type).filter(type => !isWritableEventType(type) && !LEGACY_EVENT_TYPES.has(type)),
    ),
  ];
}

/**
 * Why a Goal with such events is neither shown nor changed: replay would skip what they changed (a reopen, for
 * example), so any state or gate derived from the rest of the log could be stale.
 */
export const unreadableReason = (goalId: string, types: readonly string[]): string =>
  `${goalId} has events this APOS build does not know (${types.join(', ')}): a newer APOS wrote them. Upgrade APOS to read or change this Goal`;

/** Why a command that needs every Goal is refused while some cannot be read. */
export const someGoalsUnreadable = (goalIds: readonly string[]): string =>
  `Some Goals cannot be read by this APOS build (${goalIds.join(', ')}): a newer APOS wrote events it does not know. Upgrade APOS; commands that need every Goal are refused until then`;
