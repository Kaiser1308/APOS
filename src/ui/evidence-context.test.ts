import { expect, it } from 'vitest';
import { spec, gateReport, DELIVERY, BASE } from '../domain/fixtures.test-support.js';
import type { GoalState, PackageState } from '../domain/transitions.js';
import { evidenceContext } from './evidence-context.js';
const state = (): GoalState => ({ spec, status: 'draft', selected: false, evidence: [], reviews: [] });
const pkg = (): PackageState => ({
  spec: {
    id: 'WP-MAIN',
    goalId: spec.id,
    goalVersion: 1,
    version: 1,
    owner: 'recorded owner',
    outcome: 'Recorded delivery',
    scope: [],
    exclusions: [],
    dependencies: [],
    interfaces: [],
    acceptance: [],
    integration: 'recorded',
  },
  status: 'red',
  attempts: 1,
  submission: { commit: DELIVERY, base: BASE, by: 'recorded owner' },
  gate: gateReport(),
});
it('keeps request, no submission and pending approval separate', () => {
  const c = evidenceContext(state());
  expect(c.request).toMatchObject({ scope: spec.scope, exclusions: spec.exclusions, version: 1 });
  expect(c.deliveries).toEqual([]);
  expect(c.review.actor).toBe('Anh');
  expect(c.review.title).toContain('duyệt');
});
it('compares only recorded submission identities and does not treat a pending new run as current evidence', () => {
  const s = state();
  s.packages = { 'WP-MAIN': pkg() };
  expect(evidenceContext(s).deliveries[0]?.relation).toBe('same-commit');
  s.packages['WP-MAIN']!.submission!.commit = 'c'.repeat(40);
  expect(evidenceContext(s).deliveries[0]?.relation).toBe('different-commit');
  s.packages['WP-MAIN']!.submission!.commit = DELIVERY;
  s.packages['WP-MAIN']!.status = 'submitted';
  expect(evidenceContext(s).deliveries[0]?.relation).toBe('awaiting-check');
  delete s.packages['WP-MAIN']!.submission;
  expect(evidenceContext(s).deliveries[0]?.relation).toBe('unrecorded-submission');
});
it('retains missing close and integration conditions for verified records without granting acceptance', () => {
  const s = state();
  s.status = 'verified';
  s.setupVersion = 1;
  s.verifiedCommit = DELIVERY;
  s.gate = { ...gateReport(), setupVersion: 1 };
  const c = evidenceContext(s);
  expect(c.verifiedCommit).toBe(DELIVERY);
  expect(c.review.technicalIssues.join(' ')).toContain('close-stage');
  expect(c.review.title).not.toContain('hoàn thành');
});
