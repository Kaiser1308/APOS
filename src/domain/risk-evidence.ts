import { z } from 'zod';
import { createHash } from 'node:crypto';
import type { ExecutionProposal } from './contracts.js';
import type { GoalState } from './transitions.js';

const sha = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const tier = z.enum(['light', 'normal', 'high']);
const phase = z.enum(['submit', 'integrate', 'close', 'post-merge']);
const stage = z.enum(['submit', 'integrate', 'close']);
const layer = z.enum(['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6']);
export const riskEvidenceSchema = z
  .object({
    id: hash,
    algorithm: z.literal(1),
    pin: z.object({ version: z.number().int().positive(), commit: sha, sha256: hash }).strict(),
    goalId: z.string().min(1),
    goalVersion: z.number().int().positive(),
    sourceSha256: hash,
    phase,
    stage,
    scope: z.string().min(1),
    executionIdentity: z.string().min(1),
    proposal: z.object({ level: tier, reason: z.string().min(1), tags: z.array(z.string()).optional() }).strict(),
    flags: z.array(z.string()),
    pairs: z.array(z.object({ base: sha, head: sha }).strict()),
    paths: z.array(z.string()),
    excluded: z.array(z.string()),
    tier,
    tags: z.array(z.string()),
    ruleHits: z.array(z.string()),
    tools: z.array(z.string()),
    problems: z.array(z.string()),
    plan: z
      .object({
        stage,
        runs: z.array(
          z
            .object({
              part: z.string(),
              layer,
              tool: z.string(),
              format: z.string(),
              why: z.enum(['floor', 'lead', 'trigger', 'goal-flag', 'goal-kind', 'proof', 'risk', 'compile']),
              reduced: z.boolean().optional(),
            })
            .strict(),
        ),
        skipped: z.array(z.string()),
      })
      .strict(),
    reductions: z.array(z.object({ stage, layer }).strict()),
    priorEventIds: z.array(z.string()),
  })
  .strict();
export type RiskEvidence = z.infer<typeof riskEvidenceSchema>;

/** Key-sorted copy of a JSON value: the one canonical form every risk identity hashes. */
export const canonicalRiskValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalRiskValue);
  if (value === null || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map(key => [key, canonicalRiskValue(object[key])]),
  );
};
const digest = (value: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(canonicalRiskValue(value)).replace(/\r\n/g, '\n'), 'utf8')
    .digest('hex');

/** The same identity is shared by the producer and append validator; prior event IDs are CAS inputs. */
export function riskEvidenceId(evidence: Omit<RiskEvidence, 'id'>): string {
  return digest({ ...evidence, priorEventIds: undefined });
}

/** Stable identity of the current execution proposal: the Goal-level phases (integrate, close, post-merge). */
export function riskExecutionIdentity(proposal: Pick<ExecutionProposal, 'id' | 'version'>): string {
  return `${proposal.id}@${proposal.version}`;
}

/** The packages `packageId` builds on, directly or not: only their progress changes what its gate sees. */
function dependenciesOf(state: GoalState, packageId: string): Set<string> {
  const seen = new Set<string>();
  const todo = [...(state.packages?.[packageId]?.spec.dependencies ?? [])];
  while (todo.length) {
    const id = todo.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    todo.push(...(state.packages?.[id]?.spec.dependencies ?? []));
  }
  return seen;
}

/**
 * Binds the gate inputs of one package at submit; the producer and the append validator share it. Its own
 * `needs-human` and `tests-infra` exceptions are left out: approving them is what a recheck is for.
 */
export function riskPackageExecutionIdentity(state: GoalState, packageId: string): string {
  const dependencies = dependenciesOf(state, packageId);
  const packages = Object.entries(state.packages ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, item]) => ({
      id,
      spec: item.spec,
      ...(dependencies.has(id)
        ? { status: item.status, delivery: item.gate?.deliveryCommit, result: item.gate?.result }
        : {}),
    }));
  const exceptions = (state.exceptions ?? []).filter(
    item => !(item.ref === packageId && (item.kind === 'needs-human' || item.kind === 'tests-infra')),
  );
  const { spec, proposal, setupVersion, testLock, reviewTests, manualConfirmations, hotfix } = state;
  const bound = { spec, proposal, setupVersion, testLock, reviewTests, manualConfirmations, hotfix };
  return digest({ ...bound, exceptions, packages });
}
