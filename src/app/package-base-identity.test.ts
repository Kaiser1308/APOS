import { afterEach, expect, it, vi } from 'vitest';
import { cleanProjects, lockedProject } from './test-lock.test-support.js';
import { ExceptionService } from './exceptions.js';
import { EventLog } from '../store/event-log.js';
import type { GoalEvent } from '../domain/transitions.js';

afterEach(() => {
  vi.restoreAllMocks();
  cleanProjects();
});

it('rejects a report for a different base while replaying historical reports and rerunning an approved stale report', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n', 'pyproject.toml': '[project]\n' }, 'deps');
  const run = p.gate.runPackage.bind(p.gate);
  vi.spyOn(p.gate, 'runPackage').mockImplementation((...args) => ({ ...run(...args), baseCommit: p.base }));
  let reportEvent: GoalEvent | undefined;
  const append = p.journal.append.bind(p.journal);
  const spy = vi.spyOn(p.journal, 'append').mockImplementation(event => {
    if (event.type === 'package-gate-recorded') reportEvent = event;
    append(event);
  });
  await expect(p.submit(commit)).rejects.toThrow(/report.*base/i);
  expect(p.state().packages?.['WP-MAIN']?.status).toBe('submitted');
  expect(reportEvent).toBeDefined();
  spy.mockRestore();
  new EventLog(p.home).append(reportEvent!);
  expect(p.state().packages?.['WP-MAIN']?.status).toBe('needs-human');
  new ExceptionService(p.journal).approve(p.goalId, {
    kind: 'needs-human',
    ref: 'WP-MAIN',
    reason: 'reviewed',
    by: 'agent:lead',
  });
  vi.mocked(p.gate.runPackage).mockRestore();
  const rerun = vi.spyOn(p.gate, 'runPackage');
  const result = await p.submit(commit);
  expect(rerun).toHaveBeenCalledOnce();
  expect(result.result).toBe('needs-human');
  expect(p.state().packages?.['WP-MAIN']?.gate?.baseCommit).toBe(p.lockCommit);
}, 120_000);

it('reruns an approved historical report for another Goal without leaving a partial submission', async () => {
  const p = await lockedProject();
  const commit = p.commit({ 'src/impl.txt': 'add\n', 'pyproject.toml': '[project]\n' }, 'deps');
  const run = p.gate.runPackage.bind(p.gate);
  vi.spyOn(p.gate, 'runPackage').mockImplementation((...args) => ({ ...run(...args), goalId: 'GOAL-OTHER' }));
  let historical: GoalEvent | undefined;
  const append = p.journal.append.bind(p.journal);
  const spy = vi.spyOn(p.journal, 'append').mockImplementation(event => {
    if (event.type === 'package-gate-recorded') historical = event;
    append(event);
  });
  await expect(p.submit(commit)).rejects.toThrow(/report.*goal/i);
  expect(historical).toBeDefined();
  spy.mockRestore();
  new EventLog(p.home).append(historical!);
  expect(p.state().packages?.['WP-MAIN']?.status).toBe('needs-human');
  new ExceptionService(p.journal).approve(p.goalId, {
    kind: 'needs-human',
    ref: 'WP-MAIN',
    reason: 'reviewed',
    by: 'agent:lead',
  });
  vi.mocked(p.gate.runPackage).mockRestore();
  const result = await p.submit(commit);
  expect(result.result).toBe('needs-human');
  expect(p.state().packages?.['WP-MAIN']?.gate?.goalId).toBe(p.goalId);
}, 120_000);
