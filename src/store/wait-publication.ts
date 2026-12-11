import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { applyEvent } from '../domain/transitions.js';
import type { GoalEvent, GoalEventType, GoalState } from '../domain/transitions.js';
import { goalDocuments } from './goal-documents.js';
import { commitGoalDocuments } from './project-history.js';
import type { EventLog } from './event-log.js';
import type { SqliteStore } from './sqlite.js';

export function publishWaitJournal(
  repoPath: string,
  log: EventLog,
  store: SqliteStore,
  createEvent: ((goalId: string, type: GoalEventType, data: unknown) => GoalEvent) | undefined,
  goalId: string,
  state: GoalState,
  source: string,
  message: string,
): void {
  const sourceText = existsSync(source) ? readFileSync(source, 'utf8') : undefined;
  const docs = goalDocuments(goalId, state, log.read(goalId), sourceText);
  const commit = commitGoalDocuments(repoPath, goalId, docs, message);
  if (!commit) return;
  const files: Record<string, string> = {};
  for (const doc of docs) {
    const path = `.apos/goals/${goalId}/${doc.path}`;
    const content = execFileSync('git', ['-C', repoPath, 'show', `${commit}:${path}`]);
    files[path] = createHash('sha256').update(content).digest('hex');
  }
  if (!createEvent) throw new Error('Controller event factory required to publish milestones');
  const event = createEvent(goalId, 'documents-published', { commit, files });
  applyEvent(store.getGoal(goalId), event);
  log.append(event);
  store.append(event);
}
