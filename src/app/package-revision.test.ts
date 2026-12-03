import { afterEach, describe, expect, it } from 'vitest';
import { cleanRevisionProjects, revisionProject } from './package-revision.test-support.js';
import { VerificationService } from './verification.js';
import { IntegrationService } from './integration.js';
import { EventLog } from '../store/event-log.js';
import { ProjectJournal } from '../store/journal.js';
import { newEvent } from './events.js';

afterEach(cleanRevisionProjects);

describe('package revision check coverage', () => {
  it.each(['omitted', 'empty', 'replacement'] as const)(
    'refuses a green package revision that silently drops X (%s checkIds)',
    async kind => {
      const p = revisionProject();
      expect((await p.submit('WP-A')).result).toBe('green');
      expect(p.state().packages!['WP-A'].gate!.checks.map(check => check.checkId)).toEqual(['CHK-1']);
      const before = p.journal.events(p.goal.id);
      const acceptance = p.first.acceptance.map(criterion => ({
        ...criterion,
        checkIds: kind === 'omitted' ? undefined : kind === 'empty' ? [] : ['CHK-2'],
      }));
      expect(() => p.packages.revise(p.goal.id, { ...p.first, version: 2, acceptance }, 'better HOW')).toThrow(
        /cannot remove.*CHK-1/i,
      );
      expect(p.journal.events(p.goal.id)).toEqual(before);
      // The refusal leaves the contract intact: a broken X still makes the next gate red.
      const broken = p.commit("process.exit(process.argv[2] === 'X' ? 1 : 0);");
      const report = p.gate.runPackage(p.goal.id, 'WP-A', p.root, broken, p.base);
      expect(report.result).toBe('red');
      expect(report.checks).toContainEqual(expect.objectContaining({ checkId: 'CHK-1', status: 'fail' }));
    },
  );

  it('refuses removal at journal append, even when another green dependent runs X', async () => {
    const p = revisionProject();
    p.packages.revise(
      p.goal.id,
      {
        ...p.second,
        version: 2,
        acceptance: [{ ...p.second.acceptance[0]!, checkIds: ['CHK-1', 'CHK-2'] }],
      },
      'also run X downstream',
    );
    await p.greenAll();
    const before = p.journal.events(p.goal.id);
    expect(() =>
      p.add('package-revised', {
        spec: { ...p.first, version: 2, acceptance: [{ ...p.first.acceptance[0]!, checkIds: [] }] },
        reason: 'transfer X to downstream package',
        by: 'lead',
      }),
    ).toThrow(/cannot remove.*CHK-1/i);
    expect(p.journal.events(p.goal.id)).toEqual(before);
  });

  it('adds known checks, allows a HOW pivot, and invalidates dependent evidence before re-gating', async () => {
    const p = revisionProject();
    p.packages.add(
      p.goal.id,
      {
        ...p.first,
        id: 'WP-D',
        acceptance: [{ id: 'LOCAL-D', text: 'independent' }],
      },
      'independent work',
    );
    await p.greenAll();
    await p.submit('WP-D');
    p.gate.run(p.goal.id, p.root, { deliveryCommit: p.base });
    p.add('integration-completed', { commitRef: p.base });
    p.add('evidence-submitted', { acceptanceId: 'AC-1', result: 'pass' });
    const independent = p.state().packages!['WP-D'];
    p.packages.revise(
      p.goal.id,
      {
        ...p.first,
        version: 2,
        scope: ['new algorithm'],
        paths: ['src/**'],
        interfaces: ['scan@v2'],
        acceptance: [{ ...p.first.acceptance[0]!, checkIds: ['CHK-1', 'CHK-2'] }],
      },
      'reuse new API and add regression check',
      'agent:lead',
    );
    const state = p.state();
    for (const id of ['WP-A', 'WP-B', 'WP-C']) {
      expect(state.packages![id].status).toBe('pending');
      expect(state.packages![id].gate).toBeUndefined();
      expect(state.packages![id].submission).toBeUndefined();
    }
    expect(state.packages!['WP-D']).toEqual(independent);
    expect(state.gate).toBeUndefined();
    expect(state.integration).toBeUndefined();
    expect(state.evidence).toEqual([]);
    await expect(p.submit('WP-B')).rejects.toThrow(/must be green first/);
    expect((await p.submit('WP-A')).result).toBe('green');
    expect(p.state().packages!['WP-A'].gate!.checks.map(check => check.checkId)).toEqual(['CHK-1', 'CHK-2']);
    await p.submit('WP-B');
    await p.submit('WP-C');
    expect(p.state().packages!['WP-C'].status).toBe('green');
  });

  it('allows check reordering, deduplication and movement within a package without freezing local criterion IDs', async () => {
    const p = revisionProject(true);
    const first = p.packages.revise(
      p.goal.id,
      {
        ...p.first,
        version: 2,
        acceptance: [
          { ...p.first.acceptance[0]!, checkIds: ['CHK-1', 'CHK-2', 'CHK-1'] },
          { id: 'LOCAL-OTHER', text: 'other', checkIds: [] },
        ],
      },
      'prepare two local criteria',
    );
    p.add('proposal-approved');
    await p.submit('WP-A');
    p.packages.revise(
      p.goal.id,
      {
        ...first,
        version: 3,
        acceptance: [
          { ...first.acceptance[0]!, id: 'LOCAL-RENAMED', checkIds: ['CHK-2'] },
          { ...first.acceptance[1]!, checkIds: ['CHK-1'] },
        ],
      },
      'reorganize local criteria; preserve package proof',
    );
    expect((await p.submit('WP-A')).result).toBe('green');
    expect(p.state().packages!['WP-A'].gate!.checks.map(check => check.checkId)).toEqual(['CHK-1', 'CHK-2']);
  });

  it('allows dependency changes while retaining checks and requires their green commits', async () => {
    const p = revisionProject();
    await p.greenAll();
    p.packages.revise(p.goal.id, { ...p.second, version: 2, dependencies: [] }, 'history no longer needs scanner');
    expect(p.state().packages!['WP-A'].status).toBe('green');
    expect(p.state().packages!['WP-C'].status).toBe('pending');
    p.packages.revise(p.goal.id, { ...p.first, version: 2, dependencies: ['WP-B'] }, 'scanner now uses history');
    await expect(p.submit('WP-A')).rejects.toThrow(/WP-B.*must be green first/);
    await p.submit('WP-B');
    expect((await p.submit('WP-A')).result).toBe('green');
  });

  it('still rejects unknown additions, cycles, blank reasons and acceptance remapping', () => {
    const p = revisionProject();
    const before = p.journal.events(p.goal.id);
    expect(() =>
      p.packages.revise(
        p.goal.id,
        {
          ...p.first,
          version: 2,
          acceptance: [{ ...p.first.acceptance[0]!, checkIds: ['CHK-1', 'CHK-UNKNOWN'] }],
        },
        'add unknown',
      ),
    ).toThrow(/unknown check/);
    expect(() => p.packages.revise(p.goal.id, { ...p.first, version: 2, dependencies: ['WP-B'] }, 'cycle')).toThrow(
      /cycle/,
    );
    expect(() => p.packages.revise(p.goal.id, { ...p.first, version: 2 }, ' ')).toThrow(/reason required/);
    expect(() =>
      p.packages.revise(
        p.goal.id,
        {
          ...p.first,
          version: 2,
          acceptance: [{ ...p.first.acceptance[0]!, goalAcceptanceId: undefined }],
        },
        'remap',
      ),
    ).toThrow(/reapproval required/);
    expect(p.journal.events(p.goal.id)).toEqual(before);
  });

  it('refuses loss before the first gate and across successive revisions', () => {
    const p = revisionProject();
    expect(() =>
      p.packages.revise(
        p.goal.id,
        {
          ...p.first,
          version: 2,
          acceptance: [{ ...p.first.acceptance[0]!, checkIds: [] }],
        },
        'not green yet',
      ),
    ).toThrow(/cannot remove.*CHK-1/i);
    const added = p.packages.revise(
      p.goal.id,
      {
        ...p.first,
        version: 2,
        acceptance: [{ ...p.first.acceptance[0]!, checkIds: ['CHK-1', 'CHK-2'] }],
      },
      'add Y',
    );
    expect(() => p.packages.revise(p.goal.id, { ...p.first, version: 3 }, 'undo Y')).toThrow(/cannot remove.*CHK-2/i);
    expect(p.state().packages!['WP-A'].spec).toEqual(added);
  });

  it('permits removal and cross-package transfer during draft planning', () => {
    const p = revisionProject(true);
    p.packages.revise(
      p.goal.id,
      {
        ...p.first,
        version: 2,
        acceptance: [{ ...p.first.acceptance[0]!, checkIds: [] }],
      },
      'draft: history will prove X',
    );
    p.packages.revise(
      p.goal.id,
      {
        ...p.second,
        version: 2,
        acceptance: [{ ...p.second.acceptance[0]!, checkIds: ['CHK-1', 'CHK-2'] }],
      },
      'draft: assign X to history',
    );
    p.add('proposal-approved');
    expect(p.state().status).toBe('executing');
  });

  it('replays historical weaker revisions without rewriting or certifying old evidence', () => {
    const p = revisionProject();
    // Simulate an event already accepted by an older build, bypassing today's append validation.
    const historical = newEvent(p.goal.id, 'package-revised', {
      spec: { ...p.first, version: 2, acceptance: [{ ...p.first.acceptance[0]!, checkIds: [] }] },
      reason: 'historical change',
      by: 'lead',
    });
    new EventLog(p.journal.home).append(historical);
    const reopened = ProjectJournal.open(p.root, p.journal.home, newEvent);
    try {
      expect(reopened.journal.getGoal(p.goal.id)?.packages!['WP-A'].spec.version).toBe(2);
      expect(reopened.journal.getGoal(p.goal.id)?.packages!['WP-A'].status).toBe('pending');
      expect(reopened.journal.events(p.goal.id).at(-1)).toEqual(historical);
    } finally {
      reopened.close();
    }
  });

  it('checks the latest retained set when a second journal writer appends a stale revision', () => {
    const p = revisionProject();
    const other = ProjectJournal.open(p.root, p.journal.home, newEvent);
    try {
      const stale = other.journal.getGoal(p.goal.id)!.packages!['WP-A'].spec;
      p.packages.revise(
        p.goal.id,
        {
          ...p.first,
          version: 2,
          acceptance: [{ ...p.first.acceptance[0]!, checkIds: ['CHK-1', 'CHK-2'] }],
        },
        'add Y while another writer holds the old plan',
      );
      expect(() =>
        other.journal.append(
          newEvent(p.goal.id, 'package-revised', {
            spec: { ...stale, version: 3 },
            reason: 'stale HOW pivot',
            by: 'other-lead',
          }),
        ),
      ).toThrow(/cannot remove.*CHK-2/i);
      expect(p.state().packages!['WP-A'].spec.version).toBe(2);
    } finally {
      other.close();
    }
  });

  it('preserves locked tests and a pending test revision during a HOW pivot; weakening exceptions do not waive X', () => {
    const p = revisionProject(true);
    p.add('proposal-approved', { testing: true });
    const lock = { commit: p.base, files: {}, asserts: {}, infra: {}, map: [], by: 'tester' };
    p.add('tests-locked', lock);
    const pending = { commit: p.base, reason: 'test revision', problems: ['weaker'], by: 'tester' };
    p.add('tests-revision-pending', pending);
    p.add('exception-approved', {
      kind: 'tests-weakened',
      ref: p.base,
      commit: p.base,
      reason: 'test revision only',
      by: 'agent:lead',
    });
    const pivot = p.packages.revise(
      p.goal.id,
      {
        ...p.first,
        version: 2,
        paths: ['src/new/**'],
        interfaces: ['scan@v2'],
      },
      'new implementation entry',
    );
    expect(p.state().testLock).toEqual(lock);
    expect(p.state().pendingRevision).toEqual(pending);
    expect(() =>
      p.packages.revise(
        p.goal.id,
        {
          ...pivot,
          version: 3,
          acceptance: [{ ...pivot.acceptance[0]!, checkIds: [] }],
        },
        'try to use a test exception to remove X',
      ),
    ).toThrow(/cannot remove.*CHK-1/i);
    expect(p.state().testLock).toEqual(lock);
  });

  it('allows an explicit unlocked plan replacement to transfer X, discarding all old delivery evidence', async () => {
    const p = revisionProject();
    await p.greenAll();
    p.gate.run(p.goal.id, p.root, { deliveryCommit: p.base });
    p.add('proposal-revised', {
      ...p.state().proposal!,
      version: 2,
      approach: 'move check X ownership to history; unchanged WHAT',
    });
    expect(p.state().status).toBe('planned');
    expect(p.state().packages).toEqual({});
    expect(p.state().gate).toBeUndefined();
    p.packages.add(
      p.goal.id,
      {
        ...p.first,
        acceptance: [{ ...p.first.acceptance[0]!, checkIds: [] }],
      },
      'new plan: history now proves X',
    );
    p.packages.add(
      p.goal.id,
      {
        ...p.second,
        acceptance: [{ ...p.second.acceptance[0]!, checkIds: ['CHK-1', 'CHK-2'] }],
      },
      'new plan: accept ownership of X and Y',
    );
    p.add('proposal-approved');
    expect(p.state().packages!['WP-A'].status).toBe('pending');
    expect(p.state().packages!['WP-B'].status).toBe('pending');
    expect(p.state().spec).toEqual(p.goal);
    await p.submit('WP-A');
    await p.submit('WP-B');
    expect(p.state().packages!['WP-B'].gate!.checks.map(check => check.checkId)).toEqual(['CHK-1', 'CHK-2']);
    expect(p.gate.run(p.goal.id, p.root, { deliveryCommit: p.base }).result).toBe('green');
    new IntegrationService(p.journal).complete(p.goal.id, p.root, { commitRef: p.base });
    expect(p.state().status).toBe('verified');
  });
});

