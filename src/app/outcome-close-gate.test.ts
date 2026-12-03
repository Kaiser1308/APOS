import { closeBindingFixture } from './close-binding.test-support.js';
import { afterEach, expect, it } from 'vitest';
import { lockedProject, cleanProjects } from './test-lock.test-support.js';
import { ProjectJournal } from '../store/journal.js';
import { EventLog } from '../store/event-log.js';
import { newEvent } from './events.js';
import { recordCloseGate } from './close-gate.js';
import { GitCommitInspector } from './integration.js';
import { VerificationService } from './verification.js';
import { gateReport } from '../domain/fixtures.test-support.js';

afterEach(cleanProjects);

/** A verified Goal whose close-stage layers were recorded green, and a second journal writer on the same project. */
async function closedGreen() {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'implementation');
  expect((await p.submit(commit)).result).toBe('green');
  const report = recordCloseGate(p.journal, p.goalId, p.dir, {
    assurance: { layerChecks: () => ({ layers: { runs: [] }, checks: [] }) },
    inspector: new GitCommitInspector(),
    shell: 'fixture',
    artifactRoot: p.artifacts,
    now: () => new Date().toISOString(),
  });
  expect(report?.result).toBe('green');
  const redClose = () =>
    newEvent(p.goalId, 'close-gate-recorded', {
      ...gateReport(commit, 'red', p.state().spec),
      gateId: 'GATE-other',
      phase: 'close',
    });
  return { ...p, commit, redClose };
}

it('refuses outcome-accepted when another writer records a red close-stage gate after the green one', async () => {
  const p = await closedGreen();
  const binding = closeBindingFixture(p.journal, p.goalId);
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    other.journal.append(p.redClose());
  } finally {
    other.close();
  }
  expect(() => new VerificationService(p.journal).recordOutcome(p.goalId, 'close', undefined, binding)).toThrow(
    new RegExp(`close-stage layers are red on ${p.commit}.*before closing ${p.goalId}`),
  );
  expect(p.state().status).toBe('verified');
  expect(p.state().closeGate?.gateId).toBe('GATE-other');
}, 120_000);

it('still closes after another writer changes the appetite, which no close-stage check reads', async () => {
  const p = await closedGreen();
  const other = ProjectJournal.open(p.dir, p.home, newEvent);
  const appetite = p.state().appetite!;
  try {
    other.journal.append(
      newEvent(p.goalId, 'appetite-set', {
        appetite: { ...appetite, maxWallMinutes: appetite.maxWallMinutes + 1 },
        reason: 'fixture',
      }),
    );
  } finally {
    other.close();
  }
  new VerificationService(p.journal).recordOutcome(
    p.goalId,
    'close',
    undefined,
    closeBindingFixture(p.journal, p.goalId),
  );
  expect(p.state().status).toBe('closed');
}, 120_000);

it('replays a historical close accepted after a red close-stage gate without the append-time check', async () => {
  const p = await closedGreen();
  const red = p.redClose();
  const accepted = newEvent(p.goalId, 'outcome-accepted');
  p.journal.append(red);
  expect(() => p.journal.append(accepted)).toThrow(/close-stage layers are red/);
  p.close();
  new EventLog(p.home).append(accepted);
  const reopened = ProjectJournal.open(p.dir, p.home, newEvent);
  try {
    expect(reopened.journal.getGoal(p.goalId)?.status).toBe('closed');
  } finally {
    reopened.close();
  }
}, 120_000);

it('refuses a stale Human confirmation without a pre-confirmation binding after reopen and re-gating', async () => {
  const p = await closedGreen();
  const confirmation = { by: 'human' };
  const confirmedBinding = closeBindingFixture(p.journal, p.goalId);
  const { sourceDigest } = await import('../domain/gate.js');
  const head = sourceDigest(JSON.stringify(p.journal.events(p.goalId).map(event => event.id)));
  p.journal.append(
    newEvent(p.goalId, 'solo-execution-reopened', { confirmation: { by: 'human' }, expectedGoalEventsDigest: head }),
  );
  const delivery = p.commit;
  expect((await p.submit(delivery)).result).toBe('green');
  recordCloseGate(p.journal, p.goalId, p.dir, {
    assurance: { layerChecks: () => ({ layers: { runs: [] }, checks: [] }) },
    inspector: new GitCommitInspector(),
    shell: 'fixture',
    artifactRoot: p.artifacts,
    now: () => new Date().toISOString(),
  });
  const before = p.journal.events(p.goalId);
  expect(() => new VerificationService(p.journal).recordOutcome(p.goalId, 'close', confirmation)).toThrow(/binding/i);
  expect(() =>
    new VerificationService(p.journal).recordOutcome(p.goalId, 'close', confirmation, confirmedBinding),
  ).toThrow(/changed|stale/i);
  expect(p.state().status).toBe('verified');
  expect(p.journal.events(p.goalId)).toEqual(before);
}, 120_000);
