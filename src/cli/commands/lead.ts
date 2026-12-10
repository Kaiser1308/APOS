import { newEvent } from '../../app/events.js';
import { SoloHowActivation } from '../../app/solo-how-activation.js';
import { SoloHowStage } from '../../app/solo-how-stage.js';
import { SoloHowPreview } from '../../app/solo-how-preview.js';
import { runnerFor } from '../test-lock-wiring.js';
import { assertProposalRationale, parseExecutionProposal, proposalRationale } from '../../domain/contracts.js';
import { GitCommitInspector } from '../../app/integration.js';
import { goalNeedsTests, setupLocksTests, testPlanProblems } from '../../domain/test-plan.js';
import { UserError } from '../../domain/errors.js';
import { bugfixPlan } from '../bugfix-plan.js';
import { maintenancePlan, maintenancePlanProblems } from '../maintenance-plan.js';
import { characterizePlan, refactorPlanProblems } from '../legacy-plan.js';
import { pinnedSetupOf } from '../test-lock-wiring.js';
import { planLayerProblems } from '../lead-layers.js';
import { riskStageProblems } from '../../domain/risk-approval.js';
import type { CliContext } from '../context.js';
import { historicalCheck } from '../../app/historical-gate.js';
import { yamlCodec } from '../../domain/setup-codec.js';
import { z } from 'zod';

const collect = (value: string, previous: string[]): string[] => [...previous, value];

