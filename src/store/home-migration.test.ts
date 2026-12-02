import { afterEach, expect, it } from 'vitest';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  chmodSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { controllerHome, previousControllerHome } from './event-log.js';
import { homeStatus, migrateControllerHome } from './home-migration.js';
import { relocatedRef } from './artifact-ref.js';
import { ProjectJournal } from './journal.js';
import { ReadOnlyJournal } from './readonly-journal.js';
import { route } from '../ui/server.js';
import { SqliteStore } from './sqlite.js';
import { newEvent } from '../app/events.js';
import { sourceText, spec } from '../domain/fixtures.test-support.js';

const dirs: string[] = [];
const children: { kill(): void }[] = [];
afterEach(() => {
  for (const child of children.splice(0)) child.kill();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const temp = (prefix: string) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
};

/** A repo with a Goal recorded in a v2 controller home, as APOS from #103 until this change writes it. */
function withV2Home() {
  const repo = temp('apos-home-repo-');
  execFileSync('git', ['init', '-q', repo]);
  const root = temp('apos-home-root-');
  const v2 = previousControllerHome(repo, root);
  const opened = ProjectJournal.open(repo, v2, newEvent);
  opened.journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
  opened.close();
  const v3 = join(dirname(v2), `v3-${basename(v2).slice(3)}`);
  return { repo, root, v2, v3 };
}
const lockWith = (home: string, pid: number, old = false) => {
  mkdirSync(join(home, '.apos.lock'));
  writeFileSync(join(home, '.apos.lock', 'owner.json'), JSON.stringify({ pid, token: 'fixture', createdAt: 0 }));
  if (old) utimesSync(join(home, '.apos.lock'), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
};
const sleeper = () => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
  children.push(child);
  return child.pid!;
};

it('uses a v3 home for a fresh project', () => {
  const repo = temp('apos-home-repo-');
  execFileSync('git', ['init', '-q', repo]);
  const root = temp('apos-home-root-');
  const home = controllerHome(repo, root);
  expect(basename(dirname(home))).toBe('projects');
  expect(basename(home)).toMatch(/^v3-/);
  expect(homeStatus(repo, root).state).toBe('fresh');
}, 30_000);

it('refuses to run on a project whose state is still in the v2 home, and names the migration', () => {
  const p = withV2Home();
  expect(() => controllerHome(p.repo, p.root)).toThrow(
    /still in an older controller home: .*v2-.*back up that folder, then run `apos home migrate --processes-stopped`/s,
  );
  expect(homeStatus(p.repo, p.root)).toMatchObject({ state: 'needs-migration', previous: p.v2, current: p.v3 });
  expect(existsSync(p.v3)).toBe(false);
}, 30_000);

it('migrates by renaming the whole home under its lock: logs, sources and the SQLite index (WAL included) move intact', () => {
  const p = withV2Home();
  const before = readdirSync(p.v2).sort();
  const log = readFileSync(join(p.v2, 'events', `${spec.id}.jsonl`), 'utf8');
  expect(migrateControllerHome(p.repo, p.root)).toEqual({ from: p.v2, to: p.v3 });
  expect(existsSync(p.v2)).toBe(false);
  expect(readdirSync(p.v3).sort()).toEqual(before);
  expect(readFileSync(join(p.v3, 'events', `${spec.id}.jsonl`), 'utf8')).toBe(log);
  expect(existsSync(join(p.v3, '.apos.lock'))).toBe(false);
  expect(controllerHome(p.repo, p.root)).toBe(p.v3);
  const opened = ProjectJournal.open(p.repo, controllerHome(p.repo, p.root), newEvent);
  try {
    expect(opened.journal.getGoal(spec.id)?.status).toBe('draft');
  } finally {
    opened.close();
  }
}, 30_000);

it('refuses to migrate while a live process holds the v2 lock, and moves nothing', () => {
  const p = withV2Home();
  lockWith(p.v2, sleeper());
  expect(() => migrateControllerHome(p.repo, p.root, { lockTimeoutMs: 300 })).toThrow(/APOS lock is busy/);
  expect(existsSync(p.v2)).toBe(true);
  expect(existsSync(p.v3)).toBe(false);
}, 30_000);

it('reclaims a lock a crashed process left in the v2 home before migrating', () => {
  const p = withV2Home();
  lockWith(p.v2, 999_999, true);
  expect(migrateControllerHome(p.repo, p.root)).toEqual({ from: p.v2, to: p.v3 });
  expect(existsSync(join(p.v3, '.apos.lock'))).toBe(false);
}, 30_000);

it('opens after a crash right after the rename: the dead lock moved into v3 is reclaimed', () => {
  const p = withV2Home();
  lockWith(p.v2, 999_999, true);
  renameSync(p.v2, p.v3);
  const opened = ProjectJournal.open(p.repo, controllerHome(p.repo, p.root), newEvent);
  try {
    expect(opened.journal.getGoal(spec.id)?.status).toBe('draft');
  } finally {
    opened.close();
  }
}, 30_000);

it('never clobbers: refuses when a v3 home already exists, leaving both untouched', () => {
  const p = withV2Home();
  mkdirSync(join(p.v3, 'events'), { recursive: true });
  writeFileSync(join(p.v3, 'events', 'GOAL-OTHER.jsonl'), 'x\n');
  expect(() => migrateControllerHome(p.repo, p.root)).toThrow(/already exists/);
  expect(existsSync(join(p.v2, 'events', `${spec.id}.jsonl`))).toBe(true);
  expect(readFileSync(join(p.v3, 'events', 'GOAL-OTHER.jsonl'), 'utf8')).toBe('x\n');
}, 30_000);

it('refuses a v2 home that is a symlink: the link and its target stay as they are', ctx => {
  const p = withV2Home();
  const target = temp('apos-home-target-');
  rmSync(target, { recursive: true });
  renameSync(p.v2, target);
  try {
    symlinkSync(target, p.v2, 'dir');
  } catch (error) {
    // Windows without the symlink privilege cannot create the fixture: the case is skipped, not claimed.
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return ctx.skip();
    throw error;
  }
  expect(() => migrateControllerHome(p.repo, p.root)).toThrow(/symbolic link/);
  expect(existsSync(join(target, 'events', `${spec.id}.jsonl`))).toBe(true);
  expect(existsSync(p.v3)).toBe(false);
}, 30_000);

it('refuses a v2 home on another device (a mount point): rename would not be atomic', () => {
  const p = withV2Home();
  expect(() => migrateControllerHome(p.repo, p.root, { device: path => (path === p.v2 ? 2 : 1) })).toThrow(
    /different device/,
  );
  expect(existsSync(p.v2)).toBe(true);
  expect(existsSync(p.v3)).toBe(false);
}, 30_000);

it('releases the v2 lock and moves nothing when the rename fails (as on Windows with a file still open)', () => {
  const p = withV2Home();
  expect(() =>
    migrateControllerHome(p.repo, p.root, {
      rename: () => {
        throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      },
    }),
  ).toThrow(/EPERM/);
  expect(existsSync(join(p.v2, 'events', `${spec.id}.jsonl`))).toBe(true);
  expect(existsSync(join(p.v2, '.apos.lock'))).toBe(false);
  expect(existsSync(p.v3)).toBe(false);
}, 30_000);

it('refuses to run when an older APOS recreated a v2 home after the migration, without merging or deleting either', () => {
  const p = withV2Home();
  migrateControllerHome(p.repo, p.root);
  // What an older build does on any command after the move: an empty events folder and a fresh index.
  mkdirSync(join(p.v2, 'events'), { recursive: true });
  writeFileSync(join(p.v2, 'state.sqlite'), '');
  expect(() => controllerHome(p.repo, p.root)).toThrow(/both .*v2-.* and .*v3-/s);
  expect(homeStatus(p.repo, p.root)).toMatchObject({ state: 'conflict', previousLogs: [] });
  expect(() => migrateControllerHome(p.repo, p.root)).toThrow(/already exists/);
  expect(existsSync(join(p.v3, 'events', `${spec.id}.jsonl`))).toBe(true);
  expect(existsSync(join(p.v2, 'state.sqlite'))).toBe(true);
}, 30_000);

it('reports a move whose directory sync failed as done but not confirmed durable, and does not move it back', () => {
  const p = withV2Home();
  const moved = migrateControllerHome(p.repo, p.root, {
    syncDirectory: () => {
      throw new Error('EIO: i/o error, fsync');
    },
  });
  expect(moved).toMatchObject({ from: p.v2, to: p.v3 });
  expect(moved.warning).toMatch(/but syncing .* failed \(EIO: i\/o error, fsync\).*Do not move it back/s);
  expect(existsSync(p.v2)).toBe(false);
  expect(existsSync(join(p.v3, 'events', `${spec.id}.jsonl`))).toBe(true);
  expect(existsSync(join(p.v3, '.apos.lock'))).toBe(false);
}, 30_000);

it('stops a journal already open on v3 at its next read or write once another process recreates the v2 home', () => {
  const p = withV2Home();
  migrateControllerHome(p.repo, p.root);
  const opened = ProjectJournal.open(p.repo, controllerHome(p.repo, p.root), newEvent);
  try {
    expect(opened.journal.getGoal(spec.id)?.status).toBe('draft');
    // A separate process (here plain Node, as an older build would) recreates the v2 home and records a Goal there.
    const other = spawnSync(
      process.execPath,
      [
        '-e',
        `const fs=require('fs'),path=require('path');const events=path.join(process.argv[1],'events');fs.mkdirSync(events,{recursive:true});fs.writeFileSync(path.join(events,'GOAL-009.jsonl'),'{}\\n')`,
        p.v2,
      ],
      { encoding: 'utf8' },
    );
    expect(other.status, other.stderr).toBe(0);
    const conflict = /both .*v2-.* and .*v3-/s;
    expect(() => opened.journal.getGoal(spec.id)).toThrow(conflict);
    expect(() => opened.journal.listGoals()).toThrow(conflict);
    expect(() => opened.journal.events(spec.id)).toThrow(conflict);
    expect(() => opened.journal.append(newEvent(spec.id, 'human-notified', { note: 'x' }))).toThrow(conflict);
    // The check a Git merge runs first refuses too, so no merge starts from the diverged state.
    expect(() => opened.journal.assertWritable(spec.id)).toThrow(conflict);
    // The project-level readers (setup history, probes, approvals) refuse as well.
    expect(() => opened.journal.projectEvents()).toThrow(conflict);
    expect(() => opened.journal.setupHistory()).toThrow(conflict);
    expect(
      readFileSync(join(p.v3, 'events', `${spec.id}.jsonl`), 'utf8')
        .trim()
        .split('\n'),
    ).toHaveLength(1);
  } finally {
    opened.close();
  }
}, 30_000);

it('reports a pre-v2 home as legacy, not current, and refuses to migrate around it', () => {
  const repo = temp('apos-home-repo-');
  execFileSync('git', ['init', '-q', repo]);
  const root = temp('apos-home-root-');
  const name = basename(repo)
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '_');
  const legacy = join(
    root,
    'projects',
    `${name}-${createHash('sha256').update(repo.toLowerCase()).digest('hex').slice(0, 12)}`,
  );
  mkdirSync(join(legacy, 'events'), { recursive: true });
  expect(() => controllerHome(repo, root)).toThrow(/Possible legacy controller state/);
  expect(homeStatus(repo, root)).toMatchObject({ state: 'legacy', legacy: [legacy] });
  expect(() => migrateControllerHome(repo, root)).toThrow(/Pre-v2 controller state exists/);
  expect(existsSync(join(legacy, 'events'))).toBe(true);
}, 30_000);

