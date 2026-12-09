import { UserError } from '../domain/errors.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';
import { sourceDigest } from '../domain/gate.js';
import type { EventLog } from './event-log.js';
import type { SqliteStore } from './sqlite.js';
import type { ProjectLog } from './project-log.js';
import type { UnreadableGoals } from './unreadable-goals.js';
import { historicalGitProofSchema } from '../domain/historical-git-proof.js';
import { readHistoricalGit } from './historical-git.js';
import { historicalAuthorizations } from '../domain/historical-authorization.js';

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
export function assertHistoricalReceipt(
  event: GoalEvent,
  current: GoalState | undefined,
  digest: () => string,
  repo: string,
  events: GoalEvent[],
): void {
  if (event.type === 'historical-authorized') {
    const expected = (event.data as { expectedGoalEventsDigest?: unknown } | undefined)?.expectedGoalEventsDigest;
    if (typeof expected !== 'string' || expected !== sourceDigest(JSON.stringify(events.map(item => item.id))))
      throw new UserError('Goal history changed while authorizing historical bytes; retry');
  }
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
  const outer = event.data as
    { expectedHistoricalGit?: unknown; closeBinding?: { expectedHistoricalGit?: unknown } } | undefined;
  const raw =
    event.type === 'outcome-accepted' ? outer?.closeBinding?.expectedHistoricalGit : outer?.expectedHistoricalGit;
  const data = event.data as
    { historicalUsed?: unknown; result?: unknown; report?: { result?: unknown; historicalUsed?: unknown } } | undefined;
  const green =
    event.type === 'tests-locked' ||
    event.type === 'solo-how-activated' ||
    (event.type === 'package-gate-recorded' && data?.report?.result === 'green') ||
    ((event.type === 'gate-recorded' || event.type === 'close-gate-recorded') && data?.result === 'green');
  const used = green
    ? event.type === 'package-gate-recorded'
      ? data?.report?.historicalUsed
      : data?.historicalUsed
    : undefined;
  if (used !== undefined && (!Array.isArray(used) || used.some(id => typeof id !== 'string')))
    throw new UserError('Invalid historical authorization receipt');
  if (Array.isArray(used) && used.length && raw === undefined)
    throw new UserError('Historical authorization needs a Git receipt');
  if (raw !== undefined) {
    const proof = historicalGitProofSchema.parse(raw);
    if (binding?.expectedHistoricalCommit !== undefined && proof.candidate !== binding.expectedHistoricalCommit)
      throw new UserError('Historical receipt candidate changed; rerun the check');
    const seen = readHistoricalGit(repo, proof.candidate, proof.locks, proof.paths, proof.setups, proof.originBlobs);
    if (seen.commit !== proof.candidate || seen.fingerprint !== proof.fingerprint)
      throw new UserError('Historical Git objects changed during the check; rerun it');
    for (const id of Array.isArray(used) ? used : []) {
      const item = historicalAuthorizations(events).find(entry => entry.id === id);
      if (
        !item ||
        item.used ||
        !item.active ||
        item.goalVersion !== current?.spec.version ||
        item.commit !== proof.candidate ||
        !proof.paths.includes(item.path) ||
        !seen.ancestors.has(item.lockCommit) ||
        (seen.hashes.get(item.path) ?? 'none') !== item.new
      )
        throw new UserError('Historical authorization no longer matches this candidate');
    }
  }
}
