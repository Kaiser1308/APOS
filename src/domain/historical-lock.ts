import { matchesAny } from './glob.js';
import type { TestLock } from './test-lock.js';

export type HistoricalLock = { originGoal: string; lock: TestLock; manifests: string[] };
export type HistoricalSource = { originGoal: string; lockCommit: string; hash: string };
export type HistoricalDrift = {
  path: string;
  originGoal: string;
  lockCommit: string;
  expected: string;
  actual: string;
};
export type HistoricalConflict = { path: string; sources: HistoricalSource[] };

/** Select the newest applicable revision in each Goal's own lineage; different Goals never supersede one another. */
export function historicalObligations(locks: HistoricalLock[], ancestors: ReadonlySet<string>, consumer?: string) {
  const applicable = locks.filter(
    item => item.originGoal !== consumer && ancestors.has(item.lock.commit.toLowerCase()),
  );
  const superseded = new Set(
    applicable.flatMap(item =>
      item.lock.revisionOf ? [`${item.originGoal}\0${item.lock.revisionOf.toLowerCase()}`] : [],
    ),
  );
  const paths = new Map<string, HistoricalSource[]>();
  for (const item of applicable) {
    if (superseded.has(`${item.originGoal}\0${item.lock.commit.toLowerCase()}`)) continue;
    for (const [path, hash] of Object.entries({ ...item.lock.infra, ...item.lock.files })) {
      if (matchesAny(path, item.manifests)) continue;
      const sources = paths.get(path) ?? [];
      sources.push({ originGoal: item.originGoal, lockCommit: item.lock.commit.toLowerCase(), hash });
      paths.set(path, sources);
    }
  }
  return paths;
}

export function compareHistorical(paths: ReadonlyMap<string, HistoricalSource[]>, actual: ReadonlyMap<string, string>) {
  const drift: HistoricalDrift[] = [];
  const conflicts: HistoricalConflict[] = [];
  for (const [path, sources] of paths) {
    if (new Set(sources.map(source => source.hash)).size > 1) {
      conflicts.push({ path, sources });
      continue;
    }
    for (const source of sources) {
      const found = actual.get(path) ?? 'none';
      if (source.hash !== found)
        drift.push({
          path,
          originGoal: source.originGoal,
          lockCommit: source.lockCommit,
          expected: source.hash,
          actual: found,
        });
    }
  }
  return { drift, conflicts };
}
