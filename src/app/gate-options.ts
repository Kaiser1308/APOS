import type { CommitInspector } from '../ports/commit-inspector.js';
import type { WorkspaceFactory } from './gate-workspace.js';
import type { CommandExecutor } from './shell-executor.js';
import type { AssuranceService } from './assurance-service.js';
import type { HistoricalCheck } from './historical-gate.js';

export type GateOptions = {
  inspector?: CommitInspector;
  workspaces?: WorkspaceFactory;
  executor?: CommandExecutor;
  /** Logs live outside the managed repo so owners cannot edit or commit them. */
  artifactRoot?: string;
  sourceDigest?: (repoPath: string, goalId: string) => string | undefined;
  /** The locked-tests, inventory and scope checks of a package gate; without it a gate runs the Goal's checks only. */
  assurance?: Pick<AssuranceService, 'checks' | 'layerChecks'> & Partial<Pick<AssuranceService, 'prepareRisk'>>;
  now?: () => string;
  historical?: HistoricalCheck;
};
