import { protectedChanges } from '../domain/gate.js';
import type { GoalState } from '../domain/transitions.js';
import type { CommitInspector } from '../ports/commit-inspector.js';
import { untrustedProtectedFiles } from './protected-milestones.js';

export type RiskDiffPhase = 'submit' | 'integrate' | 'close' | 'post-merge';
export type RiskDiffProblem = {
  kind: 'missing-ref' | 'invalid-ref' | 'missing-commit' | 'diff-unreadable' | 'invalid-path';
  detail: string;
};
export type RiskDiffInput = {
  repo: string;
  inspector: CommitInspector;
  /** Immutable Goal snapshot captured with the event IDs before checks run. */
  state: GoalState;
  phase: RiskDiffPhase;
  head: string;
  planBase?: string;
  effectiveBase?: string;
  verified?: string;
  targetParent?: string;
};
export type RiskDiff = {
  pairs: { base: string; head: string }[];
  /** Every path, including verified metadata, exactly as returned by the inspector. */
  paths: string[];
  /** Verified metadata which can be excluded only from light classification. */
  excluded: string[];
  problems: RiskDiffProblem[];
};
const sha = /^[0-9a-f]{40}$|^[0-9a-f]{64}$/i;
const validPath = (path: string) =>
  !!path &&
  !path.startsWith('/') &&
  !/^[a-zA-Z]:/.test(path) &&
  !path.includes('\\') &&
  !path.includes('\0') &&
  !path.split('/').some(segment => !segment || segment === '.' || segment === '..');

/** Gather raw Git diff paths against all bases required by the phase. Problems must block the gate. */
export function collectRiskDiff(input: RiskDiffInput): RiskDiff {
  const required: [string, string | undefined][] = [
    ['head', input.head],
    ['planBase', input.planBase],
  ];
  if (input.phase === 'submit') required.push(['effectiveBase', input.effectiveBase]);
  if (input.phase === 'post-merge') required.push(['verified', input.verified], ['targetParent', input.targetParent]);
  const problems: RiskDiffProblem[] = [];
  const checked = new Map<string, boolean>();
  for (const [name, ref] of required) {
    if (!ref) {
      problems.push({ kind: 'missing-ref', detail: `${name} is required` });
      continue;
    }
    if (!sha.test(ref)) {
      problems.push({ kind: 'invalid-ref', detail: `${name} must be a full SHA: ${ref}` });
      continue;
    }
    const key = ref.toLowerCase();
    if (!checked.has(key)) {
      try {
        checked.set(key, input.inspector.exists(input.repo, ref));
      } catch {
        checked.set(key, false);
      }
    }
    if (!checked.get(key)) problems.push({ kind: 'missing-commit', detail: `${name} commit unavailable: ${ref}` });
  }
  if (problems.length) return { pairs: [], paths: [], excluded: [], problems };
  const head = input.head.toLowerCase();
  const bases = [...new Set(required.slice(1).map(([, ref]) => ref!.toLowerCase()))].sort();
  const pairs = bases.map(base => ({ base, head }));
  const paths = new Set<string>();
  for (const pair of pairs) {
    try {
      for (const path of input.inspector.files(input.repo, pair.head, pair.base)) {
        paths.add(path);
        if (!validPath(path))
          problems.push({ kind: 'invalid-path', detail: `unclassifiable path ${JSON.stringify(path)}` });
      }
    } catch (error) {
      problems.push({
        kind: 'diff-unreadable',
        detail: `${pair.base}..${pair.head}: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }
  const all = [...paths].sort();
  const protectedPaths = protectedChanges(input.state.spec.id, all);
  const untrusted = new Set(
    untrustedProtectedFiles({ getGoal: () => input.state }, input.state.spec.id, input.repo, head, protectedPaths, {
      verifyLockedMapMode: true,
    }),
  );
  return { pairs, paths: all, excluded: protectedPaths.filter(path => !untrusted.has(path)), problems };
}
