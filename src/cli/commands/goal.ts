import { applyEvent, type GoalState } from '../../domain/transitions.js';
import { buildWaitReport } from '../../domain/wait-report.js';
import { registerWait } from './wait.js';
import { exitFor, jsonResult, verdictOf } from '../json-result.js';
import { Option, type Command } from 'commander';
import { someGoalsUnreadable } from '../../domain/unknown-events.js';
import { UserError } from '../../domain/errors.js';
import { readFileSync } from 'node:fs';
import { newEvent } from '../../app/events.js';
import { goalApprovalBlockers, parseAppetite } from '../../domain/contracts.js';
import { qaJson } from '../../domain/qa-report.js';
import { qaAdvisory, qaLookup, qaTextLines } from '../goal-qa.js';
import { sourceDigest } from '../../domain/gate.js';
import { buildPlan } from '../../domain/plan.js';
import { GoalRegistryService } from '../../app/registry.js';
import { ON_BEHALF_FLAGS, ON_BEHALF_HELP } from '../human-confirm.js';
import { lockSummary } from '../lock-summary.js';
import { buildAssuranceReport, renderAssuranceText } from '../../domain/assurance-report.js';
import { hotfixRows, unprovenCount, unprovenLine } from '../../domain/hotfix.js';
import { pinnedSetupOf } from '../test-lock-wiring.js';
import {
  approvalRisk,
  approvalSetupVersion,
  baselineMissingOf,
  noSetupOptions,
  noSetupReasonOf,
  noSetupWarning,
  type SetupOptOut,
} from '../goal-approval.js';
import { maintenanceApprovalProblems } from '../../domain/maintenance.js';
import { refactorApprovalProblems } from '../legacy-plan.js';
import { removalApproval } from '../removal-approval.js';
import type { CliContext } from '../context.js';
import { historicalAuthorizations } from '../../domain/historical-authorization.js';

const collect = (value: string, previous: string[]): string[] => [...previous, value];