it('reports a move whose lock release failed as done, with how to clear the lock, and does not move it back', () => {
  const p = withV2Home();
  const moved = migrateControllerHome(p.repo, p.root, {
    release: () => {
      throw new Error('EACCES: permission denied, unlink');
    },
    syncDirectory: () => {
      throw new Error('EIO: i/o error, fsync');
    },
  });
  expect(moved).toMatchObject({ from: p.v2, to: p.v3 });
  expect(moved.warning).toMatch(
    /^Moved .* but releasing the lock .*\.apos\.lock failed \(EACCES: permission denied, unlink\).*not running; and syncing .* failed \(EIO: i\/o error, fsync\).*Do not move it back\.$/s,
  );
  expect(existsSync(p.v2)).toBe(false);
  expect(existsSync(join(p.v3, 'events', `${spec.id}.jsonl`))).toBe(true);
  // The lock stays (this process owns it); once the owner has exited it is reclaimed as any dead lock.
  expect(existsSync(join(p.v3, '.apos.lock'))).toBe(true);
}, 30_000);

it('fails closed when a home cannot be checked: a permission error is not taken for an absent home', ctx => {
  if (process.platform === 'win32' || process.getuid?.() === 0) return ctx.skip();
  const p = withV2Home();
  const projects = dirname(p.v2);
  chmodSync(projects, 0o000);
  try {
    expect(() => homeStatus(p.repo, p.root)).toThrow(/Cannot verify|EACCES/);
    expect(() => migrateControllerHome(p.repo, p.root)).toThrow(/Cannot verify|EACCES/);
    expect(() => controllerHome(p.repo, p.root)).toThrow(/EACCES/);
  } finally {
    chmodSync(projects, 0o755);
  }
  expect(existsSync(p.v2)).toBe(true);
}, 30_000);

