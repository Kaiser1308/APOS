import { afterEach, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { GateService } from '../app/gate-service.js';
import { newEvent } from '../app/events.js';
import { controllerHome, previousControllerHome } from './event-log.js';
import { homeStatus, migrateControllerHome } from './home-migration.js';
import { relocatedRef } from './artifact-ref.js';
import { ProjectJournal } from './journal.js';
import { ReadOnlyJournal } from './readonly-journal.js';
import { readEventStream } from './event-stream.js';
import { buildSnapshot } from '../ui/read-model.js';
import { buildHumanInbox } from '../app/wait.js';
import { route } from '../ui/server.js';
import { runCli } from '../cli.js';

const dirs: string[] = [];
afterEach(() => {
  cleanProjects();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');

/** A real gate run by the journal and GateService in a v2 home, logs written under that home, then migrated. */
async function gatedThenMigrated(attempts = 1, sameCommit = false) {
  const p = await lockedProject();
  const delivery = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
  // A retry gates a new commit, so its logs (which name the commit) differ from the earlier attempt's.
  const commits = [delivery];
  for (let attempt = 1; attempt < attempts; attempt++)
    commits.push(
      sameCommit
        ? delivery
        : p.commit({ 'src/impl.txt': `add ${attempt}\n`, 'src/stub.txt': 'done\n' }, `retry ${attempt}`),
    );
  p.close();
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'apos-gatelog-root-')));
  dirs.push(root);
  const v2 = previousControllerHome(p.dir, root);
  mkdirSync(join(v2, '..'), { recursive: true });
  renameSync(p.home, v2);
  const opened = ProjectJournal.open(p.dir, v2, newEvent);
  let runs: { logRef: string; logSha256: string }[];
  try {
    runs = [];
    // Each attempt is its own gate (own folder, own digests); a later one supersedes the earlier in the Goal state.
    for (let attempt = 0; attempt < attempts; attempt++) {
      const report = new GateService(opened.journal, { artifactRoot: join(v2, 'artifacts') }).run(p.goalId, p.dir, {
        deliveryCommit: commits[attempt]!,
      });
      runs.push(...report.checks.flatMap(check => [...check.base, ...check.delivery]));
    }
  } finally {
    opened.close();
  }
  expect(runs.length).toBeGreaterThan(0);
  for (const run of runs) expect(run.logRef.startsWith(v2)).toBe(true);
  migrateControllerHome(p.dir, root);
  const v3 = controllerHome(p.dir, root);
  return { ...p, root, v2, v3, runs };
}

it('after the move, recorded log paths are the old ones; resolved against v3 they hold the same bytes as recorded', async () => {
  const p = await gatedThenMigrated();
  const opened = ProjectJournal.open(p.dir, p.v3, newEvent);
  try {
    const state = opened.journal.getGoal(p.goalId)!;
    const recorded = state.gate!.checks.flatMap(check => [...check.base, ...check.delivery]);
    expect(recorded.map(run => run.logRef)).toEqual(p.runs.map(run => run.logRef));
    for (const run of recorded) {
      // The path in the event log is the one the gate wrote: it no longer exists, and is never rewritten.
      expect(existsSync(run.logRef)).toBe(false);
      const resolved = relocatedRef(run.logRef, p.v3);
      expect(sha(readFileSync(resolved))).toBe(run.logSha256);
    }
  } finally {
    opened.close();
  }
  // The resumable event stream (what automation reads) carries the recorded paths as they were.
  const stream = readEventStream(p.v3, 0, { initialize: true }) as { events: { event: { data: unknown } }[] };
  expect(stream.events).toContainEqual(
    expect.objectContaining({
      event: expect.objectContaining({
        type: 'gate-recorded',
        data: expect.objectContaining({
          checks: expect.arrayContaining([
            expect.objectContaining({
              delivery: expect.arrayContaining([expect.objectContaining({ logRef: p.runs[0]!.logRef })]),
            }),
          ]),
        }),
      }),
    }),
  );
  // The UI serves them by digest from the new place.
  const reply = route(p.v3, new URL(`http://127.0.0.1/api/goals/${p.goalId}/gate-log/${p.runs[0]!.logSha256}`));
  expect(reply.status).toBe(200);
}, 180_000);

