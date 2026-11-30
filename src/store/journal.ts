import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  applyEvent,
  isWritableEventType,
  type GoalEvent,
  type GoalEventType,
  type GoalState,
} from '../domain/transitions.js';
import { UserError } from '../domain/errors.js';
import { LEGACY_EVENT_TYPES } from '../domain/legacy-events.js';
import { buildAssuranceReport, renderAssuranceText } from '../domain/assurance-report.js';
import { parseGoalSpec } from '../domain/contracts.js';
import { sourceDigest } from '../domain/gate.js';
import { closeLayerProblems } from '../domain/close-gate.js';
import {
  assertGitRoot,
  commitGoalDocuments,
  legacyGoalEvents,
  legacyGoalIds,
  withLock,
  type DocumentUpdate,
} from './project-history.js';
import { EventLog, controllerHome } from './event-log.js';
import { ProjectLog } from './project-log.js';
import type { ProjectEvent, SetupHistory } from '../domain/setup-history.js';
import { SqliteStore } from './sqlite.js';
import { closeAfterFailure } from './close-after-failure.js';
import type { GoalRepository } from '../ports/goal-repository.js';

/** Events after which the readable Goal record in the repo is refreshed and committed. */
export const MILESTONES: ReadonlySet<string> = new Set<GoalEventType>([
  'goal-approved',
  'proposal-approved',
  'verified',
  'merge-completed',
  'outcome-accepted',
  'outcome-revised',
  'outcome-stopped',
]);

/**
 * The event log in the controller home is the source of truth; SQLite is a rebuildable index; the
 * managed repo gets readable documents committed only at milestones.
 */
export class ProjectJournal implements GoalRepository {
  readonly home: string;
  private readonly log: EventLog;
  private readonly projectLog: ProjectLog;

  constructor(
    private readonly repoPath: string,
    private readonly store: SqliteStore,
    home?: string,
    private readonly createEvent?: (goalId: string, type: GoalEventType, data: unknown) => GoalEvent,
  ) {
    assertGitRoot(repoPath);
    this.home = home ?? controllerHome(repoPath);
    this.log = new EventLog(this.home);
    this.projectLog = new ProjectLog(this.home);
    withLock(this.home, () => this.rebuildIndex());
  }

  /** Opens the journal with its SQLite index inside the controller home. */
  static open(
    repoPath: string,
    home?: string,
    createEvent?: (goalId: string, type: GoalEventType, data: unknown) => GoalEvent,
  ): { journal: ProjectJournal; close(): void } {
    const dir = home ?? controllerHome(repoPath);
    mkdirSync(dir, { recursive: true });
    const store = SqliteStore.open(join(dir, 'state.sqlite'));
    try {
      return { journal: new ProjectJournal(repoPath, store, dir, createEvent), close: () => store.close() };
    } catch (error) {
      // The index rebuild failed: release the database, which otherwise stays open (and undeletable on Windows).
      throw closeAfterFailure(error, () => store.close());
    }
  }

  private rebuildIndex(): void {
    for (const goalId of this.log.goals()) {
      const events = this.log.read(goalId);
      if (JSON.stringify(events.map(item => item.id)) !== JSON.stringify(this.store.eventIds(goalId)))
        this.store.replaceGoalEvents(goalId, events);
    }
  }

  append(event: GoalEvent): void {
    if (event.type === 'documents-published') throw new Error('Document milestones are controller-only');
    withLock(this.home, () => this.appendLocked(event));
  }

  /** Drafts or revises a Goal together with its verbatim source snapshot. */
  appendWithSource(event: GoalEvent, sourceText: string): void {
    if (event.type !== 'goal-drafted' && event.type !== 'goal-revised')
      throw new Error('Source snapshots attach only to Goal drafts and revisions');
    const spec = parseGoalSpec(event.data);
    if (sourceDigest(sourceText) !== spec.source.sha256)
      throw new Error('Source text does not match the Goal source sha256');
    withLock(this.home, () => {
      this.rebuildIndex();
      if (this.store.hasEvent(event.id)) return;
      this.refuseUnknownHistory(event.goalId);
      this.validateEvent(event);
      const path = this.sourcePath(spec.id, spec.version);
      if (existsSync(path)) {
        if (readFileSync(path, 'utf8') !== sourceText)
          throw new UserError(`Source snapshot already exists with different content: ${path}`);
      } else {
        mkdirSync(join(path, '..'), { recursive: true });
        writeFileSync(path, sourceText, { encoding: 'utf8', flag: 'wx', flush: true });
      }
      this.syncSource(path, spec.id);
      this.appendLocked(event);
    });
  }

