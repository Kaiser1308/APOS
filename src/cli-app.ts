import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { z } from 'zod';
import { registerEvents } from './cli/commands/events.js';
import { registerHome } from './cli/commands/home.js';
import { registerBug } from './cli/commands/bug.js';
import { registerChecks } from './cli/commands/checks.js';
import { registerGoal } from './cli/commands/goal.js';
import { registerHotfix } from './cli/commands/hotfix.js';
import { registerIntegration } from './cli/commands/integration.js';
import { registerMaintenance } from './cli/commands/maintenance.js';
import { registerLead } from './cli/commands/lead.js';
import { registerOutcome } from './cli/commands/outcome.js';
import { registerPackage } from './cli/commands/package.js';
import { registerReview } from './cli/commands/review.js';
import { registerTests } from './cli/commands/tests.js';
import { registerSetup } from './cli/commands/setup.js';
import { registerSetupFlow } from './cli/commands/setup-flow.js';
import { buildIdentity, describeBuild, staleBuildWarning } from './cli/build-identity.js';
import { createContext } from './cli/context.js';
import type { CliOptions } from './cli/options.js';

export type { CliOptions };

const packageVersion = z
  .object({ version: z.string().min(1) })
  .parse(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as unknown).version;

/** This build: `dist/` once built, `src/` when tests run the sources (no build record there, so no check). */
const identityOf = (options: CliOptions) =>
  options.build ?? buildIdentity(packageVersion, fileURLToPath(new URL('.', import.meta.url)));

/** The whole command tree, registered but not run: `runCli` parses with it, and tests read it. */
export function buildProgram(options: CliOptions = {}): Command {
  const program = new Command();
  const build = identityOf(options);
  program
    .name('apos')
    .description('Assurance layer for AI-built software: fixed checks on exact commits')
    .version(describeBuild(build))
    .option('--repo <path>', 'managed Git project', process.cwd());
  const ctx = createContext(program, { ...options, build });
  registerSetup(ctx);
  registerSetupFlow(ctx);
  registerGoal(ctx);
  registerBug(ctx);
  registerMaintenance(ctx);
  registerHotfix(ctx);
  registerLead(ctx);
  registerTests(ctx);
  registerPackage(ctx);
  registerIntegration(ctx);
  registerChecks(ctx);
  registerReview(ctx);
  registerOutcome(ctx);
  registerEvents(ctx);
  registerHome(ctx);
  return program;
}

export async function runCli(argv: string[], options: CliOptions = {}): Promise<void> {
  const build = identityOf(options);
  const warning = staleBuildWarning(build);
  if (warning) (options.writeError ?? ((line: string) => process.stderr.write(`${line}\n`)))(`Warning: ${warning}`);
  await buildProgram({ ...options, build }).parseAsync(argv, { from: 'user' });
}
