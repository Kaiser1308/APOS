import { createHash } from 'node:crypto';
import {
  historicalObligations,
  compareHistorical,
  type HistoricalLock,
  type HistoricalSource,
} from '../domain/historical-lock.js';
import { parseTestLock } from '../domain/test-lock.js';
import { applyEvent, type GoalState } from '../domain/transitions.js';
import { replaySetupHistory } from '../domain/setup-history.js';
import { parseProjectSetup } from '../domain/project-setup.js';
import { rootedGlobs } from '../domain/glob.js';
import { InvariantError } from '../domain/errors.js';
import type { SetupCodec } from '../domain/setup-codec.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { ProjectEvent } from '../domain/setup-history.js';
import { readHistoricalGit } from '../store/historical-git.js';
import {
  historicalAuthorizations,
  resolveHistoricalAuthorizations,
  type OwnedAuthorization,
} from '../domain/historical-authorization.js';

/** One snapshot of journal locks and one batch of Git objects feed this read-only audit. */
export function auditHistorical(
  repo: string,
  journal: GoalRepository,
  projectEvents: ProjectEvent[],
  candidate: string,
  codec: SetupCodec,
  consumer?: string,
) {
  const history = replaySetupHistory(projectEvents);
  const locks: (HistoricalLock & { setupVersion?: number })[] = [];
  const authorizations: OwnedAuthorization[] = [];
  for (const goal of journal.listGoals()) {
    const events = journal.events(goal.spec.id);
    authorizations.push(...historicalAuthorizations(events).map(item => ({ ...item, consumerGoal: goal.spec.id })));
    if (goal.spec.id === consumer) continue;
    let atLock: GoalState | undefined;
    for (const event of events) {
      atLock = applyEvent(atLock, event);
      if (event.type === 'tests-locked')
        locks.push({
          originGoal: goal.spec.id,
          lock: parseTestLock(event.data),
          manifests: [],
          setupVersion: atLock.setupVersion,
        });
    }
  }
  const approvals = history.approvals.filter(item => locks.some(lock => lock.setupVersion === item.version));
  const paths = [...new Set(locks.flatMap(item => Object.keys({ ...item.lock.infra, ...item.lock.files })))];
  const origins = locks.flatMap(item =>
    Object.keys({ ...item.lock.infra, ...item.lock.files }).map(path => `${item.lock.commit}:${path}`),
  );
  const lockCommits = [
    ...new Set([
      ...locks.map(item => item.lock.commit.toLowerCase()),
      ...approvals.map(item => item.commit.toLowerCase()),
    ]),
  ];
  const setupCommits = [
    ...approvals.map(item => item.commit.toLowerCase()),
    /^[0-9a-f]{40,64}$/i.test(candidate) ? candidate.toLowerCase() : candidate,
  ];
  const git = readHistoricalGit(repo, candidate, lockCommits, paths, setupCommits, origins);
  const gitProof = {
    candidate: git.commit,
    locks: lockCommits,
    paths,
    setups: setupCommits,
    originBlobs: origins,
    fingerprint: git.fingerprint,
  };
  const unreachable = locks
    .filter(item => git.missing.has(item.lock.commit.toLowerCase()))
    .map(item => ({ originGoal: item.originGoal, lockCommit: item.lock.commit }));
  if (git.shallow && unreachable.length)
    return {
      commit: git.commit,
      shallow: true,
      uniqueFiles: 0,
      uniqueBytes: 0,
      drift: [],
      conflicts: [],
      unreachable,
      historicalUsed: [] as string[],
      gitProof,
      sources: new Map<string, HistoricalSource[]>(),
    };
  const manifests = new Map<number, string[]>();
  for (const approval of approvals) {
    const approvedCommit = approval.commit.toLowerCase();
    const original = git.setups.get(approvedCommit);
    const bytes =
      original ?? (git.shallow && git.missing.has(approvedCommit) ? git.setups.get(setupCommits.at(-1)!) : undefined);
    if (!bytes) throw new InvariantError(`Missing approved setup at ${approval.commit}`);
    const parsed = parseProjectSetup(bytes.toString('utf8'), codec);
    if (parsed.version === 1 || parsed.sha256 !== approval.sha256)
      throw new InvariantError(`Approved setup v${approval.version} does not match its hash`);
    manifests.set(
      approval.version,
      Object.values(parsed.setup.parts).flatMap(part => rootedGlobs(part.root, part.manifests ?? [])),
    );
  }
  for (const item of locks) item.manifests = manifests.get(item.setupVersion ?? 0) ?? [];
  for (const item of locks) {
    if (!git.ancestors.has(item.lock.commit.toLowerCase())) continue;
    for (const [path, hash] of Object.entries({ ...item.lock.infra, ...item.lock.files })) {
      const bytes = git.originBlobs.get(`${item.lock.commit}:${path}`);
      if (!bytes || createHash('sha256').update(bytes).digest('hex') !== hash)
        throw new InvariantError(`Locked bytes do not match ${item.originGoal} ${item.lock.commit} ${path}`);
    }
  }
  const obligations = historicalObligations(locks, git.ancestors, consumer);
  const resolved = resolveHistoricalAuthorizations({
    paths: obligations,
    actual: git.hashes,
    ancestors: git.ancestors,
    authorizations,
    consumer,
    version: consumer ? journal.getGoal(consumer)?.spec.version : undefined,
    commit: git.commit,
  });
  const compared = compareHistorical(resolved.paths, git.hashes);
  const uniqueBytes = [...obligations.keys()].reduce((sum, path) => sum + (git.sizes.get(path) ?? 0), 0);
  return {
    commit: git.commit,
    shallow: git.shallow,
    uniqueFiles: obligations.size,
    uniqueBytes,
    ...compared,
    unreachable,
    historicalUsed: resolved.used,
    gitProof,
    sources: resolved.paths,
  };
}