it('an older build recreating v2 makes the read-only views refuse every Goal, so UI, inbox and wait do not show v3 as current', async () => {
  const p = await gatedThenMigrated();
  mkdirSync(join(p.v2, 'events'), { recursive: true });
  writeFileSync(join(p.v2, 'events', 'GOAL-009.jsonl'), '');
  const readOnly = new ReadOnlyJournal(p.v3);
  expect(readOnly.failures.get(p.goalId)).toMatch(/both .*v2-.* and .*v3-/s);
  expect(readOnly.listGoals()).toEqual([]);
  expect(buildSnapshot(readOnly).incomplete?.[0]).toMatch(/both .*v2-/s);
  expect(buildHumanInbox(readOnly)).toEqual([]);
  expect(route(p.v3, new URL(`http://127.0.0.1/api/goals/${p.goalId}`)).status).toBe(409);
}, 180_000);

it('tells a project with no controller state at all (fresh) from one with a current v3 home', async () => {
  const p = await gatedThenMigrated();
  expect(homeStatus(p.dir, p.root).state).toBe('current');
  // State lost (both homes gone, for example after a crash and a bad restore): reported as fresh, never as current.
  rmSync(p.v3, { recursive: true });
  expect(homeStatus(p.dir, p.root).state).toBe('fresh');
}, 180_000);

it('apos gate log gives consumers the verified log after the move, and fails clearly when it is gone or changed', async () => {
  const p = await gatedThenMigrated();
  const saved = process.env.APOS_HOME;
  process.env.APOS_HOME = p.root;
  const out: string[] = [];
  const log = (...args: string[]) =>
    runCli(['--repo', p.dir, 'gate', 'log', p.goalId, ...args], { write: line => out.push(line) });
  try {
    const run = p.runs[0]!;
    const moved = relocatedRef(run.logRef, p.v3);
    await log(run.logSha256);
    expect(sha(out.join(''))).toBe(run.logSha256);
    out.length = 0;
    await log(run.logSha256, '--path');
    expect(out).toEqual([moved]);
    await expect(log('0'.repeat(64))).rejects.toThrow(/No gate of .* recorded a log with digest/);
    writeFileSync(moved, 'edited');
    await expect(log(run.logSha256)).rejects.toThrow(/no longer matches its recorded digest/);
    rmSync(moved);
    await expect(log(run.logSha256)).rejects.toThrow(/is gone: this evidence is unavailable/);
  } finally {
    if (saved === undefined) delete process.env.APOS_HOME;
    else process.env.APOS_HOME = saved;
  }
}, 180_000);

it('finds logs of every gate attempt by digest after the move, including ones a retry superseded, and verifies each', async () => {
  const p = await gatedThenMigrated(2);
  const readOnly = new ReadOnlyJournal(p.v3);
  const current = new Set(
    readOnly
      .getGoal(p.goalId)!
      .gate!.checks.flatMap(check => [...check.base, ...check.delivery])
      .map(run => run.logSha256),
  );
  const superseded = p.runs.filter(run => !current.has(run.logSha256));
  expect(superseded.length).toBeGreaterThan(0);
  for (const run of p.runs) {
    const log = readOnly.gateLog(p.goalId, run.logSha256);
    expect(log.state).toBe('ok');
    if (log.state === 'ok') expect(sha(log.bytes)).toBe(run.logSha256);
    expect(route(p.v3, new URL(`http://127.0.0.1/api/goals/${p.goalId}/gate-log/${run.logSha256}`)).status).toBe(200);
  }
  const old = superseded[0]!;
  const moved = relocatedRef(old.logRef, p.v3);
  writeFileSync(moved, 'tampered');
  expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, old.logSha256).state).toBe('mismatch');
  expect(route(p.v3, new URL(`http://127.0.0.1/api/goals/${p.goalId}/gate-log/${old.logSha256}`)).status).toBe(409);
  rmSync(moved);
  expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, old.logSha256).state).toBe('missing');
  expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, '0'.repeat(64)).state).toBe('unknown');
  // A reappeared v2 home makes the lookup refuse instead of serving from either home.
  mkdirSync(join(p.v2, 'events'), { recursive: true });
  expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, p.runs.at(-1)!.logSha256)).toMatchObject({ state: 'conflict' });
}, 240_000);

