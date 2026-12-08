import type { GoalSpec, RiskProposal } from './contracts.js';
import { UserError } from './errors.js';
import type { ProjectSetup } from './project-setup.js';
import { proofDemands, proofToolProblems } from './proof-tools.js';
import { goalNeedsTests } from './test-plan.js';

export function riskApproval(goal: GoalSpec, setup: Extract<ProjectSetup, { schemaVersion: 3 }>): RiskProposal {
  if ((goal.kind && goal.kind !== 'feature' && goal.kind !== 'bugfix') || goal.hotfixOf)
    throw new UserError('Risk setup is supported only for new feature and bugfix Goals');
  const proofProblems = proofToolProblems(goal, setup);
  if (proofProblems.length) throw new UserError(proofProblems.join('; '));
  if (goalNeedsTests(goal)) {
    const parts = Object.values(setup.parts).filter(part => part.tests?.paths.length);
    if (!parts.length) throw new UserError('Risk Goal needing locked tests requires tests.paths');
    if (
      !parts.some(part =>
        Object.values(part.layers).some(tools =>
          tools?.some(
            tool => (tool.format === 'junit' || tool.format === 'apos-json') && (!tool.when || tool.when === 'always'),
          ),
        ),
      )
    )
      throw new UserError('Risk Goal needing locked tests requires an always-enabled test report tool');
  }
  const risk = goal.risk ?? { level: 'normal', reason: 'No risk proposal; normal is the default' };
  const tags = [...(risk.tags ?? [])];
  for (const name of tags)
    if (!Object.hasOwn(setup.riskPolicy.tags, name)) throw new UserError(`Risk tag ${name} is not defined`);
  if (risk.level === 'high' && !tags.some(name => setup.riskPolicy.tags[name]?.tier === 'high')) {
    const inferred = new Set<string>();
    for (const proof of proofDemands(goal)) {
      const matches = Object.entries(setup.riskPolicy.tags).filter(
        ([, tag]) => tag.tier === 'high' && tag.checks.close?.includes(proof.tool),
      );
      if (matches.length !== 1)
        throw new UserError(`Proof ${proof.tool} needs an explicit mapped high tag: mapping is absent or ambiguous`);
      inferred.add(matches[0]![0]);
    }
    if (!inferred.size)
      throw new UserError('High risk requires an explicit mapped high tag or an unambiguous proof mapping');
    tags.push(...inferred);
  }
  const approved = { ...risk, ...(tags.length ? { tags } : {}) };
  // Every Goal is submitted and closed; integrate is checked by `lead commit` once a Multi-WP plan is known.
  const stuck = riskStageProblems(approved, setup, ['submit', 'close']);
  if (stuck.length) throw new UserError(`${stuck.join('; ')}: the Goal could never pass that stage`);
  return approved;
}

type RiskStage = 'submit' | 'integrate' | 'close';
/** A high Goal is assessed at each stage against its high tags: one of them must name checks there, or the stage cannot pass. */
export function riskStageProblems(
  risk: RiskProposal,
  setup: Extract<ProjectSetup, { schemaVersion: 3 }>,
  stages: RiskStage[],
): string[] {
  if (risk.level !== 'high') return [];
  const tags = risk.tags ?? [];
  return stages
    .filter(
      stage =>
        !tags.some(name => {
          const tag = Object.hasOwn(setup.riskPolicy.tags, name) ? setup.riskPolicy.tags[name] : undefined;
          return tag?.tier === 'high' && (tag.checks[stage]?.length ?? 0) > 0;
        }),
    )
    .map(stage => `high risk needs a high tag with checks at ${stage} (tags: ${tags.join(', ') || 'none'})`);
}
