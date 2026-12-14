import { createHash } from 'node:crypto';
import { z } from 'zod';
import { catalogToolSchema } from './catalog.js';
import { UserError } from './errors.js';
import { entryRuleSchema } from './entry-rule.js';
import { thresholdSchema } from './threshold.js';
import type { SetupCodec } from './setup-codec.js';
import { LAYER_IDS, type LayerId } from './layers.js';
import { riskPolicySchema, validateRiskPolicy } from './risk-policy.js';

export type { LayerId } from './layers.js';
const STAGES = ['submit', 'integrate', 'close'] as const;

const layerId = z.enum(LAYER_IDS);
const layerSpec = catalogToolSchema.extend({
  /** Allow consumers in one gate to use one sample when the execution inputs match. */
  shareInGate: z.boolean().optional(),
  /**
   * How often a test layer runs on the delivery before it is judged (default 1), or a `metric` is measured (default 3).
   * Runs that disagree make the layer `unverifiable`.
   */
  runs: z.number().int().min(1).max(5).optional(),
  /** `sarif`: the lowest finding level that turns the layer red (default `error`). */
  failOn: z.enum(['error', 'warning', 'note']).optional(),
  /** `metric`: the setup's own threshold; a Goal criterion that names the tool overrides it. */
  threshold: thresholdSchema.optional(),
});
export type LayerSpec = z.infer<typeof layerSpec>;

const layers = z.partialRecord(layerId, z.array(layerSpec)).superRefine((value, ctx) => {
  for (const [layer, tools] of Object.entries(value)) {
    const seen = new Set<string>();
    for (const tool of tools) {
      if (seen.has(tool.id)) ctx.addIssue({ code: 'custom', message: `duplicate tool id "${tool.id}" in ${layer}` });
      seen.add(tool.id);
    }
  }
});

/** A repo-relative directory: forward slashes, no `.`/`..` segments, no trailing slash; `.` is the repo root. */
const root = z
  .string()
  .trim()
  .transform(value => value.replaceAll('\\', '/'))
  .refine(
    value => !value.startsWith('/') && !/^[A-Za-z]:/.test(value) && !value.split('/').includes('..'),
    'root must be a directory inside the repo',
  )
  .transform(
    value =>
      value
        .split('/')
        .filter(part => part && part !== '.')
        .join('/') || '.',
  );

/**
 * Where a part keeps its tests and how to read them, copied from the catalog at draft time and pinned with the
 * setup. `paths` are globs relative to the part's `root`. Absent on a setup approved before phase 3: such a Goal
 * runs without test locking. The patterns are plain regex strings; the probe checks that they compile.
 */
const testsSchema = z.object({
  paths: z.array(z.string().min(1)).min(1),
  /** Globs (relative to `root`) of test infrastructure: conftest, runner config, setup files. */
  infra: z.array(z.string().min(1)).default([]),
  assertPatterns: z.array(z.string()).default([]),
  notImplementedPatterns: z.array(z.string()).default([]),
  loadErrorPatterns: z.array(z.string()).default([]),
  /** Copied from the catalog: how the test tool says there is no test (see `catalogEntrySchema`). Empty: the probe cannot tell. */
  noTestsExitCodes: z.array(z.number().int()).default([]),
  noTestsPatterns: z.array(z.string()).default([]),
  /** Copied from the catalog at draft time. Absent: tests are not held to the declared entries ("chưa kiểm"). */
  entryRule: entryRuleSchema.optional(),
});
export type PartTests = z.infer<typeof testsSchema>;

const partSchema = z.object({
  root,
  stack: z.string().trim().min(1).optional(),
  /** Whole-part compile or typecheck: the gate always runs it (`compile-all`), never narrowed by the layers. */
  compile: z.string().trim().min(1).optional(),
  layers,
  needsHuman: z.array(z.string().min(1)).default([]),
  forbid: z.array(z.string().min(1)).default([]),
  tests: testsSchema.optional(),
  /** Globs (relative to `root`) of the manifests and lockfiles a maintenance Goal may change. Copied from the catalog at draft time; absent on a setup approved before. */
  manifests: z.array(z.string().min(1)).min(1).optional(),
  note: z.string().optional(),
});
export type PartSetup = z.infer<typeof partSchema>;

const triggerSchema = z.object({
  when: z
    .object({ changed: z.array(z.string().min(1)).min(1).optional(), goalFlag: z.string().min(1).optional() })
    .refine(value => value.changed !== undefined || value.goalFlag !== undefined, 'when needs changed or goalFlag'),
  at: z.enum(STAGES),
  /** Each entry is `<part>.<layer>` or `system.<layer>`. */
  run: z
    .array(z.string().regex(/^[a-z][a-z0-9-]*\.L[0-6]$/, 'run entries look like "<part>.L2" or "system.L4"'))
    .min(1),
});

