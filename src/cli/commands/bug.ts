import { newEvent } from '../../app/events.js';
import { BUG_APPETITE, BUG_APPROVE_VIA, bugGoalSpec, bugSourceText, nextBugId } from '../../domain/bugfix.js';
import { ON_BEHALF_FLAGS, ON_BEHALF_HELP } from '../human-confirm.js';
import { approveInOneGo } from '../combined-approval.js';
import { bugCheckOf } from '../bug-check.js';
import type { CliContext } from '../context.js';

const collect = (value: string, previous: string[]): string[] => [...previous, value];

/** apos bug open | approve: fixing a bug as one small Goal. The gates are the ordinary ones; only creating and approving are shorter. */
export function registerBug(ctx: CliContext): void {
  const { program, write, writeError, withJournal, withJournalAsync } = ctx;
  const bug = program.command('bug').description('fix a bug with one small Goal: open it, the Human approves it');

  bug
    .command('open')
    .argument('<description>', 'what is wrong, in a sentence')
    .requiredOption('--given <text>', 'the situation the bug shows in')
    .requiredOption('--when <text>', 'what is done')
    .requiredOption('--then <text>', 'what should happen')
    .option('--repro-hint <path>', 'where the bug shows (a path); a hint for the Tester and the plan, no gate reads it')
    .option('--part <part>', 'the part of the setup the bug lives in (needed when the setup has several)')
    .option('--check <command>', 'the test command, only for a project with no approved setup')
    .description('draft a Solo bugfix Goal: one criterion, a red-green test; then `apos bug approve <id>`')
    .action(
      (
        description: string,
        flags: { given: string; when: string; then: string; reproHint?: string; part?: string; check?: string },
      ) =>
        withJournal(journal => {
          const { part, check } = bugCheckOf(ctx, journal, flags);
          const report = {
            description,
            given: flags.given,
            when: flags.when,
            then: flags.then,
            ...(flags.reproHint ? { reproHint: flags.reproHint } : {}),
            ...(part ? { part } : {}),
          };
          const id = nextBugId(journal.listGoals().map(item => item.spec.id));
          const spec = bugGoalSpec({ id, report, check, now: new Date().toISOString() });
          journal.appendWithSource(newEvent(id, 'goal-drafted', spec), bugSourceText(report));
          write(`Drafted ${id} (bugfix)`);
          write(`Next: the Human runs \`apos bug approve ${id}\``);
        }),
    );

  bug
    .command('approve')
    .argument('<id>')
    .option('--appetite <S|M|L>', 'size of the work', BUG_APPETITE.size)
    .option('--minutes <n>', 'wall minutes from select to verified', String(BUG_APPETITE.maxWallMinutes))
    .option('--attempts <n>', 'red gates one package may have', String(BUG_APPETITE.maxAttempts))
    .option('--setup-version <n|latest>', 'approved setup version', 'latest')
    .option('--flag <name>', 'switch a setup tool on for this Goal (mutation, perf); repeatable', collect, [])
    .option(ON_BEHALF_FLAGS, ON_BEHALF_HELP)
    .description('Human: gate A, the appetite and gate B in one go (small, 60 minutes, 3 attempts unless said)')
    .action(
      (
        id: string,
        flags: {
          appetite: string;
          minutes: string;
          attempts: string;
          flag: string[];
          onBehalf?: string;
          setupVersion: string;
        },
      ) =>
        withJournalAsync(async journal => {
          const { setupVersion, message } = await approveInOneGo(ctx, journal, {
            id,
            kind: 'bugfix',
            command: BUG_APPROVE_VIA,
            appetite: {
              size: flags.appetite,
              maxWallMinutes: Number(flags.minutes),
              maxAttempts: Number(flags.attempts),
              overrun: BUG_APPETITE.overrun,
            },
            flags: flags.flag,
            setupVersion: flags.setupVersion,
            onBehalf: flags.onBehalf,
          });
          write(message);
          write(`Next: the Lead plans it with \`apos lead propose --bugfix --goal ${id}\``);
          if (setupVersion === undefined) writeError('Goal không có setup: bảo đảm theo setup tắt');
        }),
    );
}