it('moves a home whose SQLite index is open in WAL mode, with the -wal file really present (Linux)', ctx => {
  if (process.platform === 'win32') return ctx.skip(); // Windows refuses to rename a folder with an open file: CI only.
  const p = withV2Home();
  const open = ProjectJournal.open(p.repo, p.v2, newEvent);
  try {
    open.journal.append(newEvent(spec.id, 'human-notified', { note: 'written through an open WAL connection' }));
    expect(existsSync(join(p.v2, 'state.sqlite-wal'))).toBe(true);
    migrateControllerHome(p.repo, p.root);
    expect(existsSync(join(p.v3, 'state.sqlite-wal'))).toBe(true);
  } finally {
    open.close();
  }
  const reopened = ProjectJournal.open(p.repo, controllerHome(p.repo, p.root), newEvent);
  try {
    expect(reopened.journal.events(spec.id).at(-1)?.data).toEqual({ note: 'written through an open WAL connection' });
  } finally {
    reopened.close();
  }
}, 30_000);

it('reads a gate log recorded inside the v2 home from the same place in v3, and leaves other references alone', () => {
  const root = temp('apos-ref-root-');
  const v3 = join(root, 'projects', 'v3-repo-abc');
  const v2 = join(root, 'projects', 'v2-repo-abc');
  expect(relocatedRef(join(v2, 'artifacts', 'GOAL-001', 'g', 'a.log'), v3)).toBe(
    join(v3, 'artifacts', 'GOAL-001', 'g', 'a.log'),
  );
  const elsewhere = join(root, 'external-artifacts', 'a.log');
  expect(relocatedRef(elsewhere, v3)).toBe(elsewhere);
  expect(relocatedRef(join(v2, '..', 'v2-other', 'a.log'), v3)).toBe(join(v2, '..', 'v2-other', 'a.log'));
  expect(relocatedRef(join(v2, 'artifacts', 'a.log'), join(root, 'projects', 'custom-home'))).toBe(
    join(v2, 'artifacts', 'a.log'),
  );
}, 30_000);

