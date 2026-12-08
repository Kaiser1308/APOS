import { execFileSync } from 'node:child_process';
import { UserError } from '../domain/errors.js';
import { parseProjectSetup } from '../domain/project-setup.js';
import { yamlCodec } from '../domain/setup-codec.js';
import type { SetupHistory } from '../domain/setup-history.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';

export function assertRiskApproval(
  repo: string,
  history: SetupHistory,
  current: GoalState | undefined,
  event: GoalEvent,
): void {
  const read = (version: number) => {
    const approved = history.approvals.find(item => item.version === version);
    if (!approved)
      throw new UserError(`Setup version ${version} was never approved: a Goal can only pin an approved setup`);
    const text = execFileSync('git', ['-C', repo, 'show', `${approved.commit}:.apos/project.yaml`], {
      encoding: 'utf8',
    });
    const parsed = parseProjectSetup(text, yamlCodec);
    if (parsed.version === 1 || parsed.sha256 !== approved.sha256)
      throw new UserError('Pinned setup does not match approved hash');
    return parsed.version;
  };
  if (current?.risk && !['goal-selected', 'appetite-set', 'goal-revised'].includes(event.type))
    throw new UserError('Risk policy gate execution is not available in this build');
  if (event.type === 'goal-approved' || event.type === 'risk-goal-approved') {
    const pinned = (event.data as { setupVersion?: number } | undefined)?.setupVersion;
    if (pinned !== undefined && (read(pinned) === 3) !== (event.type === 'risk-goal-approved'))
      throw new UserError('Risk setup requires risk-goal-approved; legacy setup requires ordinary approval');
  }
  if (
    current?.setupVersion !== undefined &&
    !current.risk &&
    event.type !== 'goal-revised' &&
    read(current.setupVersion) === 3
  )
    throw new UserError('Goal references a risk setup without risk-goal-approved; revise and approve it again');
}
