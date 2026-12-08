import { z } from 'zod';
import { createHash } from 'node:crypto';
import type { ExecutionProposal } from './contracts.js';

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
              why: z.enum(['floor', 'lead', 'trigger', 'goal-flag', 'goal-kind', 'proof', 'risk']),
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

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map(key => [key, canonical(object[key])]),
  );
};

/** The same identity is shared by the producer and append validator; prior event IDs are CAS inputs. */
export function riskEvidenceId(evidence: Omit<RiskEvidence, 'id'>): string {
  const json = JSON.stringify(canonical({ ...evidence, priorEventIds: undefined })).replace(/\r\n/g, '\n');
  return createHash('sha256').update(json, 'utf8').digest('hex');
}

/** Stable identity of the current execution proposal, with a package identity at submit. */
export function riskExecutionIdentity(
  proposal: Pick<ExecutionProposal, 'id' | 'version'>,
  pkg?: { id: string; version: number },
): string {
  return `${proposal.id}@${proposal.version}${pkg ? `:${pkg.id}@${pkg.version}` : ''}`;
}
