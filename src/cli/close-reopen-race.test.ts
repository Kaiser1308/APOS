import { afterEach, expect, it, vi } from 'vitest';
import { runCli } from '../cli.js';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { VerificationService } from '../app/verification.js';
import { ProjectJournal } from '../store/journal.js';
import { newEvent } from '../app/events.js';
import { sourceDigest } from '../domain/gate.js';
import { gateReport } from '../domain/fixtures.test-support.js';

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  cleanProjects();
});

it.each([
  ['same', 'after'],
  ['different', 'after'],
  ['same', 'before'],
  ['different', 'before'],
])(
  'does not accept the old Human close decision after reopen with %s delivery, %s the final snapshot',
  async (kind, timing) => {
    const p = await lockedProject();
    const commit = p.commit({ 'src/impl.txt': 'add\n' }, 'delivery');
    expect((await p.submit(commit)).result).toBe('green');
    p.close();
    const inject = () => {
      const other = ProjectJournal.open(p.dir, p.home, newEvent);
      try {
        const head = sourceDigest(JSON.stringify(other.journal.events(p.goalId).map(event => event.id)));
        other.journal.append(
          newEvent(p.goalId, 'solo-execution-reopened', {
            confirmation: { by: 'human' },
            expectedGoalEventsDigest: head,
          }),
        );
        const state = other.journal.getGoal(p.goalId)!;
        const delivery = kind === 'same' ? commit : 'f'.repeat(40);
        const base = state.testLock!.commit;
        const item = state.packages!['WP-MAIN']!;
        other.journal.append(
          newEvent(p.goalId, 'package-submitted', {
            packageId: 'WP-MAIN',
            version: item.spec.version,
            commit: delivery,
            base,
            by: 'worker',
          }),
        );
        const report = {
          ...gateReport(delivery, 'green', state.spec, `WP-MAIN@${item.spec.version}:${item.attempts}`),
          baseCommit: base,
          gateId: 'GATE-new-delivery',
        };
        other.journal.append(newEvent(p.goalId, 'package-gate-recorded', { packageId: 'WP-MAIN', report }));
        other.journal.append(
          newEvent(p.goalId, 'close-gate-recorded', {
            ...report,
            gateId: 'GATE-new-close',
            phase: 'close',
            layers: { runs: [] },
          }),
        );
      } finally {
        other.close();
      }
    };
    if (timing === 'after') {
      const original = VerificationService.prototype.recordOutcome;
      vi.spyOn(VerificationService.prototype, 'recordOutcome').mockImplementationOnce(function (
        this: VerificationService,
        ...args
      ) {
        inject();
        return original.apply(this, args);
      });
    }
    await expect(
      runCli(['--repo', p.dir, 'outcome', 'close', p.goalId, '--on-behalf', 'fixture'], {
        home: p.home,
        gate: { artifactRoot: p.artifacts },
        write: line => {
          if (timing === 'before' && line.startsWith('Close-stage layers')) inject();
        },
        io: { isTTY: false, prompt: async () => '' },
      }),
    ).rejects.toThrow(/changed|stale/i);
    const reopened = ProjectJournal.open(p.dir, p.home);
    try {
      expect(reopened.journal.getGoal(p.goalId)?.status).toBe('verified');
      expect(reopened.journal.getGoal(p.goalId)?.verifiedCommit).toBe(kind === 'same' ? commit : 'f'.repeat(40));
    } finally {
      reopened.close();
    }
  },
  120_000,
);
