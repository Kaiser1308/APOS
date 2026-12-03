import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProjectJournal } from '../store/journal.js';
import { approval, proposal, sourceText, spec } from '../domain/fixtures.test-support.js';
import type { WorkPackageSpec } from '../domain/packages.js';
import type { GoalEventType } from '../domain/transitions.js';
import { newEvent } from './events.js';
import { GateService } from './gate-service.js';
import { PackageService } from './package-service.js';

const cleanups: (() => void)[] = [];
export function cleanRevisionProjects(): void {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
}

/** Real journal, Git commits and command gates; no pinned setup is needed to expose check selection. */
export function revisionProject(drafting = false) {
  const root = mkdtempSync(join(tmpdir(), 'apos-package-revision-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  const commit = (content: string) => {
    writeFileSync(join(root, 'checks.cjs'), content);
    git('add', 'checks.cjs');
    git('-c', 'user.name=Test', '-c', 'user.email=test@local.invalid', 'commit', '-qm', 'checks');
    return git('rev-parse', 'HEAD');
  };
  const base = commit('process.exit(0);');
  const opened = ProjectJournal.open(root, join(root, 'controller'), newEvent);
  cleanups.push(opened.close);
  const journal = opened.journal;
  const goal = {
    ...spec,
    checks: [
      { ...spec.checks[0]!, command: 'node checks.cjs X' },
      { ...spec.checks[0]!, id: 'CHK-2', command: 'node checks.cjs Y' },
    ],
    acceptance: [{ ...spec.acceptance[0]!, checkIds: ['CHK-1', 'CHK-2'] }],
  };
  const add = (type: GoalEventType, data?: unknown) => journal.append(newEvent(spec.id, type, data));
  journal.appendWithSource(newEvent(spec.id, 'goal-drafted', goal), sourceText);
  add('goal-approved', approval);
  add('goal-selected');
  add('proposal-drafted', { ...proposal, mode: 'multi-wp', baseCommit: base });
  const first: WorkPackageSpec = {
    id: 'WP-A',
    goalId: spec.id,
    goalVersion: 1,
    version: 1,
    owner: 'worker-a',
    outcome: 'scan',
    scope: ['scanner'],
    exclusions: [],
    dependencies: [],
    interfaces: ['scan@v1'],
    acceptance: [{ id: 'LOCAL-A', text: 'scan', goalAcceptanceId: 'AC-1', checkIds: ['CHK-1'] }],
    integration: 'integrate scan',
  };
  const second: WorkPackageSpec = {
    ...first,
    id: 'WP-B',
    owner: 'worker-b',
    dependencies: ['WP-A'],
    acceptance: [{ id: 'LOCAL-B', text: 'history', checkIds: ['CHK-2'] }],
  };
  const third: WorkPackageSpec = {
    ...second,
    id: 'WP-C',
    dependencies: ['WP-B'],
    acceptance: [{ id: 'LOCAL-C', text: 'display' }],
  };
  add('package-added', first);
  add('package-added', second);
  add('package-added', third);
  if (!drafting) add('proposal-approved');
  const gate = new GateService(journal, { artifactRoot: join(root, 'artifacts') });
  const packages = new PackageService(journal, { gate, repoPath: root });
  const state = () => journal.getGoal(spec.id)!;
  const submit = (id: string, head = base) => packages.submit(spec.id, id, head, 'lead');
  const greenAll = async () => {
    for (const id of ['WP-A', 'WP-B', 'WP-C']) await submit(id);
  };
  return { root, base, goal, first, second, journal, packages, gate, add, state, submit, commit, greenAll };
}
