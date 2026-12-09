import type { Command } from 'commander';
import type { CliContext } from '../context.js';
import { historicalAuthorizationSchema, historicalAuthorizations } from '../../domain/historical-authorization.js';
import { parseTestLock } from '../../domain/test-lock.js';
import { sourceDigest } from '../../domain/gate.js';
import { UserError } from '../../domain/errors.js';
import { readHistoricalGit } from '../../store/historical-git.js';
import { newEvent } from '../../app/events.js';
import { auditHistorical } from '../../app/historical-audit.js';
import { yamlCodec } from '../../domain/setup-codec.js';

type Flags = {
  originGoal: string;
  lock: string;
  path: string;
  old: string;
  new: string;
  commit: string;
  reason: string;
  goalVersion?: string;
  onBehalf?: string;
  json?: boolean;
};

export function registerHistoricalAuthorization(tests: Command, ctx: CliContext): void {
  tests
    .command('authorize-history')
    .argument('<goalId>')
    .requiredOption('--origin-goal <id>')
    .requiredOption('--lock <sha>')
    .requiredOption('--path <path>')
    .requiredOption('--old <sha256>')
    .requiredOption('--new <sha256|none>')
    .requiredOption('--commit <sha>')
    .requiredOption('--reason <text>')
    .option('--goal-version <n>')
    .option('--on-behalf <text>')
    .option('--json')
    .description('Human: authorize one exact historical locked-byte replacement')
    .action((goalId: string, flags: Flags) =>
      ctx.withJournalAsync(async journal => {
        const events = journal.events(goalId);
        const state = journal.getGoal(goalId);
        if (!state || state.status === 'closed' || state.status === 'stopped' || state.status === 'legacy')
          throw new UserError('An active consumer Goal is required');
        const version = flags.goalVersion === undefined ? state.spec.version : Number(flags.goalVersion);
        if (version !== state.spec.version) throw new UserError('Goal version does not match the current Goal');
        const confirmation = await ctx.assertHuman('tests authorize-history', goalId, flags.onBehalf);
        const data = historicalAuthorizationSchema.parse({
          originGoal: flags.originGoal,
          lockCommit: flags.lock.toLowerCase(),
          path: flags.path,
          old: flags.old,
          new: flags.new,
          commit: flags.commit.toLowerCase(),
          goalVersion: version,
          reason: flags.reason,
          ...confirmation,
        });
        if (goalId === data.originGoal) throw new UserError('The origin and consumer Goals must differ');
        const lock = journal
          .events(data.originGoal)
          .filter(item => item.type === 'tests-locked')
          .map(item => parseTestLock(item.data))
          .find(item => item.commit.toLowerCase() === data.lockCommit);
        if (!lock || !Object.hasOwn({ ...lock.infra, ...lock.files }, data.path))
          throw new UserError('Origin lock and old hash do not match recorded evidence');
        const snapshot = journal.historicalDigest(goalId);
        const git = readHistoricalGit(ctx.repo(), data.commit, [data.lockCommit], []);
        if (git.commit !== data.commit || !git.ancestors.has(data.lockCommit))
          throw new UserError('Origin lock must be an ancestor of the exact candidate');
        const audit = auditHistorical(
          ctx.repo(),
          journal,
          journal.projectEvents(),
          data.commit,
          ctx.options.codec ?? yamlCodec,
        );
        if (audit.shallow && audit.unreachable.length) throw new UserError('fetch the full history');
        if (
          !audit.sources
            .get(data.path)
            ?.some(
              source =>
                source.originGoal === data.originGoal &&
                source.lockCommit === data.lockCommit &&
                source.hash === data.old,
            )
        )
          throw new UserError('Origin lock and old hash do not match the applicable history');
        const prior = historicalAuthorizations(events).find(
          item => item.active && Object.entries(data).every(([key, value]) => item[key as keyof typeof data] === value),
        );
        if (!prior)
          journal.append(
            newEvent(goalId, 'historical-authorized', {
              ...data,
              expectedGoalEventsDigest: sourceDigest(JSON.stringify(events.map(event => event.id))),
              expectedHistoricalDigest: snapshot,
              expectedHistoricalCommit: data.commit,
              expectedHistoricalGit: audit.gitProof,
            }),
          );
        if (flags.json) ctx.write(JSON.stringify({ goalId, ...data }));
        else
          ctx.write(
            `Historical authorization recorded for ${data.originGoal} ${data.lockCommit} ${data.path} at ${data.commit}`,
          );
      }),
    );
}
