import { globToRegExp, rootedGlobs } from './glob.js';
import type { LayerId } from './layers.js';
import type { Stage } from './layer-plan.js';
import type { ProjectSetup } from './project-setup.js';

export type RiskTier = 'light' | 'normal' | 'high';
type RiskSetup = Extract<ProjectSetup, { schemaVersion: 3 }>;
export type RiskAssessmentInput = {
  setup: RiskSetup;
  stage: Stage;
  kind: string;
  flags: string[];
  paths: string[];
  proposal: { level: RiskTier; reason: string; tags?: string[] };
  prior?: { tier: RiskTier; tags: string[] };
  /** Explicit repo-relative glob scopes for shared files outside part roots. */
  systemPaths?: string[];
  /** Approved proof references that cover this impact, supplied by the caller. */
  approvedProofTools?: string[];
};

const tiers: RiskTier[] = ['light', 'normal', 'high'];
const sorted = (values: Iterable<string>): string[] => [...new Set(values)].sort();
const matches = (path: string, globs: string[]): boolean =>
  globs.some(glob => new RegExp(globToRegExp(glob).source, 's').test(path));
const under = (path: string, root: string): boolean => root === '.' || path === root || path.startsWith(`${root}/`);
const validPath = (path: string): boolean =>
  !!path &&
  !path.startsWith('/') &&
  !/^[a-zA-Z]:/.test(path) &&
  !path.includes('\\') &&
  !path.includes('\0') &&
  !path.split('/').some(segment => !segment || segment === '.' || segment === '..');

/** Classifies already collected raw Git paths; collection failures must be handled by the caller. */
export function assessRisk(input: RiskAssessmentInput): {
  tier: RiskTier;
  tags: string[];
  ruleHits: string[];
  tools: string[];
  problems: string[];
} {
  const { setup, stage, proposal } = input;
  const policy = setup.riskPolicy;
  const tags = new Set([...(proposal.tags ?? []), ...(input.prior?.tags ?? [])]);
  const hits = new Set<string>();
  const problems: string[] = [];
  let tier = proposal.level;
  const promote = (candidate: RiskTier) => {
    if (tiers.indexOf(candidate) > tiers.indexOf(tier)) tier = candidate;
  };
  if (input.prior) promote(input.prior.tier);
  const touched = new Set<string>();
  const paths: string[] = [];
  for (const path of input.paths) {
    if (!validPath(path)) {
      problems.push(`unclassifiable path ${JSON.stringify(path)}`);
      promote('normal');
      continue;
    }
    const owners = Object.entries(setup.parts).filter(([, part]) => under(path, part.root));
    if (!owners.length && !matches(path, input.systemPaths ?? [])) {
      problems.push(`path outside configured scopes ${JSON.stringify(path)}`);
      promote('normal');
      continue;
    }
    paths.push(path);
    if (!matches(path, policy.lightPaths)) promote('normal');
    const maxRoot = Math.max(-1, ...owners.map(([, part]) => (part.root === '.' ? 0 : part.root.length)));
    for (const [name, part] of owners) {
      if ((part.root === '.' ? 0 : part.root.length) === maxRoot) touched.add(name);
      if (matches(path, rootedGlobs(part.root, part.needsHuman))) {
        if (policy.signals.needsHuman) tags.add(policy.signals.needsHuman);
        else problems.push(`needsHuman signal lacks tag for ${JSON.stringify(path)}`);
        promote('high');
      }
      if (matches(path, rootedGlobs(part.root, part.tests?.infra ?? []))) {
        if (policy.signals.testInfra) tags.add(policy.signals.testInfra);
        else problems.push(`testInfra signal lacks tag for ${JSON.stringify(path)}`);
        promote('high');
      }
    }
  }
  for (const rule of policy.rules) {
    const when = rule.when;
    if (when.paths && !paths.some(path => matches(path, when.paths!))) continue;
    if (when.kinds && !when.kinds.some(kind => kind === input.kind)) continue;
    if (when.flags && !when.flags.every(flag => input.flags.includes(flag))) continue;
    if (when.minParts && touched.size < when.minParts) continue;
    hits.add(rule.id);
    for (const tag of rule.tags) tags.add(tag);
  }
  for (const name of tags) {
    const tag = Object.hasOwn(policy.tags, name) ? policy.tags[name] : undefined;
    if (!tag) problems.push(`risk tag ${name} is not defined`);
    else promote(tag.tier);
  }
  const tools = new Set<string>();
  for (const level of tiers.slice(0, tiers.indexOf(tier) + 1))
    for (const ref of policy.minimums[level]?.[stage] ?? []) tools.add(ref);
  for (const name of tags) {
    const tag = Object.hasOwn(policy.tags, name) ? policy.tags[name] : undefined;
    for (const ref of tag?.checks[stage] ?? []) tools.add(ref);
  }
  if (
    proposal.level === 'high' &&
    !(proposal.tags ?? []).some(name => {
      const tag = Object.hasOwn(policy.tags, name) ? policy.tags[name] : undefined;
      return tag && Object.values(tag.checks).some(refs => refs && refs.length > 0);
    }) &&
    !input.approvedProofTools?.length
  )
    problems.push('high proposal needs a mapped tag or approved proof');
  for (const ref of tools) {
    const [scope, layer, ...id] = ref.split('.');
    const layers =
      scope === 'system'
        ? setup.system
        : scope && Object.hasOwn(setup.parts, scope)
          ? setup.parts[scope]?.layers
          : undefined;
    const tool = layers?.[layer as LayerId]?.find(item => item.id === id.join('.'));
    if (!tool) problems.push(`risk tool ${ref} is not defined`);
    else if (tool.when && tool.when !== 'always') problems.push(`risk tool ${ref} requires a flag`);
  }
  return { tier, tags: sorted(tags), ruleHits: sorted(hits), tools: sorted(tools), problems: sorted(problems) };
}