it('serves a valid copy when two gates recorded the same digest and the first copy is gone or changed', async () => {
  // The same commit gated twice: identical logs (same digest) in two gate folders.
  const p = await gatedThenMigrated(2, true);
  const byDigest = new Map<string, string[]>();
  for (const run of p.runs) byDigest.set(run.logSha256, [...(byDigest.get(run.logSha256) ?? []), run.logRef]);
  const [digest, refs] = [...byDigest].find(([, paths]) => new Set(paths).size > 1)!;
  const [first, second] = [...new Set(refs)].map(ref => relocatedRef(ref, p.v3));
  const saved = process.env.APOS_HOME;
  process.env.APOS_HOME = p.root;
  const out: string[] = [];
  const cli = (...args: string[]) =>
    runCli(['--repo', p.dir, 'gate', 'log', p.goalId, digest, ...args], { write: line => out.push(line) });
  const ui = () => route(p.v3, new URL(`http://127.0.0.1/api/goals/${p.goalId}/gate-log/${digest}`));
  try {
    rmSync(first!);
    expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, digest)).toMatchObject({ state: 'ok', path: second });
    await cli('--path');
    expect(out).toEqual([second]);
    expect(ui().status).toBe(200);
    writeFileSync(first!, 'tampered');
    expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, digest)).toMatchObject({ state: 'ok', path: second });
    expect(ui().status).toBe(200);
    // No valid copy left: a changed copy is reported before a missing one, and nothing is served.
    rmSync(second!);
    expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, digest).state).toBe('mismatch');
    expect(ui().status).toBe(409);
    await expect(cli()).rejects.toThrow(/no longer matches its recorded digest/);
    rmSync(first!);
    expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, digest).state).toBe('missing');
    expect(ui().status).toBe(404);
  } finally {
    if (saved === undefined) delete process.env.APOS_HOME;
    else process.env.APOS_HOME = saved;
  }
}, 240_000);

it.skipIf(process.platform === 'win32').each(['EACCES', 'EISDIR', 'ELOOP'] as const)(
  'uses the later valid copy when the first fails with %s',
  async code => {
    const p = await gatedThenMigrated(2, true);
    const byDigest = new Map<string, string[]>();
    for (const run of p.runs) byDigest.set(run.logSha256, [...(byDigest.get(run.logSha256) ?? []), run.logRef]);
    const [digest, refs] = [...byDigest].find(([, paths]) => new Set(paths).size > 1)!;
    const [first, second] = [...new Set(refs)].map(ref => relocatedRef(ref, p.v3));
    rmSync(first!);
    if (code === 'EISDIR') mkdirSync(first!);
    else if (code === 'ELOOP') symlinkSync(first!, first!);
    else {
      writeFileSync(first!, 'inaccessible');
      chmodSync(first!, 0);
    }
    try {
      expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, digest)).toMatchObject({ state: 'ok', path: second });
      rmSync(second!);
      expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, digest)).toMatchObject({ state: 'unreadable' });
    } finally {
      if (code === 'EACCES') chmodSync(first!, 0o600);
    }
  },
  240_000,
);

it('does not widen the artifact root when APOS_ARTIFACTS changes after a gate', async () => {
  const p = await gatedThenMigrated();
  const saved = process.env.APOS_ARTIFACTS;
  try {
    delete process.env.APOS_ARTIFACTS;
    expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, p.runs[0]!.logSha256).state).toBe('ok');
    process.env.APOS_ARTIFACTS = join(p.root, 'different-artifacts');
    expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, p.runs[0]!.logSha256).state).toBe('outside');
    expect(route(p.v3, new URL(`http://127.0.0.1/api/goals/${p.goalId}/gate-log/${p.runs[0]!.logSha256}`)).status).toBe(
      404,
    );
  } finally {
    if (saved === undefined) delete process.env.APOS_ARTIFACTS;
    else process.env.APOS_ARTIFACTS = saved;
  }
}, 180_000);

it.skipIf(process.platform === 'win32')(
  'follows a recorded lexical path through a symlink and still verifies its digest',
  async () => {
    const p = await gatedThenMigrated();
    const run = p.runs[0]!;
    const path = relocatedRef(run.logRef, p.v3);
    const outside = join(p.root, 'external-log');
    writeFileSync(outside, readFileSync(path));
    rmSync(path);
    symlinkSync(outside, path);
    expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, run.logSha256)).toMatchObject({ state: 'ok', path });
    writeFileSync(outside, 'changed');
    expect(new ReadOnlyJournal(p.v3).gateLog(p.goalId, run.logSha256).state).toBe('mismatch');
  },
  180_000,
);
