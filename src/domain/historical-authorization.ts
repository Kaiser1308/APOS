import { z } from 'zod';
import type { GoalEvent } from './transitions.js';
import type { HistoricalSource } from './historical-lock.js';

const sha = z.string().regex(/^[0-9a-f]{40,64}$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
export const historicalAuthorizationSchema = z
  .object({
    originGoal: z.string().regex(/^GOAL-[A-Z0-9-]+$/),
    lockCommit: sha,
    path: z
      .string()
      .min(1)
      .refine(
        path =>
          !/[?*\[\]\\\r\n\0]/.test(path) &&
          !path.startsWith('/') &&
          !path.endsWith('/') &&
          !path.split('/').some(part => !part || part === '.' || part === '..'),
      ),
    old: hash,
    new: z.union([hash, z.literal('none')]),
    commit: sha,
    goalVersion: z.number().int().positive(),
    reason: z.string().trim().min(1),
    by: z.enum(['human', 'on-behalf']),
    onBehalf: z.string().trim().min(1).optional(),
  })
  .refine(value => value.by !== 'on-behalf' || Boolean(value.onBehalf));
export type HistoricalAuthorization = z.infer<typeof historicalAuthorizationSchema> & {
  id: string;
  used: boolean;
  active: boolean;
};
export type OwnedAuthorization = HistoricalAuthorization & { consumerGoal: string };

/** Apply used lineage in ancestry order, then exact unused decisions for this candidate. */
export function resolveHistoricalAuthorizations(input: {
  paths: Map<string, HistoricalSource[]>;
  actual: ReadonlyMap<string, string>;
  ancestors: ReadonlySet<string>;
  authorizations: OwnedAuthorization[];
  consumer?: string;
  version?: number;
  commit: string;
}): { paths: Map<string, HistoricalSource[]>; used: string[] } {
  const paths = new Map([...input.paths].map(([path, sources]) => [path, sources.map(source => ({ ...source }))]));
  const rank = new Map([...input.ancestors].reverse().map((sha, index) => [sha, index]));
  const used = input.authorizations
    .filter(item => item.used && rank.has(item.commit))
    .sort((a, b) => rank.get(a.commit)! - rank.get(b.commit)!);
  const transitions = new Map<string, string>();
  for (const item of used) {
    const key = `${item.originGoal}\0${item.lockCommit}\0${item.path}\0${item.old}`;
    const prior = transitions.get(key);
    if (prior !== undefined && prior !== item.new) {
      paths.get(item.path)?.push({ originGoal: item.originGoal, lockCommit: item.lockCommit, hash: item.new });
      continue;
    }
    const source = paths
      .get(item.path)
      ?.find(
        source =>
          source.originGoal === item.originGoal && source.lockCommit === item.lockCommit && source.hash === item.old,
      );
    if (source) {
      source.hash = item.new;
      transitions.set(key, item.new);
    }
  }
  const applied: string[] = [];
  for (const [path, sources] of paths) {
    const actual = input.actual.get(path) ?? 'none';
    const conflict = new Set(sources.map(source => source.hash)).size > 1;
    const matching = sources.map(source =>
      input.authorizations.find(
        item =>
          !item.used &&
          item.active &&
          item.consumerGoal === input.consumer &&
          item.goalVersion === input.version &&
          item.commit === input.commit &&
          item.path === path &&
          item.originGoal === source.originGoal &&
          item.lockCommit === source.lockCommit &&
          item.old === source.hash &&
          item.new === actual,
      ),
    );
    if (conflict && matching.some(item => !item)) continue;
    sources.forEach((source, i) => {
      const item = matching[i];
      if (item && (conflict || source.hash !== actual)) {
        source.hash = actual;
        applied.push(item.id);
      }
    });
  }
  return { paths, used: [...new Set(applied)] };
}

/** Authorization events remain immutable; a green receipt uses an ID and later revisions void only unused IDs. */
export function historicalAuthorizations(events: GoalEvent[]): HistoricalAuthorization[] {
  const entries: HistoricalAuthorization[] = [];
  for (const event of events) {
    if (event.type === 'historical-authorized') {
      entries.push({ ...historicalAuthorizationSchema.parse(event.data), id: event.id, used: false, active: true });
      continue;
    }
    const data = event.data as
      | { historicalUsed?: unknown; report?: { result?: unknown; historicalUsed?: unknown }; result?: unknown }
      | undefined;
    const green =
      event.type === 'tests-locked' ||
      event.type === 'solo-how-activated' ||
      (event.type === 'package-gate-recorded' && data?.report?.result === 'green') ||
      ((event.type === 'gate-recorded' || event.type === 'close-gate-recorded') && data?.result === 'green');
    const ids = event.type === 'package-gate-recorded' ? data?.report?.historicalUsed : data?.historicalUsed;
    if (green && Array.isArray(ids)) for (const entry of entries) if (ids.includes(entry.id)) entry.used = true;
    if (['goal-revised', 'outcome-revised', 'outcome-stopped'].includes(event.type))
      for (const entry of entries) if (!entry.used) entry.active = false;
  }
  return entries;
}
