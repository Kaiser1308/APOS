import { afterEach, expect, it, vi } from 'vitest';
import { runCli } from '../cli.js';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { AssuranceService } from '../app/assurance-service.js';
import { MergeService } from '../app/merge.js';
import { newEvent } from '../app/events.js';
import { ProjectJournal } from '../store/journal.js';

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  cleanProjects();
});

/** A verified Goal on branch `worker`; `main` is the merge target. Each close-stage run appends a concurrent Goal event once. */
async function staleClose() {
  const p = await lockedProject();
  p.git('checkout', '-qb', 'worker');
  const delivery = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  expect((await p.submit(delivery)).result).toBe('green');
  p.close();
  p.git('checkout', '-q', 'main');
  p.git('merge', '--ff-only', p.lockCommit);
  const targetHead = p.git('rev-parse', 'main');
  const original = AssuranceService.prototype.layerChecks;
  const spy = vi.spyOn(AssuranceService.prototype, 'layerChecks').mockImplementationOnce(function (
    this: AssuranceService,
    ...args: Parameters<AssuranceService['layerChecks']>
  ) {
    const other = ProjectJournal.open(p.dir, p.home, newEvent);
    try {
      const appetite = other.journal.getGoal(p.goalId)!.appetite!;
      other.journal.append(
        newEvent(p.goalId, 'appetite-set', {
          appetite: { ...appetite, maxWallMinutes: appetite.maxWallMinutes + 1 },
          reason: 'fixture',
        }),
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
  return { ...p, delivery, targetHead, spy, out, invoke, read };
}

const neutral = (id: string) =>
  `Goal history changed while the close-stage gate was running for ${id}; the close-stage report was not recorded. Check the Goal with apos goal show ${id}, then rerun apos outcome close ${id} with the options the intended decision needs (include --merge-to <branch> only if a merge is intended)`;

it.each([{ args: [] }, { args: ['--merge-to', 'main'] }])(
  'refuses a stale close gate with neutral recovery guidance and no merge (args $args)',
  async ({ args }: { args: string[] }) => {
    const p = await staleClose();
    await expect(p.invoke(...args)).rejects.toThrow(neutral(p.goalId));
    const state = p.read();
    expect(state.status).toBe('verified');
    expect(state.closeGate).toBeUndefined();
    expect(state.mergeAuthorization).toBeUndefined();
    expect(state.merge).toBeUndefined();
    expect(p.git('rev-parse', 'main')).toBe(p.targetHead);
  },
  240_000,
);

it('keeps --json structured for a stale close gate, then the intended merge close succeeds on rerun', async () => {
  const p = await staleClose();
  await p.invoke('--merge-to', 'main', '--json');
  expect(process.exitCode).toBe(3);
  const refused = JSON.parse(p.out.at(-1)!) as { verdict: string; error: string };
  expect(refused.verdict).toBe('unverifiable');
  expect(refused.error).toBe(neutral(p.goalId));
  expect(p.read().mergeAuthorization).toBeUndefined();
  expect(p.git('rev-parse', 'main')).toBe(p.targetHead);
  process.exitCode = undefined;
  await p.invoke('--merge-to', 'main', '--json');
  const state = p.read();
  expect(state.status).toBe('closed');
  expect(state.merge?.targetBranch).toBe('main');
  expect(state.merge?.mergeCommit).not.toBe(p.targetHead);
  p.git('merge-base', '--is-ancestor', state.merge!.mergeCommit, 'main');
}, 360_000);

it('after a recorded authorization, a stale close gate keeps it and the authorized merge close succeeds on rerun', async () => {
  const p = await staleClose();
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    new MergeService(opened.journal).authorize(p.goalId, 'main', 'human');
  } finally {
    opened.close();
  }
  await expect(p.invoke('--merge-to', 'main')).rejects.toThrow(neutral(p.goalId));
  expect(p.read().mergeAuthorization?.targetBranch).toBe('main');
  expect(p.read().merge).toBeUndefined();
  expect(p.git('rev-parse', 'main')).toBe(p.targetHead);
  // Rerunning without --merge-to is refused before any gate, naming the authorized target.
  await expect(p.invoke()).rejects.toThrow(/Merge authorized for .* but not recorded; inspect Git/);
  await p.invoke('--merge-to', 'main');
  expect(p.read().status).toBe('closed');
  expect(p.read().merge?.targetBranch).toBe('main');
}, 360_000);

it('after a recorded merge, a stale close gate keeps the merge and --merge-to is refused before a second merge', async () => {
  const p = await staleClose();
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  let mergeCommit: string;
  try {
    const merges = new MergeService(opened.journal);
    merges.authorize(p.goalId, 'main', 'human');
    mergeCommit = merges.merge(p.goalId, p.dir, p.delivery, 'main');
  } finally {
    opened.close();
  }
  await expect(p.invoke()).rejects.toThrow(neutral(p.goalId));
  expect(p.read().status).toBe('verified');
  expect(p.read().merge?.mergeCommit).toBe(mergeCommit);
  await expect(p.invoke('--merge-to', 'main')).rejects.toThrow(
    `Merge already recorded for ${p.goalId}; rerun apos outcome close ${p.goalId} without --merge-to`,
  );
  // Goal documents may be committed on main, but no second merge happened.
  expect(p.git('rev-list', '--merges', `${mergeCommit}..main`)).toBe('');
  await p.invoke();
  expect(p.read().status).toBe('closed');
  expect(p.read().merge?.mergeCommit).toBe(mergeCommit);
}, 360_000);
