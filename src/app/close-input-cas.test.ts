import { afterEach, expect, it } from 'vitest';
import { lockedProject, cleanProjects } from './test-lock.test-support.js';
import { ProjectJournal } from '../store/journal.js';
import { newEvent } from './events.js';
import { recordCloseGate } from './close-gate.js';
import { GitCommitInspector } from './integration.js';
import { EventLog } from '../store/event-log.js';
import { gateReport } from '../domain/fixtures.test-support.js';

afterEach(cleanProjects);
it('rejects a stale close report after Goal input changes while close gate runs', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  expect((await p.submit(commit)).result).toBe('green');
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  const before = p.state();
  try {
    const assurance = {
      layerChecks: () => {
        other.journal.append(
          newEvent(p.goalId, 'appetite-set', {
            appetite: { ...before.appetite!, maxWallMinutes: before.appetite!.maxWallMinutes + 1 },
            reason: 'fixture',
          }),
        );
        return { layers: { runs: [] }, checks: [] };
      },
    };
    expect(() =>
      recordCloseGate(p.journal, p.goalId, p.dir, {
        assurance,
        inspector: new GitCommitInspector(),
        shell: 'fixture',
        artifactRoot: p.artifacts,
        now: () => new Date().toISOString(),
      }),
    ).toThrow(
      `Goal history changed while the close-stage gate was running for ${p.goalId}; the close-stage report was not recorded. Check the Goal with apos goal show ${p.goalId}, then rerun apos outcome close ${p.goalId} with the options the intended decision needs (include --merge-to <branch> only if a merge is intended)`,
    );
    expect(p.state().appetite?.maxWallMinutes).toBe(before.appetite!.maxWallMinutes + 1);
    expect(p.state().closeGate).toBeUndefined();
  } finally {
    other.close();
  }
}, 120_000);

it('replays a historical close report without applying the append-time check', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  expect((await p.submit(commit)).result).toBe('green');
  const event = newEvent(p.goalId, 'close-gate-recorded', {
    ...gateReport(commit, 'green', p.state().spec),
    phase: 'close',
    expectedGoalEventsDigest: 'fixture-stale',
  });
  expect(() => p.journal.append(event)).toThrow(/history changed.*gate/i);
  p.close();
  new EventLog(p.home).append(event);
  const reopened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.closeGate?.gateId).toBe('GATE-test');
  } finally {
    reopened.close();
  }
}, 120_000);
