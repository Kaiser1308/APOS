import { execFileSync } from 'node:child_process';
import { UserError } from '../domain/errors.js';
import { parseProjectSetup } from '../domain/project-setup.js';
import { yamlCodec } from '../domain/setup-codec.js';
import type { SetupHistory } from '../domain/setup-history.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';

// These events cannot approve a plan, execute work, provide gate evidence, or verify/close a Goal.
const BOOKKEEPING: ReadonlySet<GoalEvent['type']> = new Set([
  'goal-drafted',
  'goal-revised',
  'appetite-set',
  'blocked',
  'decision-logged',
  'review-submitted',
  'finding-recorded',
  'human-notified',
  'outcome-revised',
  'outcome-stopped',
  'documents-published',
  'solo-how-discarded',
]);

export function assertRiskApproval(
  repo: string,
  loadHistory: () => SetupHistory,
  current: GoalState | undefined,
  event: GoalEvent,
): void {
  const read = (version: number) => {
    const approved = loadHistory().approvals.find(item => item.version === version);
    if (!approved)
      throw new UserError(`Setup version ${version} was never approved: a Goal can only pin an approved setup`);
    return pinnedSchemaVersion(repo, version, approved.commit, approved.sha256);
  };
  if (event.type === 'goal-approved' || event.type === 'risk-goal-approved') {
    const pinned = (event.data as { setupVersion?: number } | undefined)?.setupVersion;
    if (pinned !== undefined && (read(pinned) === 3) !== (event.type === 'risk-goal-approved'))
      throw new UserError('Risk setup requires risk-goal-approved; legacy setup requires ordinary approval');
  }
  if (current?.setupVersion !== undefined && !current.risk && !BOOKKEEPING.has(event.type)) {
    // Only a log written before approvals were checked can hold an ordinary approval of a risk setup. A pin this
    // checkout cannot read is not taken as one: what needs the pinned setup (a gate) loads it and fails on its own.
    let version: number | undefined;
    try {
      version = read(current.setupVersion);
    } catch (error) {
      if (!(error instanceof UnreadablePin)) throw error;
    }
    if (version === 3)
      throw new UserError('Goal references a risk setup without risk-goal-approved; revise and approve it again');
  }
}

class UnreadablePin extends UserError {}
/** Schema version of an approved setup, by the commit and digest it was approved at; immutable, so cached per process. */
const schemaVersions = new Map<string, 2 | 3>();
function pinnedSchemaVersion(repo: string, version: number, commit: string, sha256: string): 2 | 3 {
  const key = JSON.stringify([repo, commit.toLowerCase(), sha256]);
  const cached = schemaVersions.get(key);
  if (cached) return cached;
  let text: string;
  try {
    text = execFileSync('git', ['-C', repo, 'show', `${commit}:.apos/project.yaml`], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    throw new UnreadablePin(
      `Setup v${version} cannot be read from its approved commit ${commit}: fetch that commit into this checkout, then retry`,
    );
  }
  const parsed = parseProjectSetup(text, yamlCodec);
  if (parsed.version === 1 || parsed.sha256 !== sha256)
    throw new UserError('Pinned setup does not match approved hash');
  schemaVersions.set(key, parsed.version);
  return parsed.version;
}