export function registerLead(ctx: CliContext): void {
  const { program, write, writeError, repo, withJournal, withJournalAsync, options, readJsonFile } = ctx;
  const lead = program.command('lead');
  lead
    .command('propose')
    .option('--file <json>', 'the execution proposal')
    .option('--bugfix', 'plan a bugfix Goal as one Solo package: the Tester reproduces, the Worker fixes (with --goal)')
    .option(
      '--characterize',
      'plan a characterize Goal as one Solo package: the Tester captures the behaviour in tests, no code changes (with --goal)',
    )
    .option(
      '--maintenance',
      'plan a maintenance Goal as one Solo package: the Worker changes manifests and lockfiles, no Tester (with --goal)',
    )
    .option('--goal <id>', 'with --bugfix, --characterize or --maintenance: the Goal to plan')
    .option(
      '--base <sha>',
      'with --bugfix, --characterize or --maintenance: the commit the work starts from (default: HEAD)',
    )
    .option(
      '--stub <path>',
      'with --bugfix: a module the reproduction imports (default: the Goal repro hint); repeatable',
      collect,
      [],
    )
    .option('--by <name>', 'who proposes, for the log', 'lead')
    .action(
      (flags: {
        file?: string;
        bugfix?: boolean;
        characterize?: boolean;
        maintenance?: boolean;
        goal?: string;
        base?: string;
        stub: string[];
        by: string;
      }) =>
        withJournal(journal => {
          if ([flags.file, flags.bugfix, flags.characterize, flags.maintenance].filter(Boolean).length !== 1)
            throw new UserError(
              'Give one of --file <json>, --bugfix --goal <id>, --characterize --goal <id> or --maintenance --goal <id>',
            );
          const sample = flags.bugfix
            ? bugfixPlan(ctx, journal, flags)
            : flags.characterize
              ? characterizePlan(ctx, journal, flags)
              : flags.maintenance
                ? maintenancePlan(ctx, journal, flags)
                : undefined;
          const input = sample ?? readJsonFile(flags.file!);
          const parsed = parseExecutionProposal(input);
          const by = flags.by;
          assertProposalRationale(parsed);
          const current = journal.getGoal(parsed.goalId);
          if (!current) throw new Error(`Goal does not exist: ${parsed.goalId}`);
          // No Lead worktree to read the base from any more: the plan names it, and it must be a real commit.
          const inspector = options.inspector ?? new GitCommitInspector();
          if (!parsed.baseCommit || !inspector.exists(repo(), parsed.baseCommit))
            throw new UserError('proposal.baseCommit must be the full sha of a commit that exists in this repo');
          const planned = parsed;
          const state = current;
          const proposal =
            planned.sourceSha256 || !state ? planned : { ...planned, sourceSha256: state.spec.source.sha256 };
          if (state?.hotfix && proposal.baseCommit?.toLowerCase() !== state.hotfix.before)
            throw new UserError(
              `${state.spec.id} answers for the hotfix ${state.hotfix.commit}: its plan starts from the commit before it, ${state.hotfix.before}, where the bug is red`,
            );
          if (!state || proposal.goalVersion !== state.spec.version)
            throw new Error('Proposal targets stale Goal version');
          const mapped = new Set(proposal.acceptanceMapping.map(item => item.acceptanceId));
          if (state.spec.acceptance.some(item => !mapped.has(item.id)))
            throw new Error('Every Goal acceptance criterion needs a verification mapping');
          journal.append(
            newEvent(proposal.goalId, state.proposal ? 'proposal-revised' : 'proposal-drafted', { ...proposal, by }),
          );
          write(`Proposed ${proposal.id}`);
          const mappings = z
            .object({
              acceptanceMapping: z.array(z.object({ workPackageId: z.unknown() })),
            })
            .safeParse(input);
          const packageIds = new Set(
            mappings.success
              ? mappings.data.acceptanceMapping.flatMap(item =>
                  typeof item.workPackageId === 'string' && item.workPackageId ? [item.workPackageId] : [],
                )
              : [],
          );
          if (proposal.mode === 'solo-direct' && packageIds.size > 1)
            writeError(
              'Warning: solo-direct collapses the declared package split into WP-MAIN; use the planned multi-package flow to keep the split.',
            );
        }),
    );

  lead
    .command('preview-how')
    .argument('<id>')
    .requiredOption('--file <json>', 'candidate Solo proposal')
    .requiredOption('--commit <sha>', 'candidate tests commit')
    .description('inspect a Solo HOW and test candidate without activating it')
    .action((id: string, flags: { file: string; commit: string }) =>
      withJournal(journal => {
        const preview = new SoloHowPreview(journal, {
          repoPath: repo(),
          runner: runnerFor(ctx, journal, id, 'how-preview'),
          planProblems: candidate => {
            assertProposalRationale(candidate.proposal!);
            return [
              ...maintenancePlanProblems(candidate),
              ...refactorPlanProblems(ctx, journal, candidate),
              ...planLayerProblems(candidate, pinnedSetupOf(ctx, journal, candidate.setupVersion)),
            ];
          },
          inspector: options.inspector,
          loadSetup: state => {
            const setup = pinnedSetupOf(ctx, journal, state.setupVersion);
            if (!setup) throw new UserError(`${id} has no pinned setup`);
            return setup;
          },
        }).inspect(id, readJsonFile(flags.file), flags.commit);
        write(
          `Solo HOW preview for ${id}: Goal and journal unchanged by this preview; it does not approve or activate the candidate. It runs test commands and may create artifacts and worktrees.`,
        );
        for (const problem of preview.problems) write(`  problem: ${problem}`);
        for (const problem of preview.weakened) write(`  weakening: ${problem}`);
        if (preview.unchecked.length) write(`  entry rules unchecked: ${preview.unchecked.join(', ')}`);
        if (preview.problems.length || preview.weakened.length) process.exitCode = 1;
      }),
    );

  lead
    .command('stage-how')
    .argument('<id>')
    .requiredOption('--file <json>', 'candidate Solo proposal')
    .requiredOption('--commit <sha>', 'candidate tests commit')
    .requiredOption('--reason <text>', 'why the HOW changes')
    .option('--by <name>', 'who stages the candidate', 'lead')
    .description('inspect and stage a Solo HOW candidate without activating it')
    .action((id: string, flags: { file: string; commit: string; reason: string; by: string }) =>
      withJournal(journal => {
        const result = new SoloHowStage(journal, {
          repoPath: repo(),
          runner: runnerFor(ctx, journal, id, 'how-stage'),
          inspector: options.inspector,
          loadSetup: state => {
            const setup = pinnedSetupOf(ctx, journal, state.setupVersion);
            if (!setup) throw new UserError(`${id} has no pinned setup`);
            return setup;
          },
          planProblems: candidate => {
            assertProposalRationale(candidate.proposal!);
            return [
              ...maintenancePlanProblems(candidate),
              ...refactorPlanProblems(ctx, journal, candidate),
              ...planLayerProblems(candidate, pinnedSetupOf(ctx, journal, candidate.setupVersion)),
            ];
          },
        }).stage(id, readJsonFile(flags.file), flags.commit, flags.reason, flags.by);
        if (!result.ok) {
          process.exitCode = 1;
          write(`HOW candidate refused for ${id}: nothing staged`);
          for (const problem of result.problems) write(`  ${problem}`);
          return;
        }
        write(`HOW candidate ${result.candidateId} staged for ${id}; not activated`);
        for (const item of result.weakened ?? []) write(`  weakening: ${item}`);
        for (const part of result.unchecked) write(`  entry rules unchecked: ${part}`);
        write(
          'Use lead activate-how with this candidate after any required weakening approval; test commands ran and may have created artifacts and worktrees.',
        );
      }),
    );
  lead
    .command('show-how')
    .argument('<id>')
    .option('--json', 'emit the staged candidate as JSON')
    .description('show the staged Solo HOW candidate')
    .action((id: string, flags: { json?: boolean }) =>
      withJournal(journal => {
        const state = journal.getGoal(id);
        if (!state) throw new UserError(`Goal not found: ${id}`);
        const candidate = state.soloHowCandidate;
        if (flags.json) {
          write(JSON.stringify(candidate ? { ...candidate, approval: state.soloHowApproval ?? null } : null));
          return;
        }
        if (!candidate) {
          write(`${id}: no staged Solo HOW candidate`);
          return;
        }
        write(`HOW candidate ${candidate.candidateId} for ${id}: not activated`);
        write(`  test commit: ${candidate.commit}; by ${candidate.by}; reason: ${candidate.reason}`);
        write(`  proposal: ${JSON.stringify(candidate.proposal)}`);
        for (const item of candidate.weakened) write(`  weakening: ${item}`);
        if (candidate.unchecked.length) write(`  entry rules unchecked: ${candidate.unchecked.join(', ')}`);
        if (state.soloHowApproval)
          write(`  tests-weakened approved by ${state.soloHowApproval.by}: ${state.soloHowApproval.reason}`);
        write('Staging does not activate the candidate; use lead activate-how to recheck and activate it.');
      }),
    );
  lead
    .command('activate-how')
    .argument('<id>')
    .requiredOption('--candidate <sha256>', 'the exact staged candidate identity')
    .option('--by <name>', 'who activates the HOW', 'lead')
    .description('recheck and atomically activate an executing Solo HOW candidate')
    .action((id: string, flags: { candidate: string; by: string }) =>
      withJournal(journal => {
        new SoloHowActivation(journal, {
          repoPath: repo(),
          runner: runnerFor(ctx, journal, id, 'how-activation'),
          inspector: options.inspector,
          historical: historicalCheck(repo(), journal, options.codec ?? yamlCodec),
          loadSetup: state => {
            const setup = pinnedSetupOf(ctx, journal, state.setupVersion);
            if (!setup) throw new UserError(`${id} has no pinned setup`);
            return setup;
          },
          planProblems: candidate => {
            assertProposalRationale(candidate.proposal!);
            return [
              ...maintenancePlanProblems(candidate),
              ...refactorPlanProblems(ctx, journal, candidate),
              ...planLayerProblems(candidate, pinnedSetupOf(ctx, journal, candidate.setupVersion)),
            ];
          },
        }).activate(id, flags.candidate, flags.by);
        write(
          `HOW candidate ${flags.candidate} activated for ${id}; submit a new package gate. Test commands ran and may have created artifacts and worktrees.`,
        );
      }),
    );
  lead
    .command('discard-how')
    .argument('<id>')
    .requiredOption('--candidate <sha256>', 'the exact candidate identity')
    .option('--by <name>', 'who discards the candidate', 'lead')
    .description('discard a staged Solo HOW candidate')
    .action((id: string, flags: { candidate: string; by: string }) =>
      withJournal(journal => {
        new SoloHowStage(journal, {
          repoPath: repo(),
          runner: runnerFor(ctx, journal, id, 'how-stage'),
          loadSetup: state => {
            const setup = pinnedSetupOf(ctx, journal, state.setupVersion);
            if (!setup) throw new UserError(`${id} has no pinned setup`);
            return setup;
          },
        }).discard(id, flags.candidate, flags.by);
        write(`HOW candidate ${flags.candidate} discarded for ${id}`);
      }),
    );

  // No Human gate on HOW: the Lead commits its plan and APOS machine-checks it.
  // A Multi-WP plan only notifies the Human.
  lead
    .command('commit')
    .argument('<id>')
    .description('Lead commits its plan; APOS machine-checks it. Delivery then goes through `apos package submit`')
    .option('--by <name>', 'who commits, for the log', 'lead')
    .action(async (id: string, flags: { by: string }) =>
      withJournalAsync(async journal => {
        const state = journal.getGoal(id);
        if (!state) throw new Error(`Goal does not exist: ${id}`);
        if (!state.proposal)
          throw new Error(
            `Current proposal required: ${id} has no proposal yet (run apos lead propose --file <execution.json> first)`,
          );
        assertProposalRationale(
          state.proposal,
          `. This saved proposal predates that field: add a "rationale" string to your execution JSON, re-run apos lead propose --file <execution.json>, then apos lead commit ${id}`,
        );
        const problems = testPlanProblems({
          goal: state.spec,
          proposal: state.proposal,
          packages: Object.values(state.packages ?? {}).map(item => item.spec),
          pinned: state.setupVersion !== undefined,
        });
        if (problems.length) throw new UserError(`The plan is not ready:\n- ${problems.join('\n- ')}`);
        const solo = maintenancePlanProblems(state);
        if (solo.length) throw new UserError(`The plan is not ready:\n- ${solo.join('\n- ')}`);
        // A refactor's plan stays on the code the characterize Goals captured, and its base holds their tests.
        const legacy = refactorPlanProblems(ctx, journal, state);
        if (legacy.length) throw new UserError(`The plan is not ready:\n- ${legacy.join('\n- ')}`);
        // A Goal pinned to a setup that says where tests are gets a tester before any code; the decision is recorded here
        // because replaying older logs must not change what they did.
        const setup = pinnedSetupOf(ctx, journal, state.setupVersion);
        // The Lead only adds layers the approved setup has; a layer it invented would run nothing and look green.
        // A Multi-WP risk Goal also passes the integration stage: a high tag without checks there would leave it stuck.
        const stuck =
          state.risk && state.proposal.mode === 'multi-wp' && setup?.schemaVersion === 3
            ? riskStageProblems(state.risk, setup, ['integrate'])
            : [];
        if (stuck.length) throw new UserError(`The plan is not ready:\n- ${stuck.join('\n- ')}`);
        const layerProblems = planLayerProblems(state, setup);
        if (layerProblems.length) throw new UserError(`The plan is not ready:\n- ${layerProblems.join('\n- ')}`);
        const testing = Boolean(setup && setupLocksTests(setup) && goalNeedsTests(state.spec));
        // A risk Goal needing tests is refused without a tester stage; its pinned setup must say where tests live.
        if (state.risk && goalNeedsTests(state.spec) && !testing)
          throw new UserError(
            `${id} is a risk Goal with criteria that need locked tests, but its pinned setup v${state.setupVersion ?? '?'} declares no tests: approve a setup with tests.paths and approve the Goal again`,
          );
        journal.append(
          newEvent(id, 'proposal-approved', { by: flags.by, proposalVersion: state.proposal.version, testing }),
        );
        if (state.proposal.mode === 'multi-wp') {
          const notice = {
            kind: 'multi-wp',
            goalId: id,
            packages: Object.keys(state.packages ?? {}),
            splitRationale: proposalRationale(state.proposal),
            estimatedCost: state.proposal.estimatedCost,
          };
          journal.append(newEvent(id, 'human-notified', notice));
          write(`NOTICE ${id}: Lead chose Multi-WP (${notice.packages.length} packages): ${notice.splitRationale}`);
        }
        write(
          testing
            ? `Accepted ${id}. Next the tester writes the acceptance tests and stubs: \`apos tests submit ${id} --commit <sha>\`. Packages open once they are locked.`
            : `Accepted ${id}. Deliver with \`apos package submit ${id} <package> --commit <sha>\`.`,
        );
      }),
    );
}
