import { expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initProject } from '../app/init-project.js';
import { newEvent } from '../app/events.js';
import { GoalRegistryService } from '../app/registry.js';
import { approval, proposal, soloGreen, sourceText, spec } from '../domain/fixtures.test-support.js';
import { parseProjectSetup } from '../domain/project-setup.js';
import { yamlCodec } from '../domain/setup-codec.js';
import { ProjectJournal } from './journal.js';
import { EventLog } from './event-log.js';
import { ProjectLog } from './project-log.js';
import { assertRiskApproval } from './risk-approval-guard.js';
import { UserError } from '../domain/errors.js';
import { GOAL_EVENT_TYPES } from '../domain/transitions.js';
import { readFileSync } from 'node:fs';

it('accepts one risk activation, rejects ordinary approval of v3 and opens execution', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-risk-journal-'));
  const home = mkdtempSync(join(tmpdir(), 'apos-risk-home-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    await initProject(dir);
    const text = yamlCodec.stringify({
      schemaVersion: 3,
      parts: {},
      riskPolicy: { lightPaths: [], minimums: {}, tags: {}, rules: [], signals: {} },
    });
    writeFileSync(join(dir, '.apos/project.yaml'), text);
    const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
    git('add', '-A');
    git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'setup');
    const commit = git('rev-parse', 'HEAD');
    const parsed = parseProjectSetup(text, yamlCodec);
    if (parsed.version !== 3) throw new Error('v3 required');
    const { journal, close } = ProjectJournal.open(dir, home, newEvent);
    try {
      journal.appendProjectEvent({
        id: 'p',
        type: 'setup-probed',
        at: '2026-01-01',
        data: { sha256: parsed.sha256, commit, ok: true, results: [] },
      });
      journal.appendProjectEvent({
        id: 'a',
        type: 'setup-approved',
        at: '2026-01-01',
        data: { version: 1, sha256: parsed.sha256, commit, confirmation: { by: 'human' } },
      });
      journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
      expect(() => journal.append(newEvent(spec.id, 'goal-approved', { ...approval, setupVersion: 1 }))).toThrow(
        /risk-goal-approved/,
      );
      expect(journal.getGoal(spec.id)?.status).toBe('draft');
      const risk = { level: 'normal' as const, reason: 'default' };
      new GoalRegistryService(journal).approve(
        spec.id,
        approval.appetite,
        undefined,
        { by: 'human' },
        1,
        [],
        undefined,
        [],
        risk,
      );
      expect(journal.getGoal(spec.id)).toMatchObject({ status: 'approved', setupVersion: 1, risk });
      expect(() => journal.append(newEvent(spec.id, 'gate-recorded', {}))).toThrow(/expectedGoalEventsDigest/);
      expect(() =>
        journal.append(newEvent(spec.id, 'gate-recorded', { expectedGoalEventsDigest: 'a'.repeat(64) })),
      ).toThrow(/history changed/);
      expect(
        journal
          .events(spec.id)
          .filter(event => event.type.endsWith('goal-approved'))
          .map(event => event.type),
      ).toEqual(['risk-goal-approved']);
      journal.append(newEvent(spec.id, 'goal-selected'));
      // Execution is open for an activated risk Goal: a well-formed proposal is accepted, a malformed one is not.
      expect(() => journal.append(newEvent(spec.id, 'proposal-drafted', {}))).toThrow(/invalid_type/);
      journal.append(newEvent(spec.id, 'proposal-drafted', proposal));
      expect(journal.getGoal(spec.id)?.status).toBe('planned');
      const second = { ...spec, id: 'GOAL-002' };
      journal.appendWithSource(newEvent(second.id, 'goal-drafted', second), sourceText);
    } finally {
      close();
    }
    new EventLog(home).append(newEvent('GOAL-002', 'goal-approved', { ...approval, setupVersion: 1 }));
    const reopened = ProjectJournal.open(dir, home, newEvent);
    try {
      expect(reopened.journal.getGoal('GOAL-002')?.status).toBe('approved');
      expect(() => reopened.journal.append(newEvent('GOAL-002', 'goal-selected'))).toThrow(
        /without risk-goal-approved/,
      );
      const current = reopened.journal.getGoal('GOAL-002');
      const bookkeeping = new Set([
        'goal-drafted',
        'goal-revised',
        'appetite-set',
        'blocked',
        'decision-logged',
        'review-submitted',
        'finding-recorded',
        'human-notified',
        'outcome-revised',
        'outcome-stopped',
        'documents-published',
        'solo-how-discarded',
      ]);
      const active = GOAL_EVENT_TYPES.filter(type => !bookkeeping.has(type));
      for (const type of active)
        expect(() =>
          assertRiskApproval(dir, () => reopened.journal.setupHistory(), current, newEvent('GOAL-002', type)),
        ).toThrow(/without risk-goal-approved/);
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

it('retains legacy v2 gate and verification behavior through the real journal', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-risk-v2-'));
  const home = mkdtempSync(join(tmpdir(), 'apos-risk-home-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    await initProject(dir);
    const commit = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const parsed = parseProjectSetup(readFileSync(join(dir, '.apos/project.yaml'), 'utf8'), yamlCodec);
    if (parsed.version !== 2) throw new Error('v2 setup required');
    const { journal, close } = ProjectJournal.open(dir, home, newEvent);
    try {
      journal.appendProjectEvent({
        id: 'p',
        type: 'setup-probed',
        at: '2026-01-01',
        data: { sha256: parsed.sha256, commit, ok: true, results: [] },
      });
      journal.appendProjectEvent({
        id: 'a',
        type: 'setup-approved',
        at: '2026-01-01',
        data: { version: 1, sha256: parsed.sha256, commit, confirmation: { by: 'human' } },
      });
      const original = journal.setupHistory();
      const corrupt = { ...original, approvals: original.approvals.map(item => ({ ...item, sha256: 'f'.repeat(64) })) };
      for (const type of ['goal-approved', 'risk-goal-approved'] as const)
        expect(() =>
          assertRiskApproval(dir, () => corrupt, undefined, newEvent(spec.id, type, { setupVersion: 1 })),
        ).toThrow(/does not match approved hash/);
      journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
      journal.append(newEvent(spec.id, 'goal-approved', { ...approval, setupVersion: 1 }));
      journal.append(newEvent(spec.id, 'goal-selected'));
      journal.append(newEvent(spec.id, 'proposal-drafted', proposal));
      journal.append(newEvent(spec.id, 'proposal-approved'));
      for (const event of soloGreen()) journal.append(newEvent(spec.id, event.type, event.data));
      expect(journal.getGoal(spec.id)?.status).toBe('verified');
    } finally {
      close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

it('does not read project history or a missing pinned blob for legacy bookkeeping', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-risk-bookkeeping-'));
  const home = mkdtempSync(join(tmpdir(), 'apos-risk-home-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    await initProject(dir);
    const opened = ProjectJournal.open(dir, home, newEvent);
    opened.journal.appendProjectEvent({
      id: 'p',
      type: 'setup-probed',
      at: '2026-01-01',
      data: { sha256: 'a'.repeat(64), commit: 'b'.repeat(40), ok: true, results: [] },
    });
    opened.journal.appendProjectEvent({
      id: 'a',
      type: 'setup-approved',
      at: '2026-01-01',
      data: { version: 1, sha256: 'a'.repeat(64), commit: 'b'.repeat(40), confirmation: { by: 'human' } },
    });
    opened.journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
    opened.close();
    new EventLog(home).append(newEvent(spec.id, 'goal-approved', { ...approval, setupVersion: 1 }));
    const reopened = ProjectJournal.open(dir, home, newEvent);
    const history = vi.spyOn(ProjectLog.prototype, 'history');
    try {
      history.mockClear();
      reopened.journal.append(newEvent(spec.id, 'decision-logged', { note: 'record a decision' }));
      expect(history).not.toHaveBeenCalled();
      expect(reopened.journal.getGoal(spec.id)?.status).toBe('approved');
      // The pin commit is not in this checkout: a legacy Goal's appends that do not need the pin still go through.
      history.mockRestore();
      reopened.journal.append(newEvent(spec.id, 'goal-selected'));
      expect(reopened.journal.getGoal(spec.id)?.selected).toBe(true);
      // An approval does need it, and says so plainly instead of failing inside git.
      let refused: unknown;
      try {
        assertRiskApproval(
          dir,
          () => reopened.journal.setupHistory(),
          undefined,
          newEvent('GOAL-X', 'goal-approved', { setupVersion: 1 }),
        );
      } catch (error) {
        refused = error;
      }
      expect(refused).toBeInstanceOf(UserError);
      expect((refused as Error).message).toBe(
        `Setup v1 cannot be read from its approved commit ${'b'.repeat(40)}: fetch that commit into this checkout, then retry`,
      );
    } finally {
      history.mockRestore();
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});

it('does not read project history for a Goal without a setup pin', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-risk-no-pin-'));
  const home = mkdtempSync(join(tmpdir(), 'apos-risk-home-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    await initProject(dir);
    const { journal, close } = ProjectJournal.open(dir, home, newEvent);
    const history = vi.spyOn(ProjectLog.prototype, 'history');
    try {
      journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
      journal.append(newEvent(spec.id, 'decision-logged', { note: 'draft note' }));
      journal.append(newEvent(spec.id, 'goal-approved', approval));
      expect(history).not.toHaveBeenCalled();
    } finally {
      history.mockRestore();
      close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});
