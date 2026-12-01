import { UserError } from '../../domain/errors.js';
import { homeStatus, migrateControllerHome } from '../../store/home-migration.js';
import type { CliContext } from '../context.js';

/** Operator commands for the controller home itself: what exists, and the one explicit move from v2 to v3. */
export function registerHome(ctx: CliContext): void {
  const home = ctx.program.command('home').description('inspect or migrate the controller home of this project');
  home
    .command('check')
    .description('read-only: which controller homes exist; exits 1 when a migration or an operator decision is needed')
    .action(() => {
      if (ctx.options.home) {
        ctx.write(`controller home set explicitly: ${ctx.options.home}; nothing to migrate`);
        return;
      }
      const status = homeStatus(ctx.repo());
      ctx.write(`state: ${status.state}`);
      ctx.write(`current: ${status.current}`);
      ctx.write(
        `previous: ${status.previous}${status.state === 'current' || status.state === 'fresh' ? ' (absent)' : ''}`,
      );
      if (status.legacy.length) ctx.write(`pre-v2 homes: ${status.legacy.join(', ')}`);
      if (status.state === 'fresh') {
        ctx.write(
          'no controller state found for this project: if it had APOS history (for example after a crash during `apos home migrate`), restore the home from your backup before running any other APOS command, which would start a new empty history',
        );
        return;
      }
      if (status.state !== 'current') {
        ctx.write(`Goal logs in previous: ${status.previousLogs.length ? status.previousLogs.join(', ') : 'none'}`);
        if (status.state === 'needs-migration')
          ctx.write(
            'next: stop every APOS process for this project on every machine (older versions, the UI and inbox --wait included), back up the previous folder, then run `apos home migrate --processes-stopped`',
          );
        process.exitCode = 1;
      }
    });
  home
    .command('migrate')
    .description(
      'move the v2 controller home to its v3 name in one rename, holding its lock; refuses rather than overwrite',
    )
    .option('--processes-stopped', 'confirm every APOS process for this project is stopped on every machine')
    .action((flags: { processesStopped?: boolean }) => {
      if (ctx.options.home) throw new UserError('The controller home is set explicitly: there is nothing to migrate');
      if (!flags.processesStopped)
        throw new UserError(
          'Stop every APOS process for this project on every machine (older versions, UI and inbox --wait included), back up the controller home, then rerun with --processes-stopped',
        );
      const moved = migrateControllerHome(ctx.repo());
      if (moved.warning) {
        ctx.write(`warning: ${moved.warning}`);
        process.exitCode = 1;
        return;
      }
      ctx.write(`Moved ${moved.from} to ${moved.to}`);
    });
}
