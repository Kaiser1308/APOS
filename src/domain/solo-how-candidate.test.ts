import { describe, expect, it } from 'vitest';
import { buildSoloHowCandidate } from './solo-how-candidate.js';
import { approval, proposal, spec } from './fixtures.test-support.js';
import { applyEvent, type GoalEvent, type GoalState } from './transitions.js';

let id = 0;
const event = (type: GoalEvent['type'], data?: unknown): GoalEvent => ({
  id: String(++id),
  goalId: spec.id,
  type,
  data,
  at: '2026-11-07T00:00:00.000Z',
});
function executing(): GoalState {
  let state = applyEvent(undefined, event('goal-drafted', spec));
  state = applyEvent(state, event('goal-approved', approval));
  state = applyEvent(state, event('goal-selected'));
  state = applyEvent(state, event('proposal-drafted', proposal));
  return applyEvent(state, event('proposal-approved'));
}

describe('Solo HOW candidate', () => {
  it('builds inspection state with candidate paths and stubs in both proposal and package without mutating the current state', () => {
    const state = executing();
    const input = {
      ...state.proposal!,
      version: 2,
      paths: ['src/new.ts'],
      stubPaths: ['src/new.ts'],
      entries: ['new'],
    };
    const candidate = buildSoloHowCandidate(state, input);
    expect(candidate.proposal).toEqual(input);
    expect(candidate.packages?.['WP-MAIN']?.spec).toMatchObject({ paths: ['src/new.ts'], stubPaths: ['src/new.ts'] });
    expect(state.proposal).toEqual(proposal);
    expect(candidate.spec).toEqual(state.spec);
  });
  it('refuses changes to the Goal contract, base, mode and acceptance mapping', () => {
    const state = executing();
    const current = state.proposal!;
    for (const changed of [
      { goalVersion: 2 },
      { id: 'OTHER' },
      { baseCommit: 'f'.repeat(40) },
      { mode: 'solo-phased' },
      { acceptanceMapping: [] },
    ])
      expect(() => buildSoloHowCandidate(state, { ...current, version: 2, ...changed })).toThrow();
  });
  it('refuses verified and pending states and stale proposal versions', () => {
    const state = executing();
    const next = { ...state.proposal!, version: 2 };
    expect(() => buildSoloHowCandidate({ ...state, status: 'verified' }, next)).toThrow();
    expect(() =>
      buildSoloHowCandidate(
        { ...state, pendingRevision: { commit: 'a'.repeat(40), reason: 'r', by: 'x', problems: [] } },
        next,
      ),
    ).toThrow();
    expect(() => buildSoloHowCandidate(state, state.proposal!)).toThrow();
  });
});
