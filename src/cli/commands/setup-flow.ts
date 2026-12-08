import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadCatalog } from '../../app/catalog-loader.js';
import { draftSetup, parsePartFlag } from '../../app/setup-draft.js';
import { prepareApproval, recordApproval } from '../../app/setup-approve.js';
import { probeSetup, recordProbe, setupTextAt } from '../../app/setup-probe.js';
import { predictDependencies, shareAdvice } from '../../app/share-advice.js';
import { UserError } from '../../domain/errors.js';
import { parseProjectSetup } from '../../domain/project-setup.js';
import { SETUP_FILE, yamlCodec } from '../../domain/setup-codec.js';
import { ON_BEHALF_FLAGS, ON_BEHALF_HELP } from '../human-confirm.js';
import { setupDraftProtected } from '../setup-draft-guard.js';
import type { CliContext } from '../context.js';

/** apos setup draft | probe | approve | show: the lifecycle of a project's setup (`.apos/project.yaml`). */
export function registerSetupFlow(ctx: CliContext): void {
  const { program, options, write, writeError, repo, withJournal, withJournalAsync, assertHuman } = ctx;
  const codec = options.codec ?? yamlCodec;
  const setup = program.command('setup').description('draft, probe and approve the project setup');
  const resolveCommit = (revision: string) => {
    try {
      return execFileSync('git', ['-C', repo(), 'rev-parse', '--verify', `${revision}^{commit}`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      throw new UserError(`${revision} is not a commit in this repo`);
    }
  };

  setup
    .command('draft')
    .description(`write a draft ${SETUP_FILE} from the tool catalog (not committed)`)
    .option(
      '--part <name=dir[:stack]>',
      'a part of the repo, repeatable; without it, parts are detected',
      (value: string, previous: string[] = []) => [...previous, value],
    )
    .option('--force', 'overwrite a v2 setup that already has parts')
    .action((flags: { part?: string[]; force?: boolean }) => {
      const file = join(repo(), SETUP_FILE);
      if (!existsSync(join(repo(), '.apos'))) throw new UserError('Run apos init first');
      let existing: ReturnType<typeof lstatSync> | undefined;
      try {
        existing = lstatSync(file);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      if (existing) {
        if (!existing.isFile())
          throw new UserError(
            `${SETUP_FILE} must be a regular file, not a symlink or directory; restore a regular setup file first`,
          );
        let current: ReturnType<typeof parseProjectSetup>;
        try {
          current = parseProjectSetup(readFileSync(file, 'utf8'), codec);
        } catch (error) {
          if (!(error instanceof UserError)) throw error;
          throw new UserError(
            `${error.message}; restore or repair the setup, or upgrade APOS for a newer schemaVersion`,
          );
        }
        if (!flags.force && setupDraftProtected(current))
          throw new UserError(`${SETUP_FILE} already has a v${current.version} setup; pass --force to overwrite it`);
      }
      const { entries, warnings } = loadCatalog({ codec });
      for (const warning of warnings) writeError(`catalog: ${warning}`);
      const parts = Object.fromEntries(
        (flags.part ?? []).map(text => {
          const part = parsePartFlag(text);
          return [part.name, { root: part.root, ...(part.stack ? { stack: part.stack } : {}) }];
        }),
      );
      const draft = draftSetup(repo(), entries, { parts });
      writeFileSync(
        file,
        `# Project setup: see https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md (current main; requires network; may differ from installed version) for the schema and workflow.\n${codec.stringify(draft.setup)}`,
        'utf8',
      );
      write(`Wrote ${SETUP_FILE}: ${Object.keys(draft.setup.parts).join(', ') || 'no parts'}`);
      for (const note of draft.notes) write(`- ${note}`);
      for (const line of draft.sharing) write(`- ${line}`);
      write('Not committed. Edit it, commit it, then: apos setup probe --commit <sha>');
    });

  setup
    .command('probe')
    .description('run every tool of the committed setup in a clean worktree and record the result')
    .option('--commit <rev>', 'commit holding the setup', 'HEAD')
    .action((flags: { commit: string }) =>
      withJournalAsync(async journal => {
        const commit = resolveCommit(flags.commit);
        const { entries, warnings } = loadCatalog({ codec });
        for (const warning of warnings) writeError(`catalog: ${warning}`);
        const report = await probeSetup(repo(), commit, {
          codec,
          artifactRoot: journal.artifactRoot(),
          catalog: entries,
        });
        recordProbe(journal, commit, report);
        const probed = parseProjectSetup(setupTextAt(repo(), commit), codec);
        const sharing = probed.version === 1 ? [] : shareAdvice(probed.setup, predictDependencies(repo(), commit));
        for (const item of report.results)
          write(
            `${item.outcome === 'no-tests' ? 'none' : item.ok ? 'ok  ' : 'FAIL'} ${item.part}.${item.layer} ${item.tool}: ${item.reason}`,
          );
        for (const item of sharing) write(`share ${item.reason}`);
        write(
          `setup ${report.sha256.slice(0, 12)} at ${commit.slice(0, 12)}: probe ${report.ok ? 'passed' : 'failed'}`,
        );
        if (!report.ok) throw new UserError('The probe failed: this setup cannot be approved yet');
      }),
    );

  setup
    .command('approve')
    .description('Human decision: approve the probed setup at a commit; Goals approved later pin it')
    .requiredOption('--commit <rev>', 'commit holding the probed setup')
    .option(
      '--baseline-missing',
      'accept a repo with no tests in some layer (the probe says no-tests): every Goal on this setup is labelled low assurance',
    )
    .option(ON_BEHALF_FLAGS, ON_BEHALF_HELP)
    .action((flags: { commit: string; baselineMissing?: boolean; onBehalf?: string }) =>
      withJournalAsync(async journal => {
        const pending = prepareApproval(journal, repo(), flags.commit, codec, {
          baselineMissing: flags.baselineMissing === true,
        });
        const confirmation = await assertHuman('setup approve', pending.commit.slice(0, 12), flags.onBehalf);
        const approved = recordApproval(journal, pending, confirmation);
        write(
          `Approved setup v${approved.version} (${approved.sha256.slice(0, 12)}) at ${approved.commit.slice(0, 12)}`,
        );
        if (approved.baselineMissing) {
          write(`BẢO ĐẢM THẤP: repo chưa có test nền (${approved.baselineMissing.join(', ')})`);
          write(
            'The label judges nothing differently: a layer with no tests is still red at the gate and at close. Keep in the setup only the layers that have tests to run (https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md (current main; requires network; may differ from installed version)).',
          );
        }
      }),
    );

  setup
    .command('show')
    .description('print the latest approved setup version')
    .action(() =>
      withJournal(journal => {
        const latest = journal.setupHistory().latest;
        write(
          latest
            ? `setup v${latest.version} sha256 ${latest.sha256} commit ${latest.commit}${latest.baselineMissing ? `\nBẢO ĐẢM THẤP: repo chưa có test nền (${latest.baselineMissing.join(', ')})` : ''}`
            : 'No approved setup: guarantees that depend on a setup are off',
        );
      }),
    );
}
