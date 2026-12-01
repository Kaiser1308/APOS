import { afterEach, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../cli.js';
import { initProject } from '../app/init-project.js';
import { controllerHome, previousControllerHome } from '../store/event-log.js';
import { ReadOnlyJournal } from '../store/readonly-journal.js';
import { buildSnapshot } from '../ui/read-model.js';
import { ProjectJournal } from '../store/journal.js';
import { newEvent } from '../app/events.js';
import { sourceText, spec } from '../domain/fixtures.test-support.js';

const dirs: string[] = [];
const saved = process.env.APOS_HOME;
afterEach(() => {
  process.exitCode = undefined;
  if (saved === undefined) delete process.env.APOS_HOME;
  else process.env.APOS_HOME = saved;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const temp = (prefix: string) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
};

it('home check reports a v2 home, goal commands refuse it, and home migrate needs the stopped-processes confirmation', async () => {
  const repo = temp('apos-home-cli-repo-');
  execFileSync('git', ['init', '-q', repo]);
  await initProject(repo);
  const root = temp('apos-home-cli-root-');
  process.env.APOS_HOME = root;
  const v2 = previousControllerHome(repo, root);
  const opened = ProjectJournal.open(repo, v2, newEvent);
  opened.journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
  opened.close();
  const out: string[] = [];
  const invoke = (...args: string[]) => runCli(['--repo', repo, ...args], { write: line => out.push(line) });
  await invoke('home', 'check');
  expect(out).toContain('state: needs-migration');
  expect(out).toContain(`Goal logs in previous: ${spec.id}.jsonl`);
  expect(out.some(line => line.includes('apos home migrate --processes-stopped'))).toBe(true);
  expect(process.exitCode).toBe(1);
  process.exitCode = undefined;
  await expect(invoke('goal', 'list')).rejects.toThrow(/apos home migrate/);
  await expect(invoke('home', 'migrate')).rejects.toThrow(/--processes-stopped/);
  expect(existsSync(v2)).toBe(true);
  out.length = 0;
  await invoke('home', 'migrate', '--processes-stopped');
  expect(out[0]).toMatch(/^Moved .*v2-.* to .*v3-/);
  expect(existsSync(v2)).toBe(false);
  out.length = 0;
  await invoke('goal', 'list');
  expect(out.some(line => line.startsWith(`${spec.id}\tdraft\t`))).toBe(true);
  out.length = 0;
  await invoke('home', 'check');
  expect(out).toContain('state: current');
}, 60_000);

it('flags the whole project when an empty v3 home sits next to a recreated v2 home that holds Goals', async () => {
  const repo = temp('apos-home-cli-repo-');
  execFileSync('git', ['init', '-q', repo]);
  await initProject(repo);
  const root = temp('apos-home-cli-root-');
  process.env.APOS_HOME = root;
  // A v3 home with no Goal yet, and the reader starts before the older build writes.
  const v3 = controllerHome(repo, root);
  ProjectJournal.open(repo, v3, newEvent).close();
  const out: string[] = [];
  const invoke = (...args: string[]) => runCli(['--repo', repo, ...args], { write: line => out.push(line) });
  // An inbox wait starts on the v3 home; only then does the older build write a Goal into a recreated v2 home.
  const waiting = invoke('inbox', '--wait', '--timeout', '30s', '--json');
  const v2 = previousControllerHome(repo, root);
  const old = ProjectJournal.open(repo, v2, newEvent);
  old.journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
  old.close();
  await waiting;
  const waited = JSON.parse(out.at(-1)!) as { timeout?: boolean; assuranceLimitations: string[] };
  expect(waited.timeout).toBeUndefined();
  expect(waited.assuranceLimitations).toContainEqual(expect.stringMatching(/both .*v2-/s));
  expect(process.exitCode).toBe(3);
  process.exitCode = undefined;
  // A reader that resolved the v3 home earlier (the UI server) reports the conflict at project level, with no Goal in v3.
  const reader = new ReadOnlyJournal(v3);
  expect(reader.failures.size).toBe(0);
  expect(reader.conflict).toMatch(/both .*v2-.* and .*v3-/s);
  const snapshot = buildSnapshot(reader);
  expect(snapshot.incomplete?.[0]).toMatch(/both .*v2-/s);
  expect(snapshot.plan).toBeUndefined();
  // Commands started now refuse before reading: resolving the home already sees both.
  await expect(invoke('inbox', '--json')).rejects.toThrow(/both .*v2-/s);
  await expect(invoke('inbox')).rejects.toThrow(/both .*v2-/s);
}, 60_000);
