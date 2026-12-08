import { expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initProject } from '../app/init-project.js';
import { newEvent } from '../app/events.js';
import { GoalRegistryService } from '../app/registry.js';
import { approval, sourceText, spec } from '../domain/fixtures.test-support.js';
import { parseProjectSetup } from '../domain/project-setup.js';
import { yamlCodec } from '../domain/setup-codec.js';
import { ProjectJournal } from './journal.js';
import { EventLog } from './event-log.js';

it('accepts one risk activation but rejects ordinary approval of v3 and blocks execution', async () => {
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
      expect(
        journal
          .events(spec.id)
          .filter(event => event.type.endsWith('goal-approved'))
          .map(event => event.type),
      ).toEqual(['risk-goal-approved']);
      journal.append(newEvent(spec.id, 'goal-selected'));
      expect(() => journal.append(newEvent(spec.id, 'proposal-drafted', {}))).toThrow(/not available/);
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
    } finally {
      reopened.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
});
