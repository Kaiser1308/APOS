import { auditHistorical } from './historical-audit.js';
import { UserError } from '../domain/errors.js';
import type { SetupCodec } from '../domain/setup-codec.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { ProjectEvent } from '../domain/setup-history.js';
import type { CheckResult, HistoricalViolation } from '../domain/gate.js';
import type { HistoricalGitProof } from '../domain/historical-git-proof.js';
export type { HistoricalViolation } from '../domain/gate.js';

export type HistoricalReceipt = {
  digest: string;
  commit: string;
  violations: HistoricalViolation[];
  reasons: string[];
  used: string[];
  gitProof: HistoricalGitProof;
};
export type HistoricalCheck = (goalId: string, commit: string) => HistoricalReceipt;
export const historicalFields = (history: HistoricalReceipt) => ({
  historicalViolations: history.violations,
  historicalDigest: history.digest,
  historicalUsed: history.used,
  historicalGit: history.gitProof,
});
export const historicalGuard = (history: HistoricalReceipt) => ({
  expectedHistoricalDigest: history.digest,
  expectedHistoricalCommit: history.commit,
  expectedHistoricalGit: history.gitProof,
});
export const historicalResult = (history: HistoricalReceipt): CheckResult => ({
  checkId: 'APOS-HISTORICAL',
  status: history.violations.length ? 'fail' : 'pass',
  reason: history.reasons.join('; ') || 'historical locked bytes match',
  base: [],
  delivery: [],
  newFailures: [],
});
type History = GoalRepository & { projectEvents(): ProjectEvent[]; historicalDigest(goal: string): string };

/** Capture the absence of origin locks under a journal digest for a later atomic append. */
export function historicalSnapshot(journal: History, goalId: string): { digest: string; hasOriginLock: boolean } {
  const digest = journal.historicalDigest(goalId);
  const hasOriginLock = journal
    .listGoals()
    .some(goal => goal.spec.id !== goalId && journal.events(goal.spec.id).some(event => event.type === 'tests-locked'));
  if (journal.historicalDigest(goalId) !== digest)
    throw new UserError('Historical history changed during the check; rerun it');
  return { digest, hasOriginLock };
}

/** Capture the cross-Goal history before and after reading the committed objects; append checks the same digest. */
export function historicalCheck(repo: string, journal: History, codec: SetupCodec): HistoricalCheck {
  return (goalId, commit) => {
    const digest = journal.historicalDigest(goalId);
    const audit = auditHistorical(repo, journal, journal.projectEvents(), commit, codec, goalId);
    if (journal.historicalDigest(goalId) !== digest)
      throw new UserError('Historical history changed during the check; rerun it');
    if (audit.commit.toLowerCase() !== commit.toLowerCase())
      throw new UserError('The candidate commit identity changed');
    const violations: HistoricalViolation[] = [
      ...audit.drift.map(item => ({
        ...item,
        kind: item.actual === 'none' ? ('deleted' as const) : ('modified' as const),
      })),
      ...audit.conflicts.map(item => ({ ...item, kind: 'conflict' as const })),
      ...(audit.shallow
        ? audit.unreachable.map(item => ({ ...item, kind: 'shallow' as const, path: '', expected: '', actual: '' }))
        : []),
    ];
    const reasons = violations.map(item =>
      item.kind === 'conflict'
        ? `conflicting historical hashes ${item.path}: ${item.sources.map(source => `${source.originGoal} ${source.lockCommit} ${source.hash}`).join('; ')}`
        : item.kind === 'shallow'
          ? `${item.originGoal} ${item.lockCommit}: fetch the full history`
          : `${item.originGoal} ${item.lockCommit} ${item.path}: expected ${item.expected}, actual ${item.actual}`,
    );
    return { digest, commit: audit.commit, violations, reasons, used: audit.historicalUsed, gitProof: audit.gitProof };
  };
}
