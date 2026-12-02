import { parseExecutionProposal, type ExecutionProposal } from './contracts.js';
import { UserError } from './errors.js';
import type { GoalState } from './transitions.js';

/** A candidate only for inspection; it never activates a plan or changes the journal. */
export function buildSoloHowCandidate(state: GoalState, value: unknown): GoalState {
  const current = state.proposal;
  const item = state.packages?.['WP-MAIN'];
  if (
    state.status !== 'executing' ||
    !current ||
    current.mode === 'multi-wp' ||
    !item ||
    state.pendingRevision ||
    state.mergeAuthorization ||
    state.merge
  )
    throw new UserError('An executing Solo Goal without pending revision or merge is required');
  const candidate = parseExecutionProposal(value);
  if (candidate.version <= current.version) throw new UserError('Proposal version must advance');
  const fixed = (proposal: ExecutionProposal) => {
    const { version, approach, paths, stubPaths, entries, ...rest } = proposal;
    void version;
    void approach;
    void paths;
    void stubPaths;
    void entries;
    return rest;
  };
  if (JSON.stringify(fixed(candidate)) !== JSON.stringify(fixed(current)))
    throw new UserError('Solo HOW candidate changes fields outside the permitted HOW');
  const { paths: oldPaths, stubPaths: oldStubs, ...packageSpec } = item.spec;
  void oldPaths;
  void oldStubs;
  return {
    ...state,
    proposal: candidate,
    packages: {
      ...state.packages,
      'WP-MAIN': {
        ...item,
        spec: {
          ...packageSpec,
          interfaces: [`${candidate.id}@v${candidate.version}`],
          ...(candidate.paths ? { paths: candidate.paths } : {}),
          ...(candidate.stubPaths ? { stubPaths: candidate.stubPaths } : {}),
        },
      },
    },
  };
}
