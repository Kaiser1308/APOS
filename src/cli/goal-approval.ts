import { UserError } from '../domain/errors.js';
import { FLAG_PATTERN, MUTATION_FLAG } from '../domain/goal-flags.js';
import { proofToolProblems } from '../domain/proof-tools.js';
import type { ProjectJournal } from '../store/journal.js';
import type { CliContext } from './context.js';
import { pinnedSetupOf } from './test-lock-wiring.js';
import { riskApproval } from '../domain/risk-approval.js';

export function latestLegacySetupVersion(ctx: CliContext, journal: ProjectJournal): number | undefined {
  for (const approval of [...journal.setupHistory().approvals].reverse()) {
    const setup = pinnedSetupOf(ctx, journal, approval.version);
    if (setup?.schemaVersion === 2) return approval.version;
  }
  return undefined;
}

export function approvalRisk(ctx: CliContext, journal: ProjectJournal, id: string, version: number | undefined) {
  const setup = pinnedSetupOf(ctx, journal, version);
  if (setup?.schemaVersion !== 3) return undefined;
  const state = journal.getGoal(id);
  if (!state) throw new UserError(`Goal not found: ${id}`);
  return riskApproval(state.spec, setup);
}

/**
 * The checks `goal approve` and `bug approve` share, run before anything is written: which approved setup the Goal is
 * pinned to (`latest` or a version), that the flags are words, that a mutation flag has a tool, and that the tools the
 * criteria name exist in that setup. Returns the setup version, undefined when the project has no approved setup.
 */
export function approvalSetupVersion(
  ctx: CliContext,
  journal: ProjectJournal,
  id: string,
  requested: string,
  flagList: string[],
): number | undefined {
  const approvals = journal.setupHistory().approvals;
  let setupVersion: number | undefined;
  if (requested === 'latest') {
    // Risk policy is opt-in, but defaulting past a newer risk setup would pin an older policy, or none, without a word.
    const newest = approvals.reduce<(typeof approvals)[number] | undefined>(
      (top, item) => (!top || item.version > top.version ? item : top),
      undefined,
    );
    setupVersion = latestLegacySetupVersion(ctx, journal);
    // Only a Goal that can carry a risk policy is asked (hotfix and maintenance have no --setup-version and stay legacy).
    const goal = journal.getGoal(id)?.spec;
    const riskEligible = !!goal && (!goal.kind || goal.kind === 'feature' || goal.kind === 'bugfix') && !goal.hotfixOf;
    if (riskEligible && newest && pinnedSetupOf(ctx, journal, newest.version)?.schemaVersion === 3)
      throw new UserError(
        `The newest approved setup v${newest.version} is a risk setup: choose --setup-version ${newest.version} to use the risk policy, or ${
          setupVersion === undefined
            ? 'approve a legacy setup to pin one'
            : `--setup-version ${setupVersion} for the legacy setup`
        }`,
      );
  } else {
    setupVersion = Number(requested);
    if (!approvals.some(item => item.version === setupVersion))
      throw new UserError(
        `Setup version ${requested} was never approved (approved: ${approvals.map(item => item.version).join(', ') || 'none'})`,
      );
  }
  approvalRisk(ctx, journal, id, setupVersion);
  for (const flag of flagList)
    if (!FLAG_PATTERN.test(flag)) throw new UserError(`--flag ${flag}: a flag is a word (letters, digits, - and _)`);
  // Mutation needs a tool: a flag that switches nothing on would look like a guarantee that is not there.
  if (flagList.includes(MUTATION_FLAG)) {
    const setup = pinnedSetupOf(ctx, journal, setupVersion);
    const has = Object.values(setup?.parts ?? {}).some(part =>
      Object.values(part.layers).some(tools => tools?.some(tool => tool.when === `flag:${MUTATION_FLAG}`)),
    );
    if (!has)
      throw new UserError(
        `${id} cannot be approved with --flag ${MUTATION_FLAG}: the setup has no tool that says \`when: flag:${MUTATION_FLAG}\`. Add one to the setup (see https://github.com/Kaiser1308/APOS/blob/main/docs/catalog.md#mutation (current main; requires network; may differ from installed version)), approve it, then approve the Goal again`,
      );
  }
  // A benchmark or scan criterion names a tool of the setup the Goal is pinned to: approving one the setup lacks proves nothing.
  const goalSpec = journal.getGoal(id)?.spec;
  if (goalSpec?.acceptance.some(item => item.benchmark || item.scan)) {
    const setup = pinnedSetupOf(ctx, journal, setupVersion);
    const problems = setup
      ? proofToolProblems(goalSpec, setup)
      : [`${id} has benchmark or scan criteria but there is no approved setup to take their tools from`];
    if (problems.length) throw new UserError(`${id} cannot be approved:\n- ${problems.join('\n- ')}`);
  }
  return setupVersion;
}

/** The layers with no tests that the approval of setup `version` accepted (`--baseline-missing`), for the label of a Goal pinned to it. */
export function baselineMissingOf(journal: ProjectJournal, version: number | undefined): string[] {
  return journal.setupHistory().approvals.find(item => item.version === version)?.baselineMissing ?? [];
}