export function registerGoal(ctx: CliContext): void {
  registerWait(ctx);
  const { program, write, writeError, withJournal, withJournalAsync, assertHuman, goalWithSource } = ctx;
  const goal = program.command('goal');
  goal
    .command('create')
    .requiredOption('--file <json>')
    .requiredOption('--source <path>', 'verbatim source the Goal was shaped from')
    .option('--origin <text>', 'who or what produced the source', 'human')
    .option(
      '--kind <kind>',
      'feature (default), bugfix, characterize or refactor; the flag wins over "kind" in the file',
    )
    .option(
      '--covers <glob>',
      'characterize: code whose current behaviour this Goal captures (repeatable); the Human approves it with the Goal',
      collect,
      [],
    )
    .option(
      '--paths <glob>',
      'refactor: code to restructure (repeatable); each file must be covered by a closed characterize Goal',
      collect,
      [],
    )
    .action(
      ({
        file,
        source,
        origin,
        ...flags
      }: {
        file: string;
        source: string;
        origin: string;
        kind?: string;
        covers: string[];
        paths: string[];
      }) =>
        withJournal(journal => {
          const { spec, text } = goalWithSource(file, source, origin, flags);
          journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), text);
          write(`Drafted ${spec.id}${spec.kind && spec.kind !== 'feature' ? ` (${spec.kind})` : ''}`);
        }),
    );
  goal
    .command('list')
    .option('--json', 'emit machine-readable JSON')
    .action((flags: { json?: boolean }) =>
      withJournal(journal => {
        // A Goal a newer APOS changed is shown as unreadable in text; JSON refuses rather than return a partial list.
        const { goals, unreadable } = journal.readableGoals();
        if (flags.json && unreadable.length)
          throw new UserError(someGoalsUnreadable(unreadable.map(item => item.goalId)));
        if (flags.json) {
          write(
            JSON.stringify(
              goals.map(state => ({
                id: state.spec.id,
                status: state.status,
                outcome: state.spec.outcome,
                setupVersion: state.setupVersion ?? null,
                appetite: state.appetite ?? null,
              })),
            ),
          );
          return;
        }
        const rows = [
          ...goals.map(state => ({
            id: state.spec.id,
            text: `${state.spec.id}\t${state.status}\t${state.spec.outcome}\t${state.setupVersion === undefined ? 'không có setup' : `setup v${state.setupVersion}`}`,
          })),
          ...unreadable.map(item => ({ id: item.goalId, text: `${item.goalId}\tunreadable\t${item.reason}` })),
        ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        if (!rows.length) write('No Goals yet. Draft one with `apos goal create --file goal.json --source brief.md`.');
        for (const row of rows) write(row.text);
      }),
    );
  goal
    .command('show')
    .argument('<id>')
    .description('status, pinned setup, locked tests and the assurance table of one Goal')
    .option('--json', 'emit JSON')
    .action((id: string, flags: { json?: boolean }) =>
      withJournal(journal => {
        const state = journal.getGoal(id);
        if (!state) throw new UserError(`Goal not found: ${id}`);
        if (flags.json) {
          let setup;
          try {
            setup = pinnedSetupOf(ctx, journal, state.setupVersion);
          } catch {
            setup = undefined;
          }
          const verdict = state.gate ? verdictOf(state.gate.result) : 'unverifiable';
          process.exitCode = exitFor(verdict);
          write(
            JSON.stringify({
              ...jsonResult('goal show', state, verdict, state.gate),
              status: state.status,
              outcome: state.spec.outcome,
              appetite: state.appetite ?? null,
              lockSummary: lockSummary(state),
              assurance: buildAssuranceReport(state, setup, ctx.now()),
              historicalAuthorizations: historicalAuthorizations(journal.events(id)).map(item => ({
                originGoal: item.originGoal,
                lockCommit: item.lockCommit,
                path: item.path,
                old: item.old,
                new: item.new,
                commit: item.commit,
                goalVersion: item.goalVersion,
                reason: item.reason,
                by: item.by,
                ...(item.onBehalf ? { onBehalf: item.onBehalf } : {}),
                used: item.used,
              })),
              qa: qaJson(qaLookup(ctx.repo(), state.spec)),
            }),
          );
          return;
        }
        const readable = journal.readableGoals();
        const unproven = unprovenCount(hotfixRows(readable.goals, ctx.now()));
        if (unproven) write(unprovenLine(unproven));
        if (readable.unreadable.length)
          write(`warning: ${someGoalsUnreadable(readable.unreadable.map(item => item.goalId))}`);
        write(`${id}\t${state.status}\t${state.spec.outcome}`);
        write(state.setupVersion === undefined ? 'không có setup' : `setup v${state.setupVersion}`);
        for (const line of lockSummary(state)) write(line);
        const history = journal.events(id);
        const snapshot = history.reduce<GoalState | undefined>(
          (current, event) => applyEvent(current, event),
          undefined,
        );
        const report = buildWaitReport(id, snapshot ?? state, history, ctx.now());
        if (snapshot?.selectedAt) {
          const running = ['selected', 'planned', 'testing', 'executing', 'blocked'].includes(snapshot.status);
          const end = running ? report.asOf : history.at(-1)?.at;
          if (end)
            write(
              `Wall time: ${Math.max(0, Math.round((Date.parse(end) - Date.parse(snapshot.selectedAt)) / 60_000))} min`,
            );
        }
        write(
          report.goal.recordedMinutes === null
            ? 'Chờ Goal: không xác định'
            : `Chờ Goal đã ghi: ${report.goal.recordedMinutes} phút`,
        );
        write(`Kỳ: ${report.selectionEventId ?? 'không xác định'}; tính đến ${report.asOf}`);
        for (const interval of report.goal.intervals) write(`Goal ${interval.waitId}: ${interval.status}`);
        for (const item of report.packages) {
          const minutes = item.recordedMinutes === null ? 'không xác định' : `${item.recordedMinutes} phút`;
          write(
            `${item.packageId} (${item.occurrenceId}): ${minutes}; ${item.intervals.map(interval => interval.status).join(', ')}`,
          );
        }
        write('Chỉ phản ánh khoảng chờ được ghi; thời gian chờ khác không xác định; không đo thời gian làm việc.');
        // The pinned setup adds the stacks and the layers the close stage will run; the table reads without it when it cannot be loaded.
        let setup;
        try {
          setup = pinnedSetupOf(ctx, journal, state.setupVersion);
        } catch {
          setup = undefined;
        }
        write('');
        for (const line of renderAssuranceText(buildAssuranceReport(state, setup, ctx.now())).split('\n')) write(line);
        write('');
        for (const line of qaTextLines(qaLookup(ctx.repo(), state.spec))) write(line);
      }),
    );
  // Gate A: the Human approves WHAT, together with the appetite only the controller will see.
  const appetiteOptions = <T extends Command>(command: T): T =>
    command
      .requiredOption('--size <S|M|L>')
      .requiredOption('--max-minutes <n>')
      .requiredOption('--max-attempts <n>')
      .option('--overrun <stop|ask>', 'what to do when a limit is hit', 'ask')
      .option(ON_BEHALF_FLAGS, ON_BEHALF_HELP)
      .addOption(new Option('--max-spend <usd>').hideHelp()) as T;
  type AppetiteFlags = {
    size: string;
    maxSpend?: string;
    maxMinutes: string;
    maxAttempts: string;
    overrun: string;
    onBehalf?: string;
  };
  const appetiteOf = (flags: AppetiteFlags) => {
    if (flags.maxSpend !== undefined)
      throw new UserError(
        '--max-spend no longer exists: APOS does not run agents, so it cannot measure spend. Bound the work with --max-minutes and --max-attempts',
      );
    return {
      size: flags.size,
      maxWallMinutes: Number(flags.maxMinutes),
      maxAttempts: Number(flags.maxAttempts),
      overrun: flags.overrun,
    };
  };
  noSetupOptions(appetiteOptions(goal.command('approve').argument('<id>')))
    .option('--setup-version <n|latest>', 'approved setup version to pin the Goal to', 'latest')
    .option('--flag <name>', 'switch a setup tool on for this Goal (mutation, perf); repeatable', collect, [])
    .action((id: string, flags: AppetiteFlags & SetupOptOut & { setupVersion: string; flag: string[] }) =>
      withJournalAsync(async journal => {
        const appetite = parseAppetite(appetiteOf(flags));
        const noSetupReason = noSetupReasonOf(flags, flags.setupVersion);
        const setupVersion = approvalSetupVersion(ctx, journal, id, flags.setupVersion, flags.flag, noSetupReason);
        // A refactor is approved only on code a closed characterize Goal covers; looked at before anything is written.
        const state = journal.getGoal(id);
        const uncovered = state ? refactorApprovalProblems(ctx, journal, state) : [];
        if (uncovered.length) throw new UserError(`${id} cannot be approved:\n- ${uncovered.join('\n- ')}`);
        // Only a maintenance Goal reads the setup here: the others are approved as they always were.
        const unscanned =
          state?.spec.kind === 'maintenance'
            ? maintenanceApprovalProblems(state.spec, pinnedSetupOf(ctx, journal, setupVersion))
            : [];
        if (unscanned.length) throw new UserError(`${id} cannot be approved:\n- ${unscanned.join('\n- ')}`);
        // A Goal that removes tests shows which ones, found on the repo as it is now, before the Human confirms.
        const removal = state ? removalApproval(ctx, journal, state, setupVersion) : { problems: [], lines: [] };
        if (removal.problems.length)
          throw new UserError(`${id} cannot be approved:\n- ${removal.problems.join('\n- ')}`);
        if (removal.lines.length) {
          write(`${id} will remove these tests, and only these (the rest must stay):`);
          for (const line of removal.lines) write(line);
        }
        const risk = approvalRisk(ctx, journal, id, setupVersion);
        if (risk)
          write(
            `Risk ${risk.level}: ${risk.reason}${risk.tags?.length ? ` (tags: ${risk.tags.join(', ')})` : ''}; policy setup v${setupVersion}`,
          );
        // Advice on the pre-approval QA report, only for a Goal the checks above and the registry would let through.
        if (state && !goalApprovalBlockers(state.spec).length) writeError(qaAdvisory(qaLookup(ctx.repo(), state.spec)));
        const confirmation = await assertHuman('goal approve', id, flags.onBehalf);
        new GoalRegistryService(journal).approve(
          id,
          appetite,
          undefined,
          confirmation,
          setupVersion,
          flags.flag,
          undefined,
          baselineMissingOf(journal, setupVersion),
          risk,
          noSetupReason,
        );
        write(
          `Approved ${id}${setupVersion === undefined ? '' : ` on setup v${setupVersion}`}${flags.flag.length ? ` with flag ${flags.flag.join(', ')}` : ''}`,
        );
        if (setupVersion === undefined) writeError(noSetupWarning(id));
      }),
    );
  appetiteOptions(goal.command('appetite').argument('<id>'))
    .requiredOption('--reason <text>')
    .action((id: string, flags: AppetiteFlags & { reason: string }) =>
      withJournalAsync(async journal => {
        const appetite = parseAppetite(appetiteOf(flags));
        const confirmation = await assertHuman('goal appetite', id, flags.onBehalf);
        journal.append(
          newEvent(id, 'appetite-set', {
            appetite,
            reason: flags.reason,
            confirmation,
          }),
        );
        write(`Appetite for ${id} updated`);
      }),
    );
  // Gate B: the Human picks which approved Goal is worked next. Nothing is started; the Lead plans on its own.
  goal
    .command('select')
    .argument('<id>')
    .option(ON_BEHALF_FLAGS, ON_BEHALF_HELP)
    .action((id: string, flags: { onBehalf?: string }) =>
      withJournalAsync(async journal => {
        const confirmation = await assertHuman('goal select', id, flags.onBehalf);
        new GoalRegistryService(journal).select(id, confirmation);
        write(`Selected ${id}`);
      }),
    );
  goal
    .command('revise')
    .requiredOption('--file <json>')
    .requiredOption('--source <path>')
    .option('--origin <text>', 'who or what produced the source', 'human')
    .action(({ file, source, origin }: { file: string; source: string; origin: string }) =>
      withJournalAsync(async journal => {
        const { spec: revised, text } = goalWithSource(file, source, origin);
        const current = journal.getGoal(revised.id);
        if (!current || revised.version <= current.spec.version)
          throw new Error('Goal revision must advance the current version');
        journal.appendWithSource(newEvent(revised.id, 'goal-revised', revised), text);
        write(`Revised ${revised.id} v${revised.version}; Human approval required`);
      }),
    );
  program
    .command('plan')
    .description('show Goal plan and requirement coverage across the brief')
    .option('--source <path>', 'filter by source brief file')
    .option('--json', 'emit machine-readable JSON')
    .action((flags: { source?: string; json?: boolean }) =>
      withJournal(journal => {
        const sha = flags.source ? sourceDigest(readFileSync(flags.source, 'utf8')) : undefined;
        const plan = buildPlan(journal.listGoals(), sha);
        if (flags.json) {
          write(JSON.stringify(plan));
          return;
        }
        if (!plan.goals.length && !plan.requirements.length) {
          write('No Goals planned yet.');
          return;
        }
        for (const item of plan.goals)
          write(`goal\t${item.id}\t${item.status}${item.sketch ? ' (sketch)' : ''}\t${item.outcome}`);
        for (const req of plan.requirements) write(`req\t${req.id}\t${req.status}\t${req.goalId ?? '-'}\t${req.text}`);
      }),
    );
}
