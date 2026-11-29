import { checkSkillEntrypoints, initProject } from '../../app/init-project.js';
import type { CliContext } from '../context.js';

export function registerSetup(ctx: CliContext): void {
  const { program, options, write, repo, withJournal } = ctx;
  program
    .command('init')
    .description('initialize .apos in a Git project')
    .option(
      '--skills <dir>',
      'folder with apos-core/ and apos-<role>/ skills (default: APOS_SKILLS, else the copy bundled with APOS)',
    )
    .option('--no-agents-md', 'do not write the APOS block into AGENTS.md or point CLAUDE.md at it')
    .action(async (flags: { skills?: string; agentsMd?: boolean }) => {
      await initProject(repo(), flags.skills, options.codec, { agentsMd: flags.agentsMd });
      for (const item of checkSkillEntrypoints(repo(), flags.skills)) write(describeDrift(item));
      write(`Initialized ${repo()}`);
    });
  program
    .command('skills-check')
    .description('compare installed skill entrypoints with the selected skills, without modifying them')
    .option('--skills <dir>', 'skills source (default: APOS_SKILLS or bundled skills)')
    .action((flags: { skills?: string }) => {
      const drift = checkSkillEntrypoints(repo(), flags.skills);
      if (!drift.length) write('Skill entrypoints match.');
      for (const item of drift) write(describeDrift(item));
    });
  program
    .command('migrate')
    .description('import APOS v1 Goal histories from the repo into the controller log')
    .action(() =>
      withJournal(journal => {
        write(JSON.stringify(journal.importLegacy()));
      }),
    );
}

function describeDrift(item: { path: string; source: string; state: 'missing' | 'different' | 'unreadable' }): string {
  if (item.state === 'unreadable')
    return item.path + ': unreadable or not a regular file; inspect it manually. Preserved unchanged.';
  return item.state === 'missing'
    ? item.path + ': missing; run apos init to install it.'
    : item.path +
        ': differs (stale or customized); compare with ' +
        item.source +
        ' and update manually if desired. Preserved unchanged.';
}
