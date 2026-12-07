import { describe, expect, it } from 'vitest';
import { approval, BASE, DELIVERY, gateReport, proposal, spec } from './fixtures.test-support.js';
import { applyEvent, isWritableEventType, type GoalEvent, type GoalState } from './transitions.js';
import { summarizeGate, type CheckResult, type CheckStatus } from './gate.js';
import type { TestLock } from './test-lock.js';

const event = (type: GoalEvent['type'], data?: unknown): GoalEvent => ({
  id: `EV-${type}`,
  goalId: spec.id,
  type,
  data,
  at: '2026-11-07T00:00:00.000Z',
});
const prefix = [
  event('goal-drafted', spec),
  event('goal-approved', approval),
  event('goal-selected'),
  event('proposal-drafted', { ...proposal, baseCommit: BASE }),
  event('proposal-approved'),
];
const replay = (events: GoalEvent[]) => events.reduce<GoalState | undefined>(applyEvent, undefined)!;
const submit = event('package-submitted', {
  packageId: 'WP-MAIN',
  version: 1,
  commit: DELIVERY,
  base: BASE,
  by: 'lead',
});
const gate = event('package-gate-recorded', { packageId: 'WP-MAIN', report: gateReport() });
const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));

describe('state-machine boundary invariants', () => {
  it.each([
    [0, submit, 'Goal does not exist'],
    [1, event('goal-selected'), 'Goal must be approved'],
    [2, event('proposal-drafted', proposal), 'Select approved Goal first'],
    [3, event('proposal-approved'), 'Current proposal required'],
    [4, submit, 'Executing Goal required to submit a package'],
    [5, gate, 'Package gate must be for the submitted commit and attempt'],
    [5, event('verified'), 'The Solo package must be green'],
    [5, event('outcome-accepted'), 'Technical verification required'],
  ] as const)('rejects invalid ordering after prefix %i: %j', (length, next, error) => {
    const state = replay(prefix.slice(0, length));
    const before = state && structuredClone(state);
    expect(() => applyEvent(state, next)).toThrow(error);
    expect(state).toEqual(before);
  });

  it.each(['green', 'red', 'unverifiable', 'needs-human', 'pending'] as const)(
    'records %s atomically and replays through JSON at every boundary',
    result => {
      const events = [
        ...prefix,
        submit,
        event('package-gate-recorded', {
          packageId: 'WP-MAIN',
          report: gateReport(DELIVERY, result),
        }),
      ];
      const state = replay(events);
      expect(state.status).toBe(result === 'green' ? 'verified' : 'executing');
      expect(state.packages?.['WP-MAIN']).toMatchObject({
        status: result === 'green' ? 'green' : result === 'red' ? 'red' : 'needs-human',
        attempts: result === 'red' ? 1 : 0,
      });
      expect(state.verifiedCommit).toBe(result === 'green' ? DELIVERY : undefined);
      for (let n = 1; n <= events.length; n++) {
        const restored = json(replay(events.slice(0, n)));
        expect(json(events.slice(n).reduce(applyEvent, restored))).toEqual(json(state));
      }
      expect(replay(json(events))).toEqual(state);
    },
  );

  it.each(['closed', 'stopped'] as const)('keeps %s terminal while allowing milestone publication', status => {
    const state = replay([
      ...prefix,
      submit,
      gate,
      event(status === 'closed' ? 'outcome-accepted' : 'outcome-stopped'),
    ]);
    for (const next of [submit, gate, event('goal-revised', { ...spec, version: 2 }), event('unblocked')])
      expect(() => applyEvent(state, next)).toThrow('Goal is terminal');
    expect(applyEvent(state, event('documents-published', { commit: DELIVERY, files: {} })).status).toBe(status);
  });

  it('retains old proposal approval and submission payloads and ignores future events on replay', () => {
    const state = replay([...json(prefix), json(submit), json(gate)]);
    expect(state.status).toBe('verified'); // no testing flag or submissionId in these old payloads
    const future = { ...event('decision-logged'), type: 'future-event' } as GoalEvent;
    expect(isWritableEventType(future.type)).toBe(false);
    expect(applyEvent(state, future)).toBe(state);
    const archived = applyEvent(state, event('lead-dispatch-intended'));
    expect(applyEvent(archived, submit)).toBe(archived);
    expect(applyEvent(archived, event('outcome-accepted'))).toMatchObject({
      status: 'legacy',
      legacyOutcome: 'closed',
    });
  });

  it.each(['goal-revised', 'outcome-revised'] as const)('%s invalidates prior execution evidence', type => {
    const verified = replay([...prefix, submit, gate]);
    const state = applyEvent(
      {
        ...verified,
        setupVersion: 3,
        manualConfirmations: [
          {
            checkId: 'CHK-1',
            deliveryCommit: DELIVERY,
            by: 'human',
            note: 'checked',
          },
        ],
      },
      event(type, type === 'goal-revised' ? { ...spec, version: 2 } : undefined),
    );
    expect(state).toMatchObject({
      status: 'draft',
      selected: false,
      packages: {},
      evidence: [],
      reviews: [],
      appetite: approval.appetite,
    });
    for (const key of [
      'gate',
      'verifiedCommit',
      'proposal',
      'proposalApprovedVersion',
      'setupVersion',
      'testLock',
    ] as const)
      expect(state[key]).toBeUndefined();
    expect(state.manualConfirmations ?? []).toEqual([]);
    expect(() => applyEvent(state, gate)).toThrow('Executing Goal required');
  });
});

