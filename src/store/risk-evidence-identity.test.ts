import { expect, it } from 'vitest';
import { finalizeRiskEvidence, prepareRiskEvidence } from '../app/risk-evidence.js';
import { riskEvidenceId } from '../domain/risk-evidence.js';
import { parseSetupObject } from '../domain/project-setup.js';
import { spec } from '../domain/fixtures.test-support.js';
import type { GoalState } from '../domain/transitions.js';

it('computes the canonical identity of app-finalized evidence', () => {
  const parsed = parseSetupObject({
    schemaVersion: 3,
    parts: { app: { root: '.', layers: {} } },
    riskPolicy: { lightPaths: ['docs/**'], minimums: {}, tags: {}, rules: [], signals: {} },
  });
  if (parsed.version !== 3) throw new Error('v3 expected');
  const commit = 'a'.repeat(40);
  const state: GoalState = { spec, status: 'executing', selected: true, evidence: [], reviews: [], setupVersion: 1 };
  const prepared = prepareRiskEvidence({
    setup: parsed.setup,
    pin: { version: 1, commit, sha256: 'b'.repeat(64) },
    state,
    events: [],
    phase: 'submit',
    scope: 'WP-MAIN',
    executionIdentity: '1',
    proposal: { level: 'normal', reason: 'default' },
    diff: { pairs: [{ base: commit, head: 'c'.repeat(40) }], paths: ['docs/readme'], excluded: [], problems: [] },
    flags: [],
  });
  const evidence = finalizeRiskEvidence(prepared, { stage: 'submit', runs: [], skipped: [] }, []);
  const { id, ...body } = evidence;
  expect(id).toMatch(/^[0-9a-f]{64}$/);
  expect(riskEvidenceId(body)).toBe('e1a16ed93900e9d4d55916a0aea8f346f3b987b49a7a0de826c58e0411dd7108');
});