describe('Goal coverage remains independent of package-local check selection', () => {
  it('runs X at integration even when no package maps X', async () => {
    const p = revisionProject(true);
    p.packages.revise(
      p.goal.id,
      {
        ...p.first,
        version: 2,
        acceptance: [{ ...p.first.acceptance[0]!, checkIds: [] }],
      },
      'X is checked only at Goal level in this draft',
    );
    p.add('proposal-approved');
    const broken = p.commit("process.exit(process.argv[2] === 'X' ? 1 : 0);");
    for (const id of ['WP-A', 'WP-B', 'WP-C']) expect((await p.submit(id, broken)).result).toBe('green');
    const report = p.gate.run(p.goal.id, p.root, { deliveryCommit: broken });
    expect(report.checks.map(check => check.checkId)).toEqual(['CHK-1', 'CHK-2']);
    expect(report.result).toBe('red');
    expect(() =>
      new IntegrationService(p.journal).complete(p.goal.id, p.root, {
        commitRef: broken,
        conflictResolution: 'same fixture commit submitted by all packages',
      }),
    ).toThrow(/Green controller gate/);
    expect(p.state().status).toBe('executing');
  });

  it('refuses final Goal verification when a nominally green integration report omits X', async () => {
    const p = revisionProject();
    await p.greenAll();
    const full = p.gate.run(p.goal.id, p.root, { deliveryCommit: p.base });
    p.add('integration-completed', { commitRef: p.base });
    p.add('gate-recorded', {
      ...full,
      gateId: 'GATE-incomplete',
      checks: full.checks.filter(check => check.checkId !== 'CHK-1'),
    });
    expect(() => new VerificationService(p.journal).verify(p.goal.id)).toThrow(/AC-1 lacks passing check.*CHK-1/);
    expect(p.state().status).toBe('executing');
    p.add('gate-recorded', full);
    expect(new VerificationService(p.journal).verify(p.goal.id).passed).toBe(true);
    expect(p.state().status).toBe('verified');
  });
});