describe('gate outcome monotonicity', () => {
  // Increasing severity: adding a check may preserve or worsen the outcome, never improve it.
  const statuses: CheckStatus[] = ['pass', 'manual-pending', 'needs-human', 'unverifiable', 'fail'];
  const outcomes = ['green', 'pending', 'needs-human', 'unverifiable', 'red'];
  const check = (status: CheckStatus): CheckResult => ({
    checkId: status,
    status,
    reason: 'invariant',
    base: [],
    delivery: [],
    newFailures: [],
  });
  it('exhausts every sequence up to length four, including empty, duplicate and reordered checks', () => {
    const visit = (checks: CheckResult[], severity: number) => {
      expect(summarizeGate(checks)).toBe(outcomes[severity]);
      expect(summarizeGate([...checks].reverse())).toBe(outcomes[severity]);
      if (checks.length === 4) return;
      statuses.forEach((status, index) => visit([...checks, check(status)], Math.max(severity, index)));
    };
    visit([], 0);
  });
});

describe('revision lifecycle', () => {
  const lock: TestLock = { commit: BASE, files: {}, asserts: {}, map: [], by: 'tester' };
  it('locks old payloads without infra, rejects stale revisions, and invalidates deliveries on replacement', () => {
    const testing = replay([...prefix.slice(0, -1), event('proposal-approved', { testing: true })]);
    expect(() => applyEvent(testing, event('tests-locked', { ...lock, revisionOf: BASE }))).toThrow('first lock');
    let state = applyEvent(testing, event('tests-locked', json(lock)));
    expect(state.status).toBe('executing');
    expect(state.testLock?.infra).toBeUndefined();
    state = applyEvent(
      state,
      event('tests-revision-pending', {
        commit: DELIVERY,
        reason: 'clarify',
        problems: ['weakened assertion'],
        by: 'tester',
      }),
    );
    const revision = { ...lock, commit: DELIVERY, revisionOf: BASE, reason: 'clarify' };
    expect(() => applyEvent(state, event('tests-locked', { ...revision, revisionOf: 'c'.repeat(40) }))).toThrow(
      'A revision must name the lock it replaces',
    );
    const prior = { ...state, gate: gateReport(), integration: { commitRef: DELIVERY } };
    const revised = applyEvent(prior, event('tests-locked', revision));
    expect(revised).toMatchObject({
      testRevisions: 1,
      testLock: revision,
      packages: { 'WP-MAIN': { status: 'pending', attempts: 0 } },
    });
    expect(revised.pendingRevision).toBeUndefined();
    expect(revised.gate).toBeUndefined();
    expect(revised.integration).toBeUndefined();
    expect(() => applyEvent(revised, event('tests-locked', revision))).toThrow('lock it replaces');
    expect(json(applyEvent(json(prior), json(event('tests-locked', revision))))).toEqual(json(revised));
  });

  it.each([2, 3, 5])('invalidates a dependency chain of length %i without clearing an unrelated delivery', length => {
    const solo = replay(prefix);
    const template = solo.packages!['WP-MAIN'].spec;
    const packages = Object.fromEntries(
      Array.from({ length: length + 1 }, (_, i) => {
        const id = `WP-${i}`;
        return [
          id,
          {
            spec: { ...template, id, dependencies: i > 0 && i < length ? [`WP-${i - 1}`] : [] },
            status: 'green' as const,
            attempts: i + 1,
            gate: gateReport(),
            submission: { commit: DELIVERY, base: BASE, by: 'worker' },
          },
        ];
      }),
    );
    const state: GoalState = {
      ...solo,
      proposal: { ...solo.proposal!, mode: 'multi-wp' },
      packages,
      gate: gateReport(),
      integration: { commitRef: DELIVERY },
      evidence: ['old evidence'],
    };
    const next = event('package-revised', {
      spec: { ...packages['WP-0'].spec, version: 2 },
      reason: 'clarify contract',
    });
    const revised = applyEvent(state, next);
    for (let i = 0; i < length; i++) {
      expect(revised.packages?.[`WP-${i}`]).toEqual({
        spec: i === 0 ? { ...packages['WP-0'].spec, version: 2 } : packages[`WP-${i}`].spec,
        status: 'pending',
        attempts: i === 0 ? 0 : i + 1,
      });
    }
    expect(revised.packages?.[`WP-${length}`]).toBe(packages[`WP-${length}`]);
    expect(revised.gate).toBeUndefined();
    expect(revised.integration).toBeUndefined();
    expect(revised.evidence).toEqual([]);
    expect(state.packages?.['WP-0'].status).toBe('green');
    expect(json(applyEvent(json(state), json(next)))).toEqual(json(revised));
  });
});
