import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { applyEvent, isWritableEventType } from '../domain/transitions.js';
import type { GoalEvent, GoalEventType, GoalState } from '../domain/transitions.js';
import { UserError } from '../domain/errors.js';
import { UnreadableGoals } from './unreadable-goals.js';
import { unknownEventTypes } from '../domain/unknown-events.js';
import { goalDocuments } from './goal-documents.js';
import { JournalLock } from './journal-lock.js';
import { assertCurrentActivationHistory, assertMergeAuthorizationHistory } from './solo-how-history.js';
import { assertTestInfraUnchanged } from './test-infra-guard.js';
import { assertPackageCheckCoverage } from '../domain/package-check-coverage.js';
import { parseGoalSpec } from '../domain/contracts.js';
import { assertRiskApproval } from './risk-approval-guard.js';
import { assertRiskGateAppend } from '../domain/risk-gate-append.js';
import { sourceDigest } from '../domain/gate.js';
import { closeLayerProblems } from '../domain/close-gate.js';
import { assertCloseBinding } from './close-binding.js';
import { assertHistoricalReceipt, historicalDigest } from './historical-receipt.js';
import { assertGitRoot, commitGoalDocuments, legacyGoalEvents, legacyGoalIds } from './project-history.js';
import { EventLog, controllerHome, homeConflict } from './event-log.js';
import { ProjectLog } from './project-log.js';
import type { ProjectEvent, SetupHistory } from '../domain/setup-history.js';
import { SqliteStore } from './sqlite.js';
import { closeAfterFailure } from './close-after-failure.js';
import { syncSourceSnapshot } from './source-sync.js';
import type { GoalRepository } from '../ports/goal-repository.js';

