import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { initProject } from '../app/init-project.js';
import { newEvent } from '../app/events.js';
import { approval, proposal, sourceText, spec } from '../domain/fixtures.test-support.js';
import { ProjectJournal } from '../store/journal.js';
import { controllerHome } from '../store/event-log.js';

const root = resolve('.');
beforeAll(() => execFileSync(process.execPath, ['node_modules/typescript/bin/tsc'], { cwd: root }), 60_000);

it.each(['recheck', 'report'] as const)(
  'returns JSON exit 3 and records evidence for contradictory %s',
  async scenario => {
    const temp = mkdtempSync(join(tmpdir(), 'apos-contradiction-cli-'));
    const repo = join(temp, 'repo');
    const home = join(temp, 'home');
    const counter = join(temp, 'counter');
    try {
      execFileSync('git', ['init', '-q', repo]);
      const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();
      const script =
        scenario === 'recheck'
          ? `const fs=require('fs');if(!fs.existsSync('delivery'))process.exit(0);if(!fs.existsSync(${JSON.stringify(counter)})){fs.writeFileSync(${JSON.stringify(counter)},'');console.log('FAIL X');process.exit(1)}`
          : `require('fs').writeFileSync(process.argv[2],'<testsuite><testcase classname="s" name="X"><failure/></testcase></testsuite>')`;
      writeFileSync(join(repo, 'runner.cjs'), script);
      await initProject(repo);
      git('add', '.');
      git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'base');
      const base = git('rev-parse', 'HEAD');
      writeFileSync(join(repo, 'delivery'), 'delivery');
      git('add', 'delivery');
      git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'delivery');
      const delivery = git('rev-parse', 'HEAD');
      const check =
        scenario === 'recheck'
          ? {
              id: 'CHK-1',
              kind: 'command' as const,
              command: 'node runner.cjs',
              expect: 'no-new-failures' as const,
              failurePattern: '^FAIL (\\S+)',
              runs: 1,
              timeoutMs: 5000,
              env: {},
            }
          : {
              id: 'CHK-1',
              kind: 'command' as const,
              command: 'node runner.cjs {report}',
              expect: 'pass' as const,
              format: 'junit' as const,
              runs: 1,
              timeoutMs: 5000,
              env: {},
            };
      const goal = { ...spec, checks: [check] };
      const opened = ProjectJournal.open(repo, controllerHome(repo, home), newEvent);
      opened.journal.appendWithSource(newEvent(goal.id, 'goal-drafted', goal), sourceText);
      opened.journal.append(newEvent(goal.id, 'goal-approved', approval));
      opened.journal.append(newEvent(goal.id, 'goal-selected'));
      opened.journal.append(newEvent(goal.id, 'proposal-drafted', { ...proposal, mode: 'multi-wp', baseCommit: base }));
      const pkg = {
        id: 'WP-01',
        goalId: goal.id,
        goalVersion: 1,
        version: 1,
        owner: 'worker',
        outcome: 'one',
        scope: ['one'],
        exclusions: [],
        dependencies: [],
        interfaces: ['api@v1'],
        acceptance: [{ id: 'WP-AC-1', text: 'works', goalAcceptanceId: 'AC-1' }],
        integration: 'integrate',
      };
      opened.journal.append(newEvent(goal.id, 'package-added', pkg));
      opened.journal.append(
        newEvent(goal.id, 'package-added', {
          ...pkg,
          id: 'WP-02',
          outcome: 'two',
          scope: ['two'],
          acceptance: [{ id: 'WP-AC-2', text: 'other', goalAcceptanceId: 'AC-1' }],
        }),
      );
      opened.journal.append(newEvent(goal.id, 'proposal-approved'));
      opened.close();
      const output = spawnSync(
        process.execPath,
        [
          join(root, 'dist/cli.js'),
          '--repo',
          repo,
          'integration',
          'gate',
          goal.id,
          '--commit',
          delivery,
          '--reason',
          'fixture',
          '--json',
        ],
        { encoding: 'utf8', env: { ...process.env, APOS_HOME: home } },
      );
      expect(output.status, output.stdout + output.stderr).toBe(3);
      const json = JSON.parse(output.stdout) as { verdict: string; evidence: { digest: string }[] };
      expect(json.verdict).toBe('unverifiable');
      const after = ProjectJournal.open(repo, controllerHome(repo, home), newEvent);
      try {
        const gate = after.journal.getGoal(goal.id)!.gate!;
        expect(gate).toMatchObject({ result: 'unverifiable', baseCommit: base, deliveryCommit: delivery });
        const result = gate.checks.find(item => item.checkId === 'CHK-1')!;
        expect(result.status).toBe('unverifiable');
        if (scenario === 'recheck') {
          expect(result.newFailures).toEqual(['X']);
          expect(result.base.map(run => [run.commit, run.exitCode, run.failures])).toEqual([[base, 0, []]]);
          expect(result.delivery.map(run => [run.commit, run.exitCode, run.failures])).toEqual([
            [delivery, 1, ['X']],
            [delivery, 0, []],
          ]);
        } else
          expect(result.delivery[0]).toMatchObject({
            commit: delivery,
            exitCode: 0,
            reportKind: 'tests',
            failures: ['s::X'],
          });
        for (const run of [...result.base, ...result.delivery])
          expect(readFileSync(run.logRef, 'utf8')).toContain(run.commit);
        expect(json.evidence.map(item => item.digest)).toEqual(
          [...result.base, ...result.delivery].map(run => run.logSha256),
        );
      } finally {
        after.close();
      }
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  },
  60_000,
);
