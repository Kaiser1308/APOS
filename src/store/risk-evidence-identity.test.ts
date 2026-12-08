import { expect, it } from 'vitest';
import { finalizeRiskEvidence, prepareRiskEvidence } from '../app/risk-evidence.js';
import { riskEvidenceId } from '../domain/risk-gate-append.js';
import { parseSetupObject } from '../domain/project-setup.js';
import { spec } from '../domain/fixtures.test-support.js';
import type { GoalState } from '../domain/transitions.js';

it('shares the exact canonical identity of app-finalized evidence', () => {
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
  expect(riskEvidenceId(body)).toBe(id);
});
