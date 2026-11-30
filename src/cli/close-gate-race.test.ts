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

it('a red close-stage gate recorded by another writer during the merge keeps the Goal open; a plain rerun closes it', async () => {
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
