import { afterEach, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import { ProjectJournal } from '../store/journal.js';
import { newEvent } from '../app/events.js';
import { loadPinnedSetup } from '../app/pinned-setup.js';
import { auditHistorical } from '../app/historical-audit.js';
import { yamlCodec } from '../domain/setup-codec.js';
import { closedThenLocked, makeShallow, packageGate, returns, snapshot } from './historical-lock.test-support.js';

const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('does not record a gate or usage when the required ancestor is missing', async () => {
  const { p } = await closedThenLocked(dirs);
  const commit = p.commit({ 'src/two.cjs': returns(4) }, 'candidate');
  makeShallow(p, 1);
  const before = snapshot(p);
  const result = await packageGate(p, 'GOAL-2', commit);
  expect(result.code).not.toBe(0);
  expect(result.violations).toEqual([expect.objectContaining({ kind: 'shallow' })]);
  expect(snapshot(p)).toEqual(before);
  expect(await p.status('GOAL-2')).toBe('executing');
}, 300_000);

it('rejects an altered HEAD setup when the approved setup commit is missing', async () => {
  const { p, one } = await closedThenLocked(dirs);
  p.commit({ 'src/two.cjs': returns(4) }, 'candidate');
  const depth = Number(p.git('rev-list', '--count', `${one.lock}..HEAD`)) + 1;
  makeShallow(p, depth);
  const setup = JSON.parse(p.read('.apos/project.yaml')) as { parts: { app: { needsHuman: string[] } } };
  setup.parts.app.needsHuman.push('new-sensitive-path');
  const changed = p.commit({ '.apos/project.yaml': JSON.stringify(setup) }, 'alter setup');
  const result = await p.invoke('package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', changed);
  expect(result.code).not.toBe(0);
  expect(result.text).toMatch(/approved setup|does not match|no longer matches/i);
  expect(await p.status('GOAL-2')).toBe('executing');
}, 300_000);

it('does not fall back to HEAD when the approved commit exists but lacks the setup file', async () => {
  const { p, one } = await closedThenLocked(dirs);
  const original = p.read('.apos/project.yaml');
  const without = p.commit({ '.apos/project.yaml': null }, 'omit setup');
  p.commit({ '.apos/project.yaml': original }, 'restore setup');
  const depth = Number(p.git('rev-list', '--count', `${one.lock}..HEAD`)) + 1;
  makeShallow(p, depth);
  const opened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    const history = opened.journal.setupHistory();
    const altered = { ...history, approvals: history.approvals.map(item => ({ ...item, commit: without })) };
    expect(() => loadPinnedSetup(p.dir, altered, 1, yamlCodec)).toThrow(/does not exist at commit/);
    const events = opened.journal.projectEvents().map(event => ({
      ...event,
      data: { ...(typeof event.data === 'object' && event.data !== null ? event.data : {}), commit: without },
    }));
    expect(() => auditHistorical(p.dir, opened.journal, events, p.head(), yamlCodec)).toThrow(/Missing approved setup/);
  } finally {
    opened.close();
  }
}, 300_000);
