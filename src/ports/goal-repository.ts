import type { GoalEvent, GoalState } from '../domain/transitions.js';

export interface GoalRepository {
  append(event: GoalEvent): void;
  getGoal(id: string): GoalState | undefined;
  listGoals(): GoalState[];
  events(id: string): GoalEvent[];
  /** sha256 of the controller's source snapshot for the Goal's current version, when the store keeps one. */
  currentSourceDigest?(goalId: string): string | undefined;
  /**
   * Throws when this build must not change the Goal (its log holds events this build does not know), reading the
   * latest log first. Called before side effects outside the store, such as a Git merge, which refuses a store without
   * it. The check is not held across that side effect: an event written right after it is not caught.
   */
  assertWritable?(goalId: string): void;
  /** Controller-side directory for gate logs and other artifacts owners must not touch. */
  artifactRoot?(): string;
}
