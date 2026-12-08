import { afterEach, expect, it, vi } from 'vitest';
import { runCli } from '../cli.js';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { GateService } from '../app/gate-service.js';
import { newEvent } from '../app/events.js';
import { ProjectJournal } from '../store/journal.js';
import { gateReport } from '../domain/fixtures.test-support.js';

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  cleanProjects();
});

/** A verified Goal on `worker`, `main` as target; the first post-merge gate run lets another writer record a red close-stage gate. */
async function racingClose() {
  const p = await lockedProject();
  p.git('checkout', '-qb', 'worker');
  const delivery = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  expect((await p.submit(delivery)).result).toBe('green');
  const spec = p.state().spec;
  p.close();
  p.git('checkout', '-q', 'main');
  p.git('merge', '--ff-only', p.lockCommit);
  const original = GateService.prototype.runPostMerge;
  vi.spyOn(GateService.prototype, 'runPostMerge').mockImplementationOnce(function (
    this: GateService,
    ...args: Parameters<GateService['runPostMerge']>
  ) {
    const other = ProjectJournal.open(p.dir, p.home, newEvent);
    try {
      other.journal.append(
        newEvent(p.goalId, 'close-gate-recorded', { ...gateReport(delivery, 'red', spec), phase: 'close' }),
      );
    } finally {
      other.close();
    }
    return original.apply(this, args);
  });
  const out: string[] = [];
  const invoke = (...args: string[]) =>
    runCli(['--repo', p.dir, 'outcome', 'close', p.goalId, '--on-behalf', 'fixture', ...args], {
      home: p.home,
      gate: { artifactRoot: p.artifacts },
      write: line => out.push(line),
      io: { isTTY: false, prompt: () => Promise.reject(new Error('no terminal')) },
    });
  const read = () => {
    const opened = ProjectJournal.open(p.dir, p.home);
    try {
      return opened.journal.getGoal(p.goalId)!;
    } finally {
      opened.close();
    }
  };
  return { ...p, delivery, out, invoke, read };
}

it('a red close-stage gate recorded by another writer during the merge keeps the Goal open; a plain rerun closes it', async () => {
  const { delivery, invoke, read, ...p } = await racingClose();
  await expect(invoke('--merge-to', 'main')).rejects.toThrow(
    new RegExp(`close-stage layers are red on ${delivery}.*before closing ${p.goalId}: the Goal was not closed`),
  );
  const merged = read();
  expect(merged.status).toBe('verified');
  expect(merged.merge?.targetBranch).toBe('main');
  // The recorded merge is kept: --merge-to is refused before any gate, and a plain close reruns both gates and closes.
  await expect(invoke('--merge-to', 'main')).rejects.toThrow(/Merge already recorded/);
  await invoke();
  const closed = read();
  expect(closed.status).toBe('closed');
  expect(closed.merge?.mergeCommit).toBe(merged.merge?.mergeCommit);
  expect(closed.closeGate?.result).toBe('green');
}, 360_000);

it('with --json the same race answers structured JSON, keeps the merge, and a plain --json rerun closes', async () => {
  const { delivery, out, invoke, read, ...p } = await racingClose();
  await invoke('--merge-to', 'main', '--json');
  expect(process.exitCode).toBe(3);
  const refused = JSON.parse(out.at(-1)!) as {
    verdict: string;
    status: string;
    merge: { mergeCommit: string } | null;
    error: string;
  };
  expect(refused.verdict).toBe('unverifiable');
  expect(refused.status).toBe('verified');
  expect(refused.error).toMatch(
    new RegExp(`close-stage layers are red on ${delivery}.*before closing ${p.goalId}: the Goal was not closed`),
  );
  const merged = read();
  expect(merged.status).toBe('verified');
  expect(refused.merge?.mergeCommit).toBe(merged.merge?.mergeCommit);
  process.exitCode = undefined;
  await invoke('--merge-to', 'main', '--json');
  expect(process.exitCode).toBe(3);
  expect((JSON.parse(out.at(-1)!) as { error: string }).error).toMatch(/Merge already recorded/);
  process.exitCode = undefined;
  await invoke('--json');
  expect(process.exitCode).toBe(0);
  const closed = JSON.parse(out.at(-1)!) as { verdict: string; status: string; merge: { mergeCommit: string } | null };
  expect(closed.verdict).toBe('green');
  expect(closed.status).toBe('closed');
  expect(closed.merge?.mergeCommit).toBe(merged.merge?.mergeCommit);
}, 360_000);
