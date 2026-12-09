import { exitFor, jsonResult, verdictOf, type Verdict } from '../json-result.js';
import type { GateReport } from '../../domain/gate.js';
import type { GoalCheck } from '../../domain/contracts.js';
import { newEvent } from '../../app/events.js';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MergeService } from '../../app/merge.js';
import { buildHumanInbox, filterInboxSince, parseDurationMs, readOnlyRepo, watchEvents } from '../../app/wait.js';
import type { GoalRepository } from '../../ports/goal-repository.js';
import type { ReadOnlyJournal } from '../../store/readonly-journal.js';
import { DEFAULT_UI_PORT, startUi } from '../../ui/server.js';
import { VerificationService } from '../../app/verification.js';
import { GateService } from '../../app/gate-service.js';
import { controllerHome } from '../../store/event-log.js';
import { closeProblems } from '../../domain/transitions.js';
import { closeLayerProblems } from '../../domain/close-gate.js';
import { sourceDigest } from '../../domain/gate.js';
import { gateLease } from '../gate-lease.js';
import { assuranceService } from '../test-lock-wiring.js';
import { InvariantError, UserError } from '../../domain/errors.js';
import { ON_BEHALF_FLAGS, ON_BEHALF_HELP } from '../human-confirm.js';
import type { CliContext } from '../context.js';
import type { ProjectJournal } from '../../store/journal.js';
import { historicalCheck, historicalSnapshot } from '../../app/historical-gate.js';
import { yamlCodec } from '../../domain/setup-codec.js';

function closeResult(
  journal: ProjectJournal,
  id: string,
  verdict: Verdict,
  report?: GateReport,
  operationSucceeded = false,
) {
  const current = journal.getGoal(id);
  if (!current) throw new InvariantError(`Goal not found after close: ${id}`);
  return {
    ...jsonResult('outcome close', current, verdict, report),
    operationSucceeded,
    assuranceVerdict: verdict,
    status: current.status,
    merge: current.merge ?? null,
    historicalViolations: report?.historicalViolations ?? [],
  };
}

function writeTimeouts(report: GateReport, checks: GoalCheck[], write: (line: string) => void): void {
  for (const check of report.checks) {
    if (![...check.base, ...check.delivery].some(run => run.timedOut)) continue;
    write(`  ${check.checkId} ${check.status}: ${check.reason}`);
    const spec = checks.find(item => item.id === check.checkId);
    for (const [role, runs] of [
      ['baseline', check.base],
      ['delivery', check.delivery],
    ] as const) {
      runs.forEach((run, index) => {
        if (!run.timedOut) return;
        const timeout = spec?.kind === 'command' ? `: timeoutMs ${spec.timeoutMs}` : '';
        const duration = run.durationMs === undefined ? '' : `, ran ${run.durationMs}ms`;
        write(`  ${check.checkId} ${role} run ${index + 1} timed out${timeout}${duration}`);
      });
    }
  }
}

