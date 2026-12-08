import { z } from 'zod';
import type { LayerId } from './layers.js';
import type { LayerSpec, PartSetup } from './project-setup.js';

const stages = z.enum(['submit', 'integrate', 'close']);
const tier = z.enum(['light', 'normal', 'high']);
const id = z.string().regex(/^[a-z][a-z0-9-]*$/);
const glob = z
  .string()
  .min(1)
  .refine(
    value =>
      !value.startsWith('/') &&
      !/^[a-zA-Z]:/.test(value) &&
      !value.includes('\\') &&
      !/[\[\]{}!]/.test(value) &&
      !value.split('/').some(part => !part || part === '.' || part === '..'),
    'glob must be repo-relative',
  );
const toolRef = z.string().regex(/^[a-z][a-z0-9-]*\.L[0-6]\..+$/, 'expected part.Ln.tool');
const checks = z.partialRecord(stages, z.array(toolRef).min(1));
const rule = z
  .object({
    id,
    tags: z.array(id).min(1),
    when: z
      .object({
        paths: z.array(glob).min(1).optional(),
        kinds: z
          .array(z.enum(['feature', 'bugfix', 'characterize', 'refactor', 'maintenance']))
          .min(1)
          .optional(),
        flags: z.array(z.string().min(1)).min(1).optional(),
        minParts: z.number().int().min(1).optional(),
      })
      .strict()
      .refine(value => Object.keys(value).length > 0, 'rule needs a condition'),
  })
  .strict();
export const riskPolicySchema = z
  .object({
    lightPaths: z.array(glob),
    systemPaths: z.array(glob).optional(),
    minimums: z.partialRecord(tier, checks),
    tags: z.record(id, z.object({ tier, checks }).strict()),
    rules: z.array(rule),
    signals: z.object({ needsHuman: id.optional(), testInfra: id.optional() }).strict(),
  })
  .strict();
export type RiskPolicy = z.infer<typeof riskPolicySchema>;

export function validateRiskPolicy(
  setup: { parts: Record<string, PartSetup>; system?: Partial<Record<LayerId, LayerSpec[]>>; riskPolicy: RiskPolicy },
  ctx: z.RefinementCtx,
): void {
  const { riskPolicy: policy } = setup;
  const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
  const validateChecks = (entries: Partial<Record<'submit' | 'integrate' | 'close', string[]>>) => {
    for (const refs of Object.values(entries))
      for (const ref of refs ?? []) {
        const [scope, layer, ...name] = ref.split('.');
        const layers =
          scope === 'system'
            ? setup.system
            : scope && Object.hasOwn(setup.parts, scope)
              ? setup.parts[scope]?.layers
              : undefined;
        const tool = layers?.[layer as LayerId]?.find(item => item.id === name.join('.'));
        if (!tool) issue(`risk tool ${ref} is not defined`);
        else if (tool.when && tool.when !== 'always') issue(`risk tool ${ref} requires a flag`);
      }
  };
  for (const entries of Object.values(policy.minimums)) if (entries) validateChecks(entries);
  for (const [name, tag] of Object.entries(policy.tags)) {
    validateChecks(tag.checks);
    if (!Object.values(tag.checks).some(refs => refs && refs.length)) issue(`risk tag ${name} needs checks`);
  }
  const seen = new Set<string>();
  for (const rule of policy.rules) {
    if (seen.has(rule.id)) issue(`duplicate risk rule id ${rule.id}`);
    seen.add(rule.id);
    for (const tag of rule.tags) if (!Object.hasOwn(policy.tags, tag)) issue(`risk tag ${tag} is not defined`);
  }
  for (const [signal, configured] of [
    ['needsHuman', Object.values(setup.parts).some(part => part.needsHuman.length)],
    ['testInfra', Object.values(setup.parts).some(part => (part.tests?.infra.length ?? 0) > 0)],
  ] as const) {
    if (!configured && !policy.signals[signal]) continue;
    const tagId = policy.signals[signal];
    const tag = tagId && Object.hasOwn(policy.tags, tagId) ? policy.tags[tagId] : undefined;
    if (!tag || tag.tier !== 'high' || !Object.values(tag.checks).some(refs => refs && refs.length))
      issue(`${signal} needs a high risk tag with checks`);
  }
}