const setupBase = z.object({
  parts: z.record(z.string().regex(/^[a-z][a-z0-9-]*$/, 'part names are lowercase words'), partSchema),
  system: layers.optional(),
  floor: z.partialRecord(z.enum(STAGES), z.array(layerId)).optional(),
  triggers: z.array(triggerSchema).optional(),
  overlap: z
    .object({
      strict: z.boolean().default(false),
      allowed: z
        .array(
          z.object({
            layers: z
              .tuple([z.enum(['L1', 'L2', 'L3']), z.enum(['L1', 'L2', 'L3'])])
              .refine(pair => pair[0] !== pair[1], 'layers must differ'),
            reason: z.string().trim().min(1),
          }),
        )
        .default([]),
    })
    .optional(),
  mutation: z.object({ minScore: z.number().min(0).max(100) }).optional(),
});

const refineSetup = (setup: z.infer<typeof setupBase>, ctx: z.RefinementCtx) => {
  if (Object.hasOwn(setup.parts, 'system'))
    ctx.addIssue({ code: 'custom', message: '"system" is reserved for the layers that span parts, not a part name' });
  const byRoot = new Map<string, string>();
  for (const [name, part] of Object.entries(setup.parts)) {
    if (part.layers.L0?.some(tool => tool.id === 'compile-all'))
      ctx.addIssue({ code: 'custom', message: `part "${name}": "compile-all" is the id of the whole-part compile; rename the L0 tool` });
    const other = byRoot.get(part.root);
    if (other)
      ctx.addIssue({ code: 'custom', message: `parts "${other}" and "${name}" have the same root "${part.root}"` });
    byRoot.set(part.root, name);
  }
  const defined = (target: string): boolean => {
    const [scope, layer] = target.split('.') as [string, LayerId];
    const where = scope === 'system' ? setup.system : setup.parts[scope]?.layers;
    return (where?.[layer]?.length ?? 0) > 0;
  };
  for (const trigger of setup.triggers ?? [])
    for (const target of trigger.run)
      if (!defined(target))
        ctx.addIssue({ code: 'custom', message: `trigger runs ${target}, which the setup does not define` });
};
const setupV2 = setupBase.extend({ schemaVersion: z.literal(2) }).superRefine(refineSetup);
const setupV3 = setupBase
  .extend({ schemaVersion: z.literal(3), riskPolicy: riskPolicySchema })
  .superRefine(refineSetup)
  .superRefine(validateRiskPolicy);
export type ProjectSetup = z.infer<typeof setupV2> | z.infer<typeof setupV3>;

export type ParsedSetup =
  { version: 1 } | { version: 2; setup: z.infer<typeof setupV2> } | { version: 3; setup: z.infer<typeof setupV3> };

const describe = (error: z.ZodError): string =>
  error.issues.map(issue => `${issue.path.length ? `${issue.path.join('.')}: ` : ''}${issue.message}`).join('; ');

/**
 * Reads an already-parsed `.apos/project.yaml`. A repo from before setup v2 (schemaVersion 1, or an empty
 * file) has no setup: no guarantee depends on one. Anything else must be a valid v2 or v3 setup.
 */
export function parseSetupObject(value: unknown): ParsedSetup {
  if (value === null || value === undefined) return { version: 1 };
  const version = typeof value === 'object' ? (value as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (version === 1) return { version: 1 };
  if (version !== 2 && version !== 3) throw new UserError('.apos/project.yaml: schemaVersion must be 1, 2 or 3');
  const parsed = version === 2 ? setupV2.safeParse(value) : setupV3.safeParse(value);
  if (!parsed.success) throw new UserError(`.apos/project.yaml is not a valid setup: ${describe(parsed.error)}`);
  return parsed.data.schemaVersion === 2 ? { version: 2, setup: parsed.data } : { version: 3, setup: parsed.data };
}

/** sha256 of the setup text with line endings normalised, so Windows and Linux checkouts agree. */
export const setupSha256 = (text: string): string =>
  createHash('sha256').update(text.replace(/\r\n?/g, '\n')).digest('hex');

export type ParsedSetupText =
  | { version: 1 }
  | { version: 2; setup: z.infer<typeof setupV2>; sha256: string }
  | { version: 3; setup: z.infer<typeof setupV3>; sha256: string };

/** v2 preserves its normalized hash; v3 hashes the exact text committed to Git. */
export function parseProjectSetup(text: string, codec: SetupCodec): ParsedSetupText {
  let value: unknown;
  try {
    value = codec.parse(text);
  } catch (error) {
    throw new UserError(
      `.apos/project.yaml cannot be read: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
    );
  }
  const parsed = parseSetupObject(value);
  return parsed.version === 1
    ? parsed
    : { ...parsed, sha256: parsed.version === 3 ? createHash('sha256').update(text).digest('hex') : setupSha256(text) };
}