export function registerOutcome(ctx: CliContext): void {
  const { program, options, write, repo, withJournal, withJournalAsync, assertHuman } = ctx;
  const outcome = program.command('outcome');
  outcome
    .command('reopen')
    .argument('<id>')
    .option(ON_BEHALF_FLAGS, ON_BEHALF_HELP)
    .action((id: string, flags: { onBehalf?: string }) =>
      withJournalAsync(async journal => {
        const expectedGoalEventsDigest = sourceDigest(JSON.stringify(journal.events(id).map(event => event.id)));
        const confirmation = await assertHuman('outcome reopen', id, flags.onBehalf);
        journal.append(newEvent(id, 'solo-execution-reopened', { confirmation, expectedGoalEventsDigest }));
        write(`reopen ${id}`);
      }),
    );
  // Gate D: the Human reads the Verification Report, decides the outcome and, only here, whether to merge.
  for (const decision of ['close', 'revise', 'stop'] as const) {
    const command = outcome.command(decision).argument('<id>');
    if (decision === 'close')
      command
        .option('--json', 'emit JSON')
        .option('--merge-to <branch>', 'authorize and perform one merge of the gated commit')
        .option('--by <name>', 'who decided', 'human');
    command.option(ON_BEHALF_FLAGS, ON_BEHALF_HELP);
    command.action((id: string, flags: { mergeTo?: string; by?: string; onBehalf?: string; json?: boolean }) =>
      withJournalAsync(async journal => {
        const confirmedEvents = decision === 'close' ? journal.events(id).map(event => event.id) : undefined;
        const confirmedState = decision === 'close' ? journal.getGoal(id) : undefined;
        const confirmedHistory = confirmedEvents ? sourceDigest(JSON.stringify(confirmedEvents)) : undefined;
        const confirmation = await assertHuman(`outcome ${decision}`, id, flags.onBehalf);
        const perform = async () => {
          const state = journal.getGoal(id);
          let closeReport: GateReport | undefined;
          let closeGateId: string | undefined;
          let closeHistoricalDigest: string | undefined;
          if (decision === 'close') {
            if (state?.status !== 'verified') throw new Error('Verified Goal required before closing');
            const auth = state.mergeAuthorization;
            let recovery: string | undefined;
            if (state.merge && flags.mergeTo) {
              recovery = `Merge already recorded for ${id}; rerun apos outcome close ${id} without --merge-to`;
            } else if (auth && !state.merge && !flags.mergeTo) {
              recovery = `Merge authorized for ${id} but not recorded; inspect Git and target branch ${auth.targetBranch} before retrying apos outcome close ${id} --merge-to ${auth.targetBranch}`;
            } else if (auth && !state.merge && flags.mergeTo !== auth.targetBranch) {
              recovery = `Merge authorized for ${id} on ${auth.targetBranch}, not ${flags.mergeTo}; inspect Git before retrying apos outcome close ${id} --merge-to ${auth.targetBranch}`;
            }
            if (recovery) {
              if (!flags.json) throw new UserError(recovery);
              process.exitCode = 3;
              write(JSON.stringify({ ...closeResult(journal, id, 'unverifiable'), error: recovery }));
              return;
            }
            // Before any merge: a close that is going to be refused must not have merged anything first.
            const problems = closeProblems(state);
            if (problems.length) throw new UserError(problems.join('; '));
            // The close-stage layers run on the commit the Goal was verified on, before anything is merged or closed.
            {
              const { digest, hasOriginLock } = historicalSnapshot(journal, id);
              closeHistoricalDigest = digest;
              const gate = new GateService(journal, {
                inspector: options.inspector,
                ...options.gate,
                assurance: assuranceService(ctx, journal, id),
                ...(hasOriginLock ? { historical: historicalCheck(repo(), journal, options.codec ?? yamlCodec) } : {}),
              });
              try {
                closeReport = gate.runClose(id, repo(), confirmedHistory);
                closeGateId = closeReport?.gateId;
              } catch (error) {
                if (!flags.json) throw error;
                process.exitCode = 3;
                write(
                  JSON.stringify({
                    ...closeResult(journal, id, 'unverifiable'),
                    error: error instanceof Error ? error.message : String(error),
                  }),
                );
                return;
              }
              if (!flags.json) {
                write(`Close-stage layers ${closeReport?.result ?? 'did not run'} on ${state.verifiedCommit}`);
                if (closeReport) writeTimeouts(closeReport, state.spec.checks, write);
              }
              if (closeReport?.historicalViolations?.length) {
                process.exitCode = 1;
                if (flags.json) write(JSON.stringify(closeResult(journal, id, 'red', closeReport)));
                else
                  for (const check of closeReport.checks.filter(
                    item => item.checkId === 'APOS-HISTORICAL' && item.status === 'fail',
                  ))
                    write(`${check.checkId} ${check.status}: ${check.reason}`);
                return;
              }
              const blocked = closeLayerProblems(journal.getGoal(id)!);
              if (blocked.length && flags.json) {
                const verdict =
                  closeReport && closeReport.result !== 'green' ? verdictOf(closeReport.result) : 'unverifiable';
                process.exitCode = exitFor(verdict);
                write(JSON.stringify({ ...closeResult(journal, id, verdict, closeReport), problems: blocked }));
                return;
              }
              if (blocked.length)
                throw new UserError(
                  `${blocked.join('; ')}. ${state.testLock || state.pendingRevision ? 'Outcome revision is unavailable while tests are locked or a test revision is pending: retain the lock and escalate' : 'A verified Goal whose verified commit cannot pass is revised with `apos outcome revise`'}. An applicable floor exception can be approved with apos exception approve --kind floor-reduced --ref ${id}:close:<layer>`,
                );
            }
            if (flags.mergeTo) {
              const merges = new MergeService(journal);
              if (state.testLock && !closeReport)
                throw new UserError('A close-stage gate is required before merge authorization');
              merges.authorize(id, flags.mergeTo, flags.by ?? 'human', closeReport?.gateId);
              const mergeCommit = merges.merge(id, repo(), state.gate!.deliveryCommit, flags.mergeTo);
              let report: GateReport;
              try {
                report = new GateService(journal, {
                  inspector: options.inspector,
                  ...options.gate,
                  assurance: assuranceService(ctx, journal, id),
                  historical: historicalCheck(repo(), journal, options.codec ?? yamlCodec),
                }).runPostMerge(id, repo());
              } catch (error) {
                if (!flags.json) throw error;
                process.exitCode = 3;
                write(
                  JSON.stringify({
                    ...closeResult(journal, id, 'unverifiable'),
                    error: error instanceof Error ? error.message : String(error),
                  }),
                );
                return;
              }
              closeReport = report;
              if (!flags.json) {
                write(`Merged ${id}: ${mergeCommit}; post-merge gate ${report.result}`);
                writeTimeouts(report, state.spec.checks, write);
              }
              if (report.result !== 'green' && flags.json) {
                const verdict = verdictOf(report.result);
                process.exitCode = exitFor(verdict);
                write(JSON.stringify(closeResult(journal, id, verdict, report)));
                return;
              }
              if (report.result !== 'green')
                throw new Error(`Post-merge gate is ${report.result}; Goal stays verified, not closed`);
            }
            // Merged but not yet closed (the post-merge gate was pending or red): rerun it so a confirmation on the merge commit can count.
            if (!flags.mergeTo && state.merge) {
              let report: GateReport;
              try {
                report = new GateService(journal, {
                  inspector: options.inspector,
                  ...options.gate,
                  assurance: assuranceService(ctx, journal, id),
                  historical: historicalCheck(repo(), journal, options.codec ?? yamlCodec),
                }).runPostMerge(id, repo());
              } catch (error) {
                if (!flags.json) throw error;
                process.exitCode = 3;
                write(
                  JSON.stringify({
                    ...closeResult(journal, id, 'unverifiable'),
                    error: error instanceof Error ? error.message : String(error),
                  }),
                );
                return;
              }
              closeReport = report;
              if (!flags.json) {
                write(`Post-merge gate ${report.result} on ${state.merge.mergeCommit}`);
                writeTimeouts(report, state.spec.checks, write);
              }
              if (report.result !== 'green' && flags.json) {
                const verdict = verdictOf(report.result);
                process.exitCode = exitFor(verdict);
                write(JSON.stringify(closeResult(journal, id, verdict, report)));
                return;
              }
              if (report.result !== 'green')
                throw new UserError(`Post-merge gate is ${report.result}; Goal stays verified, not closed`);
            }
          }
          try {
            const closeBinding =
              decision === 'close' && state
                ? {
                    confirmedEvents,
                    expectedGoalEventsDigest: sourceDigest(JSON.stringify(journal.events(id).map(event => event.id))),
                    deliveryGateId: confirmedState?.gate?.gateId,
                    verifiedCommit: confirmedState?.verifiedCommit,
                    closeGateId,
                    postMergeGateId: state.merge || flags.mergeTo ? closeReport?.gateId : undefined,
                    expectedHistoricalDigest: closeReport?.historicalDigest ?? closeHistoricalDigest,
                    expectedHistoricalGit: closeReport?.historicalGit,
                  }
                : undefined;
            new VerificationService(journal).recordOutcome(id, decision, confirmation, closeBinding);
          } catch (error) {
            // A close refused when it is recorded (e.g. the close-stage gate turned red meanwhile) keeps the JSON contract.
            if (decision !== 'close' || !flags.json || !(error instanceof UserError)) throw error;
            process.exitCode = 3;
            write(JSON.stringify({ ...closeResult(journal, id, 'unverifiable'), error: error.message }));
            return;
          }
          if (decision === 'close' && flags.json) {
            const verdict = closeReport ? verdictOf(closeReport.result) : 'unverifiable';
            process.exitCode = 0;
            write(JSON.stringify(closeResult(journal, id, verdict, closeReport, true)));
          } else write(`${decision} ${id}`);
        };
        if (decision !== 'close') return perform();
        const held = await gateLease(ctx, perform);
        if (!held.ran) {
          const error = `Another gate is running for this project (pid ${held.holder}): wait for it, then close again`;
          if (!flags.json) throw new UserError(error);
          process.exitCode = 3;
          write(JSON.stringify({ ...closeResult(journal, id, 'unverifiable'), error }));
        }
      }),
    );
  }
  program
    .command('inbox')
    .description('what needs the Human: notices, blocked Goals, verified Goals awaiting outcome')
    .option('--wait', 'block until an item needs the Human')
    .option('--timeout <dur>', 'max time to wait (e.g. 30s, 5m)', '5m')
    .option('--since <cursor>', 'report only items newer than this cursor')
    .option('--json', 'emit machine-readable JSON')
    .action(async (flags: { wait?: boolean; timeout?: string; since?: string; json?: boolean }) => {
      if (!flags.wait && !flags.since && !flags.json) {
        withJournal(journal => {
          // Same item set as --since, --wait and --json: gates A and B included, as in the UI's "Needs you" (#28).
          // Goals this build cannot read are named, not silently dropped: the list below leaves them out.
          const { goals, unreadable } = journal.readableGoals();
          for (const item of unreadable) write(`warning: Goal ${item.goalId} is not shown: ${item.reason}`);
          if (unreadable.length)
            write('warning: items derived from several Goals (hotfix warnings, orphan requirements) are left out');
          const view: GoalRepository = {
            append: event => journal.append(event),
            getGoal: id => journal.getGoal(id),
            listGoals: () => goals,
            events: id => journal.events(id),
          };
          const items = buildHumanInbox(view, ctx.now(), { acrossGoals: !unreadable.length });
          if (!items.length && !unreadable.length) write('Inbox is clean: nothing waits for the Human.');
          for (const item of items) write(`${item.goalId}\t${item.kind}\t${item.detail}`);
        });
        return;
      }
      if (!existsSync(join(repo(), '.apos', 'project.yaml'))) throw new Error('Run apos init first');
      const homeDir = options.home ?? controllerHome(repo());
      const timeoutMs = parseDurationMs(flags.timeout);
      // A Goal the read-only view could not load is not silently dropped: it ends a wait and is named in the result.
      const unreadableNotes = (snapshot: ReadOnlyJournal) =>
        snapshot.failures.size || snapshot.conflict
          ? [
              ...(snapshot.conflict ? [snapshot.conflict] : []),
              ...[...snapshot.failures].map(([id, reason]) => `Goal ${id} is not shown: ${reason}`),
              'Items derived from several Goals (hotfix warnings, orphan requirements) are left out while a Goal is not shown.',
            ]
          : [];
      const humanInbox = (snapshot: ReadOnlyJournal) =>
        buildHumanInbox(snapshot, ctx.now(), { acrossGoals: !snapshot.failures.size && !snapshot.conflict });
      const check = () => {
        const snapshot = readOnlyRepo(homeDir, repo());
        const current = filterInboxSince(humanInbox(snapshot), flags.since);
        const notes = unreadableNotes(snapshot);
        return current.fresh.length || notes.length ? { ...current, notes } : undefined;
      };
      let hit = check();
      if (!hit && flags.wait) {
        hit = await watchEvents(homeDir, timeoutMs, check);
      }
      if (!hit && flags.wait) {
        const snapshot = readOnlyRepo(homeDir, repo());
        const goals = snapshot.listGoals();
        const cursor = filterInboxSince(buildHumanInbox(snapshot, ctx.now()), flags.since).cursor;
        const summary = goals.length ? goals.map(g => `${g.spec.id}:${g.status}`).join(', ') : 'no Goals';
        if (flags.json)
          write(
            JSON.stringify({
              ...jsonResult('inbox', undefined, 'unverifiable'),
              timeout: true,
              cursor,
              items: [],
              goals: goals.map(g => ({ id: g.spec.id, status: g.status })),
            }),
          );
        else write(`timeout after ${flags.timeout ?? '5m'}: ${summary} (cursor: ${cursor})`);
        process.exitCode = 2;
        return;
      }
      const last = readOnlyRepo(homeDir, repo());
      const result = hit ?? { ...filterInboxSince(humanInbox(last), flags.since), notes: unreadableNotes(last) };
      process.exitCode = flags.json ? 3 : 0;
      if (flags.json) {
        const base = jsonResult('inbox', undefined, 'unverifiable');
        write(
          JSON.stringify({
            ...base,
            assuranceLimitations: [...base.assuranceLimitations, ...result.notes],
            cursor: result.cursor,
            items: result.fresh,
          }),
        );
        return;
      }
      for (const note of result.notes) write(`warning: ${note}`);
      if (!result.fresh.length && !result.notes.length) {
        write('Inbox is clean: nothing waits for the Human.');
        write(`cursor: ${result.cursor}`);
        return;
      }
      for (const item of result.fresh) write(`${item.goalId}\t${item.kind}\t${item.detail}`);
      write(`cursor: ${result.cursor}`);
    });
  program
    .command('ui')
    .description('read-only web view of this project on 127.0.0.1; it never writes controller state')
    .option('--port <n>', 'port to listen on', String(DEFAULT_UI_PORT))
    .action(async ({ port }: { port: string }) => {
      if (!existsSync(join(repo(), '.apos', 'project.yaml'))) throw new Error('Run apos init first');
      const number = Number(port);
      if (!Number.isInteger(number) || number < 0 || number > 65535)
        throw new Error('--port must be an integer from 0 to 65535');
      const server = await startUi(options.home ?? controllerHome(repo()), number, repo());
      write(`APOS UI: http://127.0.0.1:${(server.address() as { port: number }).port}  (read-only; Ctrl+C to stop)`);
    });
  const finding = program.command('finding');
  finding
    .command('record')
    .argument('<id>')
    .requiredOption('--kind <intent_gap|bad_plan|patch|defer>')
    .requiredOption('--note <text>')
    .option('--by <name>', 'who found it', 'lead')
    .action((id: string, flags: { kind: string; note: string; by: string }) =>
      withJournal(journal => {
        journal.append(newEvent(id, 'finding-recorded', { kind: flags.kind, note: flags.note, by: flags.by }));
        write(`Recorded ${flags.kind} for ${id}`);
      }),
    );
}