/** Events after which the readable Goal record in the repo is refreshed and committed. */
export const MILESTONES: ReadonlySet<string> = new Set<GoalEventType>([
  'goal-approved',
  'risk-goal-approved',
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
  private readonly unreadable = new UnreadableGoals();
  private readonly lock: JournalLock;

  constructor(
    private readonly repoPath: string,
    private readonly store: SqliteStore,
    home?: string,
    private readonly createEvent?: (goalId: string, type: GoalEventType, data: unknown) => GoalEvent,
    /** Runs before anything is written; throws to refuse every write (a stale APOS build). */
    private readonly guardWrite: () => void = () => {},
  ) {
    assertGitRoot(repoPath);
    this.home = home ?? controllerHome(repoPath);
    this.log = new EventLog(this.home);
    this.projectLog = new ProjectLog(this.home);
    this.lock = new JournalLock(this.home);
    this.lock.run(() => this.rebuildIndex());
  }

  static open(
    repoPath: string,
    home?: string,
    createEvent?: (goalId: string, type: GoalEventType, data: unknown) => GoalEvent,
    guardWrite?: () => void,
  ): { journal: ProjectJournal; close(): void } {
    const dir = home ?? controllerHome(repoPath);
    mkdirSync(dir, { recursive: true });
    const store = SqliteStore.open(join(dir, 'state.sqlite'));
    try {
      return { journal: new ProjectJournal(repoPath, store, dir, createEvent, guardWrite), close: () => store.close() };
    } catch (error) {
      // The index rebuild failed: release the database, which otherwise stays open (and undeletable on Windows).
      throw closeAfterFailure(error, () => store.close());
    }
  }

  private rebuildIndex(): void {
    this.refuseDivergedHome(); // before reading, repairing or reindexing anything of this home
    this.lock.synced(() => {
      this.unreadable.reset();
      for (const goalId of this.log.goals()) {
        const events = this.log.read(goalId);
        if (this.unreadable.scan(goalId, events)) continue;
        if (JSON.stringify(events.map(item => item.id)) !== JSON.stringify(this.store.eventIds(goalId)))
          this.store.replaceGoalEvents(goalId, events);
      }
    });
  }

  private read<T>(extract: () => T): T {
    return this.lock.read(
      () => this.rebuildIndex(),
      () => {
        this.refuseDivergedHome();
        return extract();
      },
    );
  }

  /** Under the lock, before any read or write: stop once a `v2-` home has reappeared next to this `v3-` one. */
  private refuseDivergedHome(): void {
    const conflict = homeConflict(this.home, this.repoPath);
    if (conflict) throw new UserError(conflict);
  }

  append(event: GoalEvent): void {
    if (event.type === 'documents-published') throw new Error('Document milestones are controller-only');
    this.guardWrite();
    this.lock.run(() => this.appendLocked(event));
  }

  /** Drafts or revises a Goal together with its verbatim source snapshot. */
  appendWithSource(event: GoalEvent, sourceText: string): void {
    if (event.type !== 'goal-drafted' && event.type !== 'goal-revised')
      throw new Error('Source snapshots attach only to Goal drafts and revisions');
    this.guardWrite();
    const spec = parseGoalSpec(event.data);
    if (sourceDigest(sourceText) !== spec.source.sha256)
      throw new Error('Source text does not match the Goal source sha256');
    this.lock.run(() => {
      this.rebuildIndex();
      this.unreadable.refuse(event.goalId, event.id);
      if (this.store.hasEvent(event.id)) return;
      this.validateEvent(event);
      const path = this.sourcePath(spec.id, spec.version);
      if (existsSync(path)) {
        if (readFileSync(path, 'utf8') !== sourceText)
          throw new UserError(`Source snapshot already exists with different content: ${path}`);
      } else {
        mkdirSync(join(path, '..'), { recursive: true });
        writeFileSync(path, sourceText, { encoding: 'utf8', flag: 'wx', flush: true });
      }
      syncSourceSnapshot(this.home, path, spec.id);
      this.appendLocked(event);
    });
  }

  private sourcePath(goalId: string, version: number): string {
    return join(this.home, 'sources', goalId, `v${version}.md`);
  }

  currentSourceDigest(goalId: string): string | undefined {
    const state = this.read(() => {
      this.unreadable.refuse(goalId);
      return this.store.getGoal(goalId);
    });
    const path = state && this.sourcePath(goalId, state.spec.version);
    return path && existsSync(path) ? sourceDigest(readFileSync(path, 'utf8')) : undefined;
  }

  /** The project-level stream (`_project`): setup probes and approvals, oldest first. */
  projectEvents(): ProjectEvent[] {
    return this.read(() => this.projectLog.read());
  }

  setupHistory(): SetupHistory {
    return this.read(() => this.projectLog.history());
  }

  /** Appends a setup probe or approval; an approval without a passing probe of the same sha256 is refused. */
  appendProjectEvent(event: ProjectEvent): void {
    this.guardWrite();
    this.lock.run(() => {
      this.refuseDivergedHome();
      this.projectLog.append(event);
    });
  }

  artifactRoot(): string {
    return join(this.home, 'artifacts');
  }

  private appendLocked(event: GoalEvent): void {
    this.rebuildIndex();
    this.unreadable.refuse(event.goalId, event.id);
    if (this.store.hasEvent(event.id)) return;
    const next = this.validateEvent(event);
    this.log.append(event);
    this.store.append(event);
    if (MILESTONES.has(event.type) || (event.type === 'package-gate-recorded' && next.status === 'verified'))
      this.publish(event.goalId, next, `apos: ${event.goalId} ${event.type}`);
  }

  /** Validate before any associated source snapshot or event is written. Caller holds the journal lock. */
  private validateEvent(event: GoalEvent): GoalState {
    if (!isWritableEventType(event.type))
      throw new UserError(`${event.type} is not an APOS v3 event: APOS no longer runs agents`);
    const current = this.store.getGoal(event.goalId);
    const historicalDigestForEvent = () => this.historicalDigestLocked(event.goalId);
    const historicalEvents = this.store.events(event.goalId);
    assertHistoricalReceipt(event, current, historicalDigestForEvent, this.repoPath, historicalEvents);
    if (event.type === 'package-revised')
      assertPackageCheckCoverage(current, (event.data as { spec?: unknown } | undefined)?.spec);
    if (event.type === 'merge-authorized') assertMergeAuthorizationHistory(event, this.store.events(event.goalId));
    if (
      event.type === 'package-submitted' ||
      event.type === 'package-gate-recorded' ||
      event.type === 'gate-recorded' ||
      event.type === 'close-gate-recorded' ||
      event.type === 'tests-locked' ||
      event.type === 'tests-revision-pending'
    ) {
      const data = event.data as Record<string, unknown> | undefined;
      const tests = event.type === 'tests-locked' || event.type === 'tests-revision-pending';
      const labels: Record<string, string> = { 'gate-recorded': 'integration', 'close-gate-recorded': 'close-stage' };
      const prefix = data?.phase === 'post-merge' ? 'post-merge' : (labels[event.type] ?? 'package');
      const gate = tests ? 'tests were being checked' : `${prefix} gate was running`;
      const retry =
        event.type === 'close-gate-recorded'
          ? `the close-stage report was not recorded. Check the Goal with apos goal show ${event.goalId}, then rerun apos outcome close ${event.goalId} with the options the intended decision needs (include --merge-to <branch> only if a merge is intended)`
          : tests
            ? `nothing was locked. Check the Goal with apos goal show ${event.goalId} and rerun the tests command`
            : 'rerun the gate';
      if (
        event.type !== 'gate-recorded' &&
        data?.expectedGoalStateDigest !== undefined &&
        (typeof data.expectedGoalStateDigest !== 'string' ||
          !current ||
          data.expectedGoalStateDigest !== sourceDigest(JSON.stringify(current)))
      )
        throw new UserError(`Goal state changed while the ${gate} for ${event.goalId}; ${retry}`);
      if (
        data?.expectedGoalEventsDigest !== undefined &&
        (typeof data.expectedGoalEventsDigest !== 'string' ||
          data.expectedGoalEventsDigest !==
            sourceDigest(JSON.stringify(this.store.events(event.goalId).map(item => item.id))))
      )
        throw new UserError(`Goal history changed while the ${gate} for ${event.goalId}; ${retry}`);
      assertRiskGateAppend(current, event, () => this.projectLog.history());
    }
    if (
      event.type === 'solo-how-candidate' ||
      event.type === 'solo-how-activated' ||
      event.type === 'solo-how-discarded' ||
      event.type === 'solo-how-weakening-approved' ||
      event.type === 'solo-execution-reopened'
    ) {
      const data = event.data as { expectedGoalEventsDigest?: unknown } | undefined;
      if (
        typeof data?.expectedGoalEventsDigest !== 'string' ||
        data.expectedGoalEventsDigest !==
          sourceDigest(JSON.stringify(this.store.events(event.goalId).map(item => item.id)))
      )
        throw new UserError(`Goal history changed while inspecting ${event.goalId}; rerun the candidate`);
    }
    if (event.type === 'solo-how-weakening-approved') {
      const last = this.store.events(event.goalId).at(-1);
      const ref = (event.data as { ref?: unknown } | undefined)?.ref;
      if (last?.type !== 'solo-how-candidate' || (last.data as { candidateId?: unknown })?.candidateId !== ref)
        throw new UserError(
          `Goal history changed since the HOW candidate was staged for ${event.goalId}; discard and inspect again`,
        );
    }
    if (event.type === 'tests-locked' && current?.testLock)
      assertTestInfraUnchanged(current.testLock, (event.data as { infra?: unknown } | undefined)?.infra);
    if (event.type === 'solo-how-activated')
      assertCurrentActivationHistory(event.goalId, current, this.store.events(event.goalId));
    if (event.type === 'package-gate-recorded') {
      const data = event.data as { report?: { goalId?: string; baseCommit?: string }; packageId?: string };
      if (data.report?.goalId !== event.goalId)
        throw new UserError(`Package report Goal does not match ${event.goalId}`);
      const submission = current?.packages?.[data.packageId ?? '']?.submission;
      if (submission && data.report?.baseCommit?.toLowerCase() !== submission.base.toLowerCase())
        throw new UserError(`Package report base does not match submission for ${event.goalId}`);
    }
    if (event.type === 'blocked') {
      const data = event.data as { expectedGoalEventsDigest?: unknown } | undefined;
      if (
        data?.expectedGoalEventsDigest !== undefined &&
        data.expectedGoalEventsDigest !==
          sourceDigest(JSON.stringify(this.store.events(event.goalId).map(item => item.id)))
      )
        throw new UserError(
          `Goal history changed while checking the time budget for ${event.goalId}; retry submission`,
        );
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
    const closeLayers = event.type === 'outcome-accepted' && current ? closeLayerProblems(current) : [];
    if (closeLayers.length)
      throw new UserError(
        `${closeLayers.join('; ')} before closing ${event.goalId}: the Goal was not closed. Check the Goal with apos goal show ${event.goalId}, then rerun apos outcome close ${event.goalId} with the options the intended decision needs`,
      );
    if (event.type === 'outcome-accepted') assertCloseBinding(event, current, this.store.events(event.goalId));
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
    assertRiskApproval(this.repoPath, () => this.projectLog.history(), current, event);
    return applyEvent(current, event);
  }

  private historicalDigestLocked = (consumer: string): string =>
    historicalDigest(this.log, this.store, this.projectLog, this.unreadable, consumer);

  /** Snapshot identity for cross-Goal checks; append validates this under the journal lock. */
  historicalDigest(consumer: string): string {
    return this.read(() => this.historicalDigestLocked(consumer));
  }

  /** Commits the readable Goal record (see `goalDocuments`) and records the milestone. */
  private publish(goalId: string, state: GoalState, message: string): void {
    const source = this.sourcePath(goalId, state.spec.version);
    const sourceText = existsSync(source) ? readFileSync(source, 'utf8') : undefined;
    const docs = goalDocuments(goalId, state, this.log.read(goalId), sourceText);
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
    this.guardWrite();
    return this.lock.run(() => {
      this.rebuildIndex();
      const imported: string[] = [];
      const skipped: { goalId: string; reason: string }[] = [];
      const taken = new Set<string>();
      for (const goalId of legacyGoalIds(this.repoPath)) {
        // Any existing controller log file is left alone, even an empty one: its content cannot prove a crashed import
        // (a valid Goal can match a prefix of the history), and an import never leaves a partial log (see `writeWhole`).
        if (this.log.exists(goalId)) {
          skipped.push({ goalId, reason: 'already in controller log' });
          continue;
        }
        const events = legacyGoalEvents(this.repoPath, goalId);
        try {
          // Replay would skip events this build does not know, so such a history would import as a stale Goal.
          const unknown = unknownEventTypes(events);
          if (unknown.length)
            throw new Error(`${goalId} has events this APOS build does not know (${unknown.join(', ')})`);
          // Every event must belong to the folder's Goal: a history moved under another id would replay but not index.
          const stray = events.find(item => item.goalId !== goalId);
          if (stray) throw new Error(`Event ${stray.id} belongs to ${stray.goalId}, not ${goalId}`);
          // Event ids are global: none may already be indexed, reserved by an unreadable Goal, or imported just now.
          const ids = new Set<string>();
          for (const item of events) {
            this.unreadable.refuse(goalId, item.id);
            if (this.store.hasEvent(item.id) || taken.has(item.id) || ids.has(item.id))
              throw new Error(`Event ${item.id} is already recorded`);
            ids.add(item.id);
          }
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
        this.log.writeWhole(goalId, events);
        this.store.replaceGoalEvents(goalId, events);
        for (const item of events) taken.add(item.id);
        imported.push(goalId);
      }
      return { imported, skipped };
    });
  }

  assertWritable(goalId: string): void {
    this.guardWrite();
    this.lock.run(() => {
      this.rebuildIndex();
      this.unreadable.refuse(goalId);
    });
  }

  getGoal(id: string): GoalState | undefined {
    return this.read(() => {
      this.unreadable.refuse(id);
      return this.store.getGoal(id);
    });
  }

  /** Every Goal; refused while one cannot be read, so nothing that looks across Goals works from a partial list. */
  listGoals(): GoalState[] {
    return this.read(() => {
      this.unreadable.refuseAny();
      return this.store.listGoals();
    });
  }

  /** For display only: the Goals this build can read, and the ones it cannot (to be shown as such). */
  readableGoals(): { goals: GoalState[]; unreadable: { goalId: string; reason: string }[] } {
    return this.read(() => ({
      goals: this.log.goals().flatMap(id => (this.unreadable.has(id) ? [] : (this.store.getGoal(id) ?? []))),
      unreadable: this.unreadable.list(),
    }));
  }
  events(id: string): GoalEvent[] {
    return this.read(() => {
      this.unreadable.refuse(id);
      return this.store.events(id);
    });
  }
}
