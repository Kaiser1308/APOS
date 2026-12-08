import { z } from 'zod';
import { UserError } from './errors.js';
import { stageLayersSchema } from './layer-plan.js';

const namedText = z.string().trim().min(1);
const id = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9-]+$/);
const version = z.number().int().positive();
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const commit = z.string().regex(/^[0-9a-fA-F]{40,64}$/);

const proposalSchema = z
  .object({
    id,
    version: z
      .number({
        error: issue =>
          issue.input === undefined
            ? 'proposal.version is required: use a positive integer; for a revision use a version greater than the previous proposal version'
            : undefined,
      })
      .int()
      .positive(),
    goalId: id,
    goalVersion: version,
    mode: z.enum(['solo-direct', 'solo-phased', 'multi-wp']),
    approach: namedText,
    risks: z.array(namedText),
    baseCommit: commit.optional(),
    /** Hash of the source the Lead planned from; the controller refuses a plan made against another source. */
    sourceSha256: sha256.optional(),
    estimatedCost: z
      .object({ spendUsd: z.number().nonnegative().optional(), wallMinutes: z.number().positive() })
      .optional(),
    /** Why one owner beats splitting, or why splitting beats one owner. */
    rationale: namedText.optional(),
    /** Why splitting beats one owner; required for Multi-WP. */
    splitRationale: namedText.optional(),
    /** Paths whose change forces an independent review (shared interfaces, schemas). */
    sharedPaths: z.array(namedText).default([]),
    /** Solo: the globs WP-MAIN may change; Multi-WP packages carry their own. Required at `lead commit` for a Goal pinned to a setup. */
    paths: z.array(namedText).min(1).optional(),
    /** Empty skeleton files of the public entries (`entries`): the tester commits them, the worker fills them in. */
    stubPaths: z.array(namedText).optional(),
    /** The public entry points acceptance tests may call. */
    entries: z.array(namedText).optional(),
    /** Solo: layers added to WP-MAIN, by stage, on top of the setup's floor. Each must exist in the pinned setup. */
    layers: stageLayersSchema.optional(),
    acceptanceMapping: z.array(
      z.object({ acceptanceId: id, verification: namedText, level: z.literal('goal').optional() }),
    ),
    verificationStrategy: namedText,
  })
  .superRefine((proposal, ctx) => {
    if (proposal.mode !== 'multi-wp') return;
    if (!proposal.splitRationale && !proposal.rationale)
      ctx.addIssue({
        code: 'custom',
        path: ['splitRationale'],
        message: 'Multi-WP needs a split rationale compared with Solo',
      });
    if (!proposal.estimatedCost)
      ctx.addIssue({
        code: 'custom',
        path: ['estimatedCost'],
        message: 'Multi-WP needs a cost estimate covering packages, integration and review',
      });
  });

/**
 * Controller-only budget the Human approves with the Goal: wall minutes from `goal select` to `verified`, and how
 * many red gates one package may have. It never appears in Goal documents.
 */
const appetiteSchema = z
  .object({
    size: z.enum(['S', 'M', 'L']),
    maxWallMinutes: z.number().int().positive(),
    maxAttempts: z.number().int().min(1).max(10),
    overrun: z.enum(['stop', 'ask']).optional(),
    /** The name an older APOS wrote; its `maxSpendUsd` is dropped, APOS cannot measure spend without running agents. */
    overrunPolicy: z.enum(['stop', 'ask']).optional(),
  })
  .transform(({ overrunPolicy, overrun, ...rest }) => ({ ...rest, overrun: overrun ?? overrunPolicy ?? 'ask' }));
export type Appetite = z.infer<typeof appetiteSchema>;
export function parseAppetite(value: unknown): Appetite {
  return appetiteSchema.parse(value);
}

export type ExecutionProposal = z.infer<typeof proposalSchema>;

export function parseExecutionProposal(value: unknown): ExecutionProposal {
  return proposalSchema.parse(value);
}
export function proposalRationale(proposal: ExecutionProposal): string | undefined {
  return proposal.rationale ?? proposal.splitRationale;
}
export function assertProposalRationale(proposal: ExecutionProposal, recovery = ''): void {
  if (!proposalRationale(proposal))
    throw new UserError(
      `Proposal rationale (or splitRationale) is required: explain why this Goal uses one Solo owner or splits into packages${recovery}`,
    );
}
