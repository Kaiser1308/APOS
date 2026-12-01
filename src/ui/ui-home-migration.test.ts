import { afterEach, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { route, verifiedLog } from './server.js';
import { controllerHome, previousControllerHome } from '../store/event-log.js';
import { migrateControllerHome } from '../store/home-migration.js';
import { ProjectJournal } from '../store/journal.js';
import { newEvent } from '../app/events.js';
import { approval, DELIVERY, proposal, soloGreen, sourceText, spec } from '../domain/fixtures.test-support.js';
import type { GateReport } from '../domain/gate.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const temp = (prefix: string) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)));
  dirs.push(dir);
  return dir;
};
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * A Goal recorded by a v2-era build: its gate report points at logs by absolute path. `refs(v2)` gives each run's
 * logRef; the log files are written where they point. Then the home is migrated, and the UI route is read on v3.
 */
function migratedWithLogs(refs: (v2: string) => { ref: string; content: string }[]) {
  const repo = temp('apos-ui-mig-repo-');
  execFileSync('git', ['init', '-q', repo]);
  const root = temp('apos-ui-mig-root-');
  const v2 = previousControllerHome(repo, root);
  const logs = refs(v2);
  const opened = ProjectJournal.open(repo, v2, newEvent);
  try {
    opened.journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
    opened.journal.append(newEvent(spec.id, 'goal-approved', approval));
    opened.journal.append(newEvent(spec.id, 'goal-selected'));
    opened.journal.append(newEvent(spec.id, 'proposal-drafted', proposal));
    opened.journal.append(newEvent(spec.id, 'proposal-approved'));
    for (const item of soloGreen(DELIVERY)) {
      if (item.type !== 'package-gate-recorded') {
        opened.journal.append(newEvent(spec.id, item.type, item.data));
        continue;
      }
      const data = item.data as { packageId: string; report: GateReport };
      const delivery = logs.map(log => ({
        commit: DELIVERY,
        exitCode: 0,
        timedOut: false,
        logRef: log.ref,
        logSha256: sha(log.content),
        failures: [],
      }));
      const checks = data.report.checks.map((check, index) => (index === 0 ? { ...check, delivery } : check));
      opened.journal.append(newEvent(spec.id, item.type, { ...data, report: { ...data.report, checks } }));
    }
  } finally {
    opened.close();
  }
  for (const log of logs) {
    mkdirSync(join(log.ref, '..'), { recursive: true });
    writeFileSync(log.ref, log.content);
  }
  migrateControllerHome(repo, root);
  const v3 = controllerHome(repo, root);
  const get = (digest: string) => route(v3, new URL(`http://127.0.0.1/api/goals/${spec.id}/gate-log/${digest}`));
  return { repo, root, v2, v3, logs, get };
}

it('serves a gate log recorded inside the v2 home from v3 after the move, when its digest still matches', () => {
  const p = migratedWithLogs(v2 => [
    { ref: join(v2, 'artifacts', spec.id, 'GATE-1', 'check-delivery-1.log'), content: '$ npm test\nok\n' },
  ]);
  const reply = p.get(sha('$ npm test\nok\n'));
  expect(reply.status).toBe(200);
  expect(reply.body).toBe('$ npm test\nok\n');
}, 60_000);

it('refuses a moved gate log whose content no longer matches the recorded digest', () => {
  const p = migratedWithLogs(v2 => [
    { ref: join(v2, 'artifacts', spec.id, 'GATE-1', 'check-delivery-1.log'), content: 'original\n' },
  ]);
  writeFileSync(join(p.v3, 'artifacts', spec.id, 'GATE-1', 'check-delivery-1.log'), 'edited\n');
  expect(p.get(sha('original\n')).status).toBe(409);
}, 60_000);

it('does not remap a reference outside the old home, nor one that climbs out of it', () => {
  const outside = temp('apos-ui-mig-outside-');
  const p = migratedWithLogs(v2 => [
    { ref: join(outside, 'elsewhere.log'), content: 'outside\n' },
    { ref: join(v2, 'artifacts', spec.id, '..', '..', '..', 'escape.log'), content: 'escape\n' },
  ]);
  // The UI only serves logs inside this project's artifact folder: neither is served after the move.
  expect(p.get(sha('outside\n')).status).toBe(404);
  expect(p.get(sha('escape\n')).status).toBe(404);
}, 60_000);

it('refuses a moved log path that is now a symlink to other content', ctx => {
  const p = migratedWithLogs(v2 => [
    { ref: join(v2, 'artifacts', spec.id, 'GATE-1', 'check-delivery-1.log'), content: 'recorded\n' },
  ]);
  const moved = join(p.v3, 'artifacts', spec.id, 'GATE-1', 'check-delivery-1.log');
  const other = join(temp('apos-ui-mig-other-'), 'other.log');
  writeFileSync(other, 'something else\n');
  rmSync(moved);
  try {
    symlinkSync(other, moved);
  } catch (error) {
    // Windows without the symlink privilege cannot build the fixture: skipped, not claimed.
    if ((error as NodeJS.ErrnoException).code === 'EPERM') return ctx.skip();
    throw error;
  }
  expect(p.get(sha('recorded\n')).status).toBe(409);
}, 60_000);

it('hashes and serves the same bytes: the log is read once', () => {
  let reads = 0;
  const reader = () => {
    reads += 1;
    return Buffer.from(reads === 1 ? 'recorded\n' : 'swapped after the check\n');
  };
  const reply = verifiedLog('/any/path.log', sha('recorded\n'), reader);
  expect(reply.status).toBe(200);
  expect(reply.body).toBe('recorded\n');
  expect(reads).toBe(1);
  expect(verifiedLog('/any/path.log', sha('recorded\n'), () => Buffer.from('other\n')).status).toBe(409);
});