it('refuses on a reappeared v2 home before rebuilding: the v3 log (torn tail included) and its index stay byte-for-byte', () => {
  const p = withV2Home();
  migrateControllerHome(p.repo, p.root);
  const log = join(p.v3, 'events', `${spec.id}.jsonl`);
  const indexed = () => {
    const store = SqliteStore.open(join(p.v3, 'state.sqlite'));
    try {
      return store.eventIds(spec.id);
    } finally {
      store.close();
    }
  };
  const opened = ProjectJournal.open(p.repo, controllerHome(p.repo, p.root), newEvent);
  try {
    expect(opened.journal.getGoal(spec.id)?.status).toBe('draft');
    const index = indexed();
    // Another process: an older build recreates v2, and the v3 log changes (a torn tail a rebuild would truncate).
    mkdirSync(join(p.v2, 'events'), { recursive: true });
    writeFileSync(log, `${readFileSync(log, 'utf8')}{"event":{"id":"half`);
    const bytes = readFileSync(log);
    expect(() => opened.journal.getGoal(spec.id)).toThrow(/both .*v2-.* and .*v3-/s);
    expect(() => opened.journal.append(newEvent(spec.id, 'human-notified', { note: 'x' }))).toThrow(/both/);
    expect(readFileSync(log).equals(bytes)).toBe(true);
    expect(indexed()).toEqual(index);
  } finally {
    opened.close();
  }
  // Opening the v3 home directly refuses the same way, before the open-time rebuild touches anything.
  const bytes = readFileSync(log);
  expect(() => ProjectJournal.open(p.repo, p.v3, newEvent)).toThrow(/both .*v2-.* and .*v3-/s);
  expect(readFileSync(log).equals(bytes)).toBe(true);
}, 30_000);

it('refuses when an empty v3 folder appears after the check but before the move, leaving both untouched', ctx => {
  if (process.platform === 'win32') return ctx.skip(); // POSIX claims the name; Windows uses rename instead.
  const p = withV2Home();
  // Another process creates the target in the window: the exclusive claim of the name fails instead of replacing it.
  expect(() =>
    migrateControllerHome(p.repo, p.root, {
      claim: path => {
        mkdirSync(path);
        mkdirSync(path);
      },
    }),
  ).toThrow(/EEXIST|already exists/);
  expect(existsSync(join(p.v2, 'events', `${spec.id}.jsonl`))).toBe(true);
  expect(readdirSync(p.v3)).toEqual([]);
  expect(existsSync(join(p.v2, '.apos.lock'))).toBe(false);
}, 30_000);

