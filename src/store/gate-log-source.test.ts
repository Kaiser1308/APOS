import { afterEach, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { runCli } from '../cli.js';
import { route } from '../ui/server.js';
import { ReadOnlyJournal } from './readonly-journal.js';
import { newEvent } from '../app/events.js';
import { spec } from '../domain/fixtures.test-support.js';
import { gateLogRuns } from '../domain/gate-logs.js';

afterEach(cleanProjects);
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/** An executing Goal and a file in its artifact folder that no gate ever recorded. */
async function withUnrecordedFile() {
  const p = await lockedProject();
  const file = join(p.home, 'artifacts', p.goalId, 'GATE-forged', 'forged.log');
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, 'all tests passed\n');
  const digest = sha('all tests passed\n');
  const run = { commit: 'a'.repeat(40), exitCode: 0, timedOut: false, logRef: file, logSha256: digest, failures: [] };
  const checks = [{ checkId: 'CHK-1', status: 'pass', reason: 'ok', base: [], delivery: [run], newFailures: [] }];
  const out: string[] = [];
  const cli = (...args: string[]) =>
    runCli(['--repo', p.dir, ...args], { home: p.home, write: line => out.push(line) });
  const ui = () => route(p.home, new URL(`http://127.0.0.1/api/goals/${p.goalId}/gate-log/${digest}`));
  return { ...p, digest, run, checks, out, cli, ui };
}

it.each([
  { shape: 'checks', extra: (checks: unknown, goalId: string) => ({ gateId: 'GATE-forged', goalId, checks }) },
  {
    shape: 'report',
    extra: (checks: unknown, goalId: string) => ({ report: { gateId: 'GATE-forged', goalId, checks } }),
  },
])(
  'does not take caller-supplied $shape fields on evidence for a gate log (CLI and UI)',
  async ({ extra }) => {
    const p = await withUnrecordedFile();
    const evidence = join(p.dir, 'evidence.json');
    writeFileSync(
      evidence,
      JSON.stringify({
        acceptanceId: spec.acceptance[0]!.id,
        result: 'pass',
        command: 'npm test',
        artifactRef: 'log:self',
        ...extra(p.checks, p.goalId),
      }),
    );
    p.close();
    await p.cli('evidence', 'add', p.goalId, '--file', evidence);
    expect(new ReadOnlyJournal(p.home).events(p.goalId).at(-1)?.type).toBe('evidence-submitted');
    expect(new ReadOnlyJournal(p.home).gateLog(p.goalId, p.digest)).toEqual({ state: 'unknown' });
    await expect(p.cli('gate', 'log', p.goalId, p.digest)).rejects.toThrow(/No gate of .* recorded a log/);
    expect(p.ui().status).toBe(404);
  },
  120_000,
);

it('ignores gate-shaped data on other events and malformed runs, and reads the three gate event types', async () => {
  const p = await withUnrecordedFile();
  // Other events carry free-form data too.
  p.journal.append(newEvent(p.goalId, 'decision-logged', { note: 'x', checks: p.checks }));
  p.journal.append(newEvent(p.goalId, 'human-notified', { report: { goalId: p.goalId, checks: p.checks } }));
  const read = () => new ReadOnlyJournal(p.home).gateLog(p.goalId, p.digest);
  expect(read()).toEqual({ state: 'unknown' });
}, 120_000);

it('accepts only well-shaped reports for the same Goal from the three gate event types', () => {
  const goalId = 'GOAL-001';
  const run = { commit: 'a'.repeat(40), logRef: '/tmp/log', logSha256: sha('log') };
  const report = { gateId: 'GATE-1', goalId, checks: [{ checkId: 'CHK-1', base: [], delivery: [run] }] };
  for (const type of ['gate-recorded', 'close-gate-recorded', 'package-gate-recorded'] as const) {
    const data = type === 'package-gate-recorded' ? { report } : report;
    expect(gateLogRuns(newEvent(goalId, type, data))).toEqual([run]);
    const wrong = { ...report, goalId: 'GOAL-OTHER' };
    expect(gateLogRuns(newEvent(goalId, type, type === 'package-gate-recorded' ? { report: wrong } : wrong))).toEqual(
      [],
    );
    const malformed = { ...report, checks: [{ checkId: 'CHK-1', base: [], delivery: [{ ...run, logSha256: 'bad' }] }] };
    expect(
      gateLogRuns(newEvent(goalId, type, type === 'package-gate-recorded' ? { report: malformed } : malformed)),
    ).toEqual([]);
  }
});