  /** Make the source durable before its event; Windows cannot fsync directory handles through Node. */
  private syncSource(path: string, goalId: string): void {
    const sync = (target: string, mode: 'r' | 'r+') => {
      const fd = openSync(target, mode);
      try {
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    };
    sync(path, 'r+');
    if (process.platform !== 'win32') {
      sync(join(this.home, 'sources', goalId), 'r');
      sync(join(this.home, 'sources'), 'r');
      sync(this.home, 'r');
    }
  }

  private sourcePath(goalId: string, version: number): string {
    return join(this.home, 'sources', goalId, `v${version}.md`);
  }

  currentSourceDigest(goalId: string): string | undefined {
    const state = this.store.getGoal(goalId);
    const path = state && this.sourcePath(goalId, state.spec.version);
    return path && existsSync(path) ? sourceDigest(readFileSync(path, 'utf8')) : undefined;
  }

  /** The project-level stream (`_project`): setup probes and approvals, oldest first. */
  projectEvents(): ProjectEvent[] {
    return this.projectLog.read();
  }

  setupHistory(): SetupHistory {
    return this.projectLog.history();
  }

  /** Appends a setup probe or approval; an approval without a passing probe of the same sha256 is refused. */
  appendProjectEvent(event: ProjectEvent): void {
    withLock(this.home, () => this.projectLog.append(event));
  }

  artifactRoot(): string {
    return join(this.home, 'artifacts');
  }

  private appendLocked(event: GoalEvent): void {
    this.rebuildIndex();
    if (this.store.hasEvent(event.id)) return;
    this.refuseUnknownHistory(event.goalId);
    const next = this.validateEvent(event);
    this.log.append(event);
    this.store.append(event);
    if (MILESTONES.has(event.type) || (event.type === 'package-gate-recorded' && next.status === 'verified'))
      this.publish(event.goalId, next, `apos: ${event.goalId} ${event.type}`);
  }

  /**
   * Replay ignores an event type this build does not know (written by a newer APOS) where the reducer reaches its default
   * case, so its state may be missing what that event changed; writing on top of that partial state is refused. Replay
   * can still throw (an event after a terminal Goal, or a later known event that depends on the unknown one), and then
   * this build cannot read the project at all. Caller holds the lock.
   */
  private refuseUnknownHistory(goalId: string): void {
    const unknown = [
      ...new Set(
        this.store
          .events(goalId)
          .map(item => item.type)
          .filter(type => !isWritableEventType(type) && !LEGACY_EVENT_TYPES.has(type)),
      ),
    ];
    if (unknown.length)
      throw new UserError(
        `${goalId} has events this APOS build does not know (${unknown.join(', ')}): a newer APOS wrote them. Upgrade APOS before changing this Goal`,
      );
  }

  /** Validate before any associated source snapshot or event is written. Caller holds the journal lock. */
  private validateEvent(event: GoalEvent): GoalState {
    if (!isWritableEventType(event.type))
      throw new UserError(`${event.type} is not an APOS v3 event: APOS no longer runs agents`);
    const current = this.store.getGoal(event.goalId);
    if (
      event.type === 'package-submitted' ||
      event.type === 'package-gate-recorded' ||
      event.type === 'close-gate-recorded' ||
      event.type === 'tests-locked' ||
      event.type === 'tests-revision-pending'
    ) {
      const data = event.data as { expectedGoalStateDigest?: unknown; expectedGoalEventsDigest?: unknown } | undefined;
      const tests = event.type === 'tests-locked' || event.type === 'tests-revision-pending';
      const gate =
        event.type === 'close-gate-recorded' ? 'close-stage gate' : tests ? 'tests were being checked' : 'package gate';
      const during = tests ? gate : `${gate} was running`;
      const retry =
        event.type === 'close-gate-recorded'
          ? `the close-stage report was not recorded. Check the Goal with apos goal show ${event.goalId}, then rerun apos outcome close ${event.goalId} with the options the intended decision needs (include --merge-to <branch> only if a merge is intended)`
          : tests
            ? `nothing was locked. Check the Goal with apos goal show ${event.goalId} and rerun the tests command`
            : 'rerun the gate';
      if (
        data?.expectedGoalStateDigest !== undefined &&
        (typeof data.expectedGoalStateDigest !== 'string' ||
          !current ||
          data.expectedGoalStateDigest !== sourceDigest(JSON.stringify(current)))
      )
        throw new UserError(`Goal state changed while the ${during} for ${event.goalId}; ${retry}`);
      if (
        data?.expectedGoalEventsDigest !== undefined &&
        (typeof data.expectedGoalEventsDigest !== 'string' ||
          data.expectedGoalEventsDigest !==
            sourceDigest(JSON.stringify(this.store.events(event.goalId).map(item => item.id))))
      )
        throw new UserError(`Goal history changed while the ${during} for ${event.goalId}; ${retry}`);
    }
    if (event.type === 'outcome-accepted' && current?.mergeAuthorization && !current.merge)
      throw new UserError(
        `Merge authorized for ${event.goalId} but not recorded; inspect Git and the authorized target branch before retrying close with --merge-to ${current.mergeAuthorization.targetBranch}`,
      );
    if (
      event.type === 'outcome-accepted' &&
      current?.merge &&
      (current.postMergeGate?.result !== 'green' ||
        current.postMergeGate.deliveryCommit.toLowerCase() !== current.merge.mergeCommit.toLowerCase())
    )
      throw new UserError(`A green post-merge gate on the recorded merge is required before closing ${event.goalId}`);
    // Under the journal lock: the close-stage gate the Goal holds now, not the one a writer read earlier.
    const closeLayers = event.type === 'outcome-accepted' && current ? closeLayerProblems(current) : [];
    if (closeLayers.length)
      throw new UserError(
        `${closeLayers.join('; ')} before closing ${event.goalId}: the Goal was not closed. Check the Goal with apos goal show ${event.goalId}, then rerun apos outcome close ${event.goalId} with the options the intended decision needs`,
      );
    if (event.type === 'goal-revised' && (current?.testLock || current?.pendingRevision))
      throw new UserError(
        `${event.goalId} has locked tests or a pending test revision: Goal revision is not supported until a safe revision workflow exists; retain the lock and escalate the impediment`,
      );
    if (event.type === 'outcome-revised' && (current?.testLock || current?.pendingRevision))
      throw new UserError(
        `${event.goalId} has locked tests or a pending test revision: outcome revision is not supported until a safe revision workflow exists; retain the lock and escalate the impediment`,
      );
    if (
      (event.type === 'proposal-drafted' || event.type === 'proposal-revised') &&
      (current?.testLock || current?.pendingRevision)
    )
      throw new UserError(
        `${event.goalId} has locked tests or a pending test revision: proposal changes are unavailable; use tests revise for test changes or package revise for Multi-WP scope changes`,
      );
    if (current?.status === 'legacy')
      throw new UserError(
        `${event.goalId} is a legacy Goal recorded by an older APOS that dispatched agents: it is read-only. Draft a new Goal to continue the work`,
      );
    if (MILESTONES.has(event.type) && !this.createEvent)
      throw new Error('Controller event factory required to publish milestones');
    if (event.type === 'goal-approved') {
      const pinned = (event.data as { setupVersion?: number } | undefined)?.setupVersion;
      if (pinned !== undefined && !this.projectLog.history().approvals.some(item => item.version === pinned))
        throw new UserError(`Setup version ${pinned} was never approved: a Goal can only pin an approved setup`);
    }
    return applyEvent(current, event);
  }

  /** Renders the readable Goal record from controller state. Appetite never leaves the controller. */
  private publish(goalId: string, state: GoalState, message: string): void {
    const docs: DocumentUpdate[] = [];
    const json = (value: unknown) => `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`;
    docs.push({
      path: 'goal.md',
      content: `# ${goalId} v${state.spec.version}: ${state.spec.outcome}\n\nStatus: ${state.status}\n\n${json(state.spec)}`,
    });
    const source = this.sourcePath(goalId, state.spec.version);
    if (existsSync(source)) docs.push({ path: 'source.md', content: readFileSync(source, 'utf8') });
    if (state.proposal)
      docs.push({
        path: 'execution.md',
        content: `# ${state.proposal.id} v${state.proposal.version}: ${state.proposal.mode}\n\n${state.proposal.approach}\n\n${json(state.proposal)}`,
      });
    for (const item of Object.values(state.packages ?? {}))
      docs.push({
        path: `packages/${item.spec.id}.md`,
        content: `# ${item.spec.id} v${item.spec.version}: ${item.spec.outcome}\n\n${json(item.spec)}`,
      });
    const events = this.log.read(goalId);
    const decisions = events
      .filter(item => item.type === 'decision-logged')
      .map(item => `- ${item.at} ${(item.data as { note: string }).note}`);
    if (decisions.length)
      docs.push({ path: 'decisions.md', content: `# Decisions for ${goalId}\n\n${decisions.join('\n')}\n` });
    if (state.reviews.length)
      docs.push({
        path: 'reviews.md',
        content: `# Reviews for ${goalId}\n\n${state.reviews.map(review => `- ${review.subject}${review.packageId ? ` ${review.packageId} v${review.packageVersion}` : ''}: **${review.result}** by ${review.reviewer} on ${review.commitRef} — ${review.note}`).join('\n')}\n`,
      });
    if (state.gate) {
      const gate = state.gate;
      docs.push({
        path: 'verification.md',
        content: `# ${goalId}: controller gate ${gate.result}\n\nBase ${gate.baseCommit} → delivery ${gate.deliveryCommit} (${gate.environment.shell}, ${gate.environment.node})\n\n${gate.checks.map(item => `- ${item.checkId}: **${item.status}** — ${item.reason}${item.newFailures.length ? ` (new: ${item.newFailures.join(', ')})` : ''}`).join('\n')}\n`,
      });
    }
    // The assurance table of a Goal pinned to a setup is part of its record, refreshed at every milestone.
    if (state.setupVersion !== undefined)
      docs.push({
        path: 'assurance.md',
        content: `# ${goalId}: mức bảo đảm\n\n\`\`\`\n${renderAssuranceText(buildAssuranceReport(state))}\n\`\`\`\n`,
      });
    const commit = commitGoalDocuments(this.repoPath, goalId, docs, message);
    if (!commit) return;
    const files: Record<string, string> = {};
    for (const doc of docs) {
      const path = `.apos/goals/${goalId}/${doc.path}`;
      const content = execFileSync('git', ['-C', this.repoPath, 'show', `${commit}:${path}`]);
      files[path] = createHash('sha256').update(content).digest('hex');
    }
    if (!this.createEvent) throw new Error('Controller event factory required to publish milestones');
    const event = this.createEvent(goalId, 'documents-published', { commit, files });
    applyEvent(this.store.getGoal(goalId), event);
    this.log.append(event);
    this.store.append(event);
  }

  /**
   * Imports Goals that APOS v1 kept in `.apos/goals/<id>/events.jsonl` inside the repo. A Goal whose
   * events no longer satisfy the current contract is skipped with its reason; nothing is half-imported.
   */
  importLegacy(): { imported: string[]; skipped: { goalId: string; reason: string }[] } {
    return withLock(this.home, () => {
      const imported: string[] = [];
      const skipped: { goalId: string; reason: string }[] = [];
      for (const goalId of legacyGoalIds(this.repoPath)) {
        if (this.log.read(goalId).length) {
          skipped.push({ goalId, reason: 'already in controller log' });
          continue;
        }
        const events = legacyGoalEvents(this.repoPath, goalId);
        try {
          let state: GoalState | undefined;
          for (const item of events) state = applyEvent(state, item);
          if (!state) throw new Error('no events');
          const snapshot = join(this.repoPath, '.apos', 'goals', goalId, 'source.md');
          if (!existsSync(snapshot) || sourceDigest(readFileSync(snapshot, 'utf8')) !== state.spec.source.sha256)
            throw new Error('source snapshot missing or mismatched');
          const path = this.sourcePath(goalId, state.spec.version);
          mkdirSync(join(path, '..'), { recursive: true });
          writeFileSync(path, readFileSync(snapshot, 'utf8'), 'utf8');
        } catch (error) {
          skipped.push({ goalId, reason: error instanceof Error ? error.message.split('\n')[0] : String(error) });
          continue;
        }
        for (const item of events) this.log.append(item);
        this.store.replaceGoalEvents(goalId, events);
        imported.push(goalId);
      }
      return { imported, skipped };
    });
  }

  assertWritable(goalId: string): void {
    withLock(this.home, () => {
      this.rebuildIndex();
      this.refuseUnknownHistory(goalId);
    });
  }

  getGoal(id: string): GoalState | undefined {
    return this.store.getGoal(id);
  }
  listGoals(): GoalState[] {
    return this.store.listGoals();
  }
  events(id: string): GoalEvent[] {
    return this.store.events(id);
  }
}