it('on Windows refuses a target created immediately before rename, preserving both homes', ctx => {
  if (process.platform !== 'win32') return ctx.skip();
  const p = withV2Home();
  expect(() =>
    migrateControllerHome(p.repo, p.root, {
      rename: (from, to) => {
        mkdirSync(to);
        renameSync(from, to);
      },
    }),
  ).toThrow();
  expect(existsSync(join(p.v2, 'events', `${spec.id}.jsonl`))).toBe(true);
  expect(readdirSync(p.v3)).toEqual([]);
  expect(existsSync(join(p.v2, '.apos.lock'))).toBe(false);
}, 30_000);

it('refuses when something is written into the claimed v3 folder before the move, and keeps that content', ctx => {
  if (process.platform === 'win32') return ctx.skip(); // Windows renames into a missing target only: CI checks it.
  const p = withV2Home();
  expect(() =>
    migrateControllerHome(p.repo, p.root, {
      rename: (from, to) => {
        writeFileSync(join(to, 'written-meanwhile'), 'x');
        renameSync(from, to);
      },
    }),
  ).toThrow(/ENOTEMPTY|EEXIST/);
  expect(existsSync(join(p.v2, 'events', `${spec.id}.jsonl`))).toBe(true);
  expect(readFileSync(join(p.v3, 'written-meanwhile'), 'utf8')).toBe('x');
  expect(existsSync(join(p.v2, '.apos.lock'))).toBe(false);
}, 30_000);

it('refuses when another process swaps the empty claim for its own folder before the move, leaving that folder alone', ctx => {
  if (process.platform === 'win32') return ctx.skip(); // no claim on Windows: the rename itself refuses an existing target
  const p = withV2Home();
  expect(() =>
    migrateControllerHome(p.repo, p.root, {
      afterClaim: path => {
        // A process ignoring the lock removes the claim and creates its own empty folder under the same name.
        rmSync(path, { recursive: true });
        mkdirSync(path);
      },
    }),
  ).toThrow(/replaced by another process after APOS claimed it/);
  expect(existsSync(join(p.v2, 'events', `${spec.id}.jsonl`))).toBe(true);
  expect(existsSync(p.v3)).toBe(true);
  expect(readdirSync(p.v3)).toEqual([]);
  expect(existsSync(join(p.v2, '.apos.lock'))).toBe(false);
}, 30_000);

it('limit, pinned: a swap inside the instant between the last check and the rename itself is not detected', ctx => {
  if (process.platform === 'win32') return ctx.skip();
  const p = withV2Home();
  // Node has no rename-if-absent: an empty folder another process puts there at that instant is replaced (it held
  // nothing, so no data is lost, but its creator's intent is). Documented, not promised away.
  expect(
    migrateControllerHome(p.repo, p.root, {
      rename: (from, to) => {
        rmSync(to, { recursive: true });
        mkdirSync(to);
        renameSync(from, to);
      },
    }),
  ).toMatchObject({ from: p.v2, to: p.v3 });
  expect(existsSync(join(p.v3, 'events', `${spec.id}.jsonl`))).toBe(true);
}, 30_000);

it('stops an open v3 journal, and the read-only views given the repo, when an older build creates a pre-v2 home', () => {
  const p = withV2Home();
  migrateControllerHome(p.repo, p.root);
  const opened = ProjectJournal.open(p.repo, controllerHome(p.repo, p.root), newEvent);
  try {
    expect(opened.journal.getGoal(spec.id)?.status).toBe('draft');
    // A build from before #103 names its home from the case-folded repo path, without a version prefix.
    const name = basename(p.repo)
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '_');
    const hash = createHash('sha256').update(p.repo.toLowerCase()).digest('hex').slice(0, 12);
    const legacy = join(p.root, 'projects', `${name}-${hash}`);
    mkdirSync(join(legacy, 'events'), { recursive: true });
    const conflict = `Controller state exists in both ${legacy} and ${p.v3}`;
    expect(() => opened.journal.getGoal(spec.id)).toThrow(conflict);
    expect(() => opened.journal.append(newEvent(spec.id, 'human-notified', { note: 'x' }))).toThrow(conflict);
    expect(new ReadOnlyJournal(p.v3, p.repo).conflict).toContain(conflict);
    expect(route(p.v3, new URL(`http://127.0.0.1/api/goals/${spec.id}`), p.repo).status).toBe(409);
    // Limit, pinned: without the repo path a reader cannot name a pre-v2 home, so it does not see it.
    expect(new ReadOnlyJournal(p.v3).conflict).toBeUndefined();
  } finally {
    opened.close();
  }
}, 30_000);
