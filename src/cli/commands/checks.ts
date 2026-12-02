import { newEvent } from '../../app/events.js';
import type { Evidence } from '../../domain/contracts.js';
import { MetricsService } from '../../app/metrics.js';
import { VerificationService } from '../../app/verification.js';
import { GateService } from '../../app/gate-service.js';
import { ON_BEHALF_FLAGS, ON_BEHALF_HELP } from '../human-confirm.js';
import type { CliContext } from '../context.js';
import { ReadOnlyJournal, type GateLogResult } from '../../store/readonly-journal.js';
import { UserError } from '../../domain/errors.js';

function gateLogProblem(goalId: string, digest: string, log: Exclude<GateLogResult, { state: 'ok' }>): string {
  switch (log.state) {
    case 'unknown':
      return `No gate of ${goalId} recorded a log with digest ${digest}`;
    case 'conflict':
    case 'unreadable':
      return log.reason;
    case 'outside':
      return `The gate log ${log.path} is outside this project's artifact folder: not served`;
    case 'missing':
      return `The gate log ${log.path} is gone: this evidence is unavailable (restore it from a backup)`;
    case 'mismatch':
      return `The gate log ${log.path} no longer matches its recorded digest: it is not evidence`;
  }
}

export function registerChecks(ctx: CliContext): void {
  const { program, options, write, repo, withJournal, withJournalAsync, assertHuman, readJsonFile } = ctx;
  const gate = program
    .command('gate')
    .description('controller-run checks on exact commits; owner claims are not evidence');
  gate
    .command('log')
    .argument('<goalId>')
    .argument('<logSha256>', 'the digest the gate recorded for the log (logSha256 in the event stream)')
    .option('--path', 'print where the verified log is now instead of its content')
    .description('print a gate log found by its recorded digest, verified; works after `apos home migrate`')
    .action((goalId: string, logSha256: string, flags: { path?: boolean }) => {
      if (!/^[0-9a-f]{64}$/.test(logSha256)) throw new UserError('Give the 64-character logSha256 the gate recorded');
      const log = new ReadOnlyJournal(ctx.home()).gateLog(goalId, logSha256);
      if (log.state !== 'ok') throw new UserError(gateLogProblem(goalId, logSha256, log));
      write(flags.path ? log.path : log.bytes.toString('utf8'));
    });
  gate
    .command('run')
    .argument('<goalId>')
    .requiredOption('--commit <sha>', 'delivery or integration commit')
    .option('--base <sha>', 'override the proposal base commit')
    .option(ON_BEHALF_FLAGS, `only with --base: ${ON_BEHALF_HELP}`)
    .action((goalId: string, { commit, base, onBehalf }: { commit: string; base?: string; onBehalf?: string }) =>
      withJournalAsync(async journal => {
        if (base !== undefined) await assertHuman('gate run --base', goalId, onBehalf);
        const report = new GateService(journal, { inspector: options.inspector, ...options.gate }).run(goalId, repo(), {
          deliveryCommit: commit,
          baseCommit: base,
        });
        write(
          JSON.stringify({
            gateId: report.gateId,
            result: report.result,
            deliveryCommit: report.deliveryCommit,
            checks: report.checks.map(item => ({
              checkId: item.checkId,
              status: item.status,
              reason: item.reason,
              newFailures: item.newFailures,
            })),
          }),
        );
      }),
    );
  gate
    .command('confirm')
    .argument('<goalId>')
    .argument('<checkId>')
    .requiredOption('--commit <sha>')
    .requiredOption('--by <name>')
    .requiredOption('--note <text>')
    .option(ON_BEHALF_FLAGS, ON_BEHALF_HELP)
    .action(
      (
        goalId: string,
        checkId: string,
        { commit, by, note, onBehalf }: { commit: string; by: string; note: string; onBehalf?: string },
      ) =>
        withJournalAsync(async journal => {
          const confirmation = await assertHuman('gate confirm', goalId, onBehalf);
          new GateService(journal, { inspector: options.inspector, ...options.gate }).confirmManual(goalId, {
            checkId,
            deliveryCommit: commit,
            by,
            note,
            confirmation,
          });
          write(`Confirmed ${checkId} on ${commit}`);
        }),
    );
  const metrics = program.command('metrics');
  metrics
    .command('show')
    .argument('<goalId>')
    .action((goalId: string) =>
      withJournal(journal => write(JSON.stringify(new MetricsService(journal).show(goalId)))),
    );

  const evidence = program.command('evidence');
  evidence
    .command('add')
    .argument('<id>')
    .requiredOption('--file <json>')
    .action((id: string, { file }: { file: string }) =>
      withJournal(journal => {
        new VerificationService(journal).submitEvidence(id, readJsonFile(file) as Evidence);
        write(`Recorded evidence for ${id}`);
      }),
    );
  evidence
    .command('show')
    .argument('<id>')
    .action((id: string) => withJournal(journal => write(JSON.stringify(journal.getGoal(id)?.evidence ?? []))));
  const decision = program.command('decision');
  decision
    .command('record')
    .argument('<id>')
    .requiredOption('--note <text>')
    .action((id: string, { note }: { note: string }) =>
      withJournal(journal => {
        if (!note.trim()) throw new Error('Decision note required');
        journal.append(newEvent(id, 'decision-logged', { note }));
        write(`Recorded decision for ${id}`);
      }),
    );
  const blocker = program.command('blocker');
  blocker
    .command('report')
    .argument('<id>')
    .requiredOption('--kind <kind>')
    .requiredOption('--note <text>')
    .action((id: string, { kind, note }: { kind: string; note: string }) =>
      withJournal(journal => {
        if (!['technical', 'product', 'external'].includes(kind) || !note.trim())
          throw new Error('Valid blocker kind and note required');
        journal.append(newEvent(id, 'blocked', { kind, note }));
        write(`Blocked ${id}`);
      }),
    );
  blocker
    .command('resolve')
    .argument('<id>')
    .requiredOption('--note <text>')
    .option(ON_BEHALF_FLAGS, ON_BEHALF_HELP)
    .action((id: string, { note, onBehalf }: { note: string; onBehalf?: string }) =>
      withJournalAsync(async journal => {
        if (!note.trim()) throw new Error('Resolution note required');
        await assertHuman('blocker resolve', id, onBehalf);
        journal.append(newEvent(id, 'decision-logged', { note }));
        journal.append(newEvent(id, 'unblocked'));
        write(`Unblocked ${id}`);
      }),
    );
}
