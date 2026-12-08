import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { newEvent } from './events.js';
import { ExceptionService } from './exceptions.js';
import { PackageService } from './package-service.js';
import { cleanupRiskFixtures, riskFixture } from './risk-runtime.test-support.js';
import { INFRA_CHECK, SCOPE_CHECK } from '../domain/assurance.js';
import { spec } from '../domain/fixtures.test-support.js';
import { applyEvent, type GoalEvent } from '../domain/transitions.js';
import type { ExceptionKind } from '../domain/exceptions.js';

afterEach(cleanupRiskFixtures);

const PACKAGE = 'WP-MAIN';

/** The fixture with a log that applies what is appended, so submit and exception run as audited services. */
function audited(format: 'exit' | 'sarif' = 'exit') {
  const p = riskFixture(format);
  const append = (event: GoalEvent) => {
    Object.assign(p.state, applyEvent(p.state, event));
    p.events.push(event);
  };
  const store = { ...p.store, append };
  const packages = new PackageService(store, { gate: p.gate, repoPath: p.dir, inspector: p.inspector });
  const exceptions = new ExceptionService(store);
  return {
    ...p,
    item: () => p.state.packages![PACKAGE]!,
    submit: (head: string) => packages.submit(spec.id, PACKAGE, head, 'agent:lead'),
    approve: (kind: ExceptionKind) =>
      exceptions.approve(spec.id, { kind, ref: PACKAGE, reason: 'looked at it', by: 'agent:lead' }),
    ran: () => readFileSync(p.calls, 'utf8').trim().split('\n'),
    change: (path: string, text = 'a') => {
      p.put(path, text);
      return p.commit();
    },
  };
}

it.each([
  ['needs-human', SCOPE_CHECK],
  ['tests-infra', INFRA_CHECK],
] as const)('reuses the same plan after a %s approval and runs no tool', async (kind, checkId) => {
  const p = audited();
  p.waitFor(checkId);
  const head = p.change('auth/key');
  expect((await p.submit(head)).result).toBe('needs-human');
  const first = p.item().gate!.riskAssessment!.id;
  p.approve(kind);
  const diffs = vi.spyOn(p.inspector, 'files');
  const reads = p.setupReads();
  expect((await p.submit(head)).result).toBe('green');
  expect(p.ran()).toEqual(['auth']);
  expect(p.item().gate!.riskAssessment!.id).toBe(first);
  expect(diffs).toHaveBeenCalledTimes(1);
  expect(p.setupReads() - reads).toBe(1);
});

it('runs again without an approval, and an approval of one wait does not settle the other', async () => {
  const p = audited();
  p.waitFor(SCOPE_CHECK, INFRA_CHECK);
  const head = p.change('auth/key');
  await p.submit(head);
  await p.submit(head);
  expect(p.ran()).toEqual(['auth', 'auth']);
  p.approve('needs-human');
  expect((await p.submit(head)).result).toBe('needs-human');
  expect(p.ran()).toEqual(['auth', 'auth', 'auth']);
  // The scope approval still stands: the rerun in between recorded the same assessment.
  p.approve('tests-infra');
  expect((await p.submit(head)).result).toBe('green');
  expect(p.ran()).toEqual(['auth', 'auth', 'auth']);
});

it('runs a changed plan and never lets the earlier approval turn it green', async () => {
  const p = audited();
  p.waitFor(SCOPE_CHECK);
  const head = p.change('auth/key');
  await p.submit(head);
  p.approve('needs-human');
  p.item().spec.layers = { submit: ['L5'] };
  const diffs = vi.spyOn(p.inspector, 'files');
  const reads = p.setupReads();
  expect((await p.submit(head)).result).toBe('needs-human');
  expect(p.ran()).toEqual(['auth', 'auth', 'data']);
  expect(diffs).toHaveBeenCalledTimes(1);
  expect(p.setupReads() - reads).toBe(1);
  // Submitting once more must not pair the old approval with the new assessment.
  expect((await p.submit(head)).result).toBe('needs-human');
  p.approve('needs-human');
  const before = p.ran().length;
  expect((await p.submit(head)).result).toBe('green');
  expect(p.ran()).toHaveLength(before);
});

it('never revives from the log an approval the state has dropped', async () => {
  const p = audited();
  p.waitFor(SCOPE_CHECK);
  const head = p.change('auth/key');
  await p.submit(head);
  p.approve('needs-human');
  // What reopening a Solo Goal does: the approval leaves the state, its event stays in the log.
  p.state.exceptions = [];
  expect((await p.submit(head)).result).toBe('needs-human');
  expect((await p.submit(head)).result).toBe('needs-human');
  expect(p.ran()).toEqual(['auth', 'auth', 'auth']);
});

it('runs again rather than reuse a recorded gate without a risk assessment', async () => {
  const p = audited();
  p.waitFor(SCOPE_CHECK);
  const head = p.change('auth/key');
  await p.submit(head);
  p.approve('needs-human');
  delete p.item().gate!.riskAssessment;
  expect((await p.submit(head)).result).toBe('needs-human');
  expect(p.ran()).toEqual(['auth', 'auth']);
});

it('runs again after an effective floor reduction', async () => {
  const p = audited();
  p.waitFor(SCOPE_CHECK);
  const head = p.change('auth/key');
  await p.submit(head);
  p.approve('needs-human');
  p.events.push(
    newEvent(spec.id, 'exception-approved', {
      kind: 'floor-reduced',
      ref: `${PACKAGE}:submit:L2`,
      commit: p.base,
      reason: 'later reduction',
      by: 'agent:lead',
    }),
  );
  Object.assign(p.state, applyEvent(p.state, p.events.at(-1)!));
  expect((await p.submit(head)).result).toBe('needs-human');
  expect(p.ran()).toEqual(['auth', 'auth']);
});

it('reads the diff and the setup once when the preview cannot prove the plan', async () => {
  const p = audited();
  p.waitFor(SCOPE_CHECK);
  const head = p.change('auth/key');
  await p.submit(head);
  p.approve('needs-human');
  p.pin.sha256 = 'f'.repeat(64);
  p.pin.version = 2;
  const diffs = vi.spyOn(p.inspector, 'files');
  const reads = p.setupReads();
  expect((await p.submit(head)).result).toBe('unverifiable');
  expect(diffs).toHaveBeenCalledTimes(1);
  expect(p.setupReads() - reads).toBe(1);
});

it('does not reuse a report whose required risk tool did not pass', async () => {
  const p = audited('sarif');
  p.waitFor(SCOPE_CHECK);
  const head = p.change('auth/key');
  await p.submit(head);
  // An unverifiable scanner leaves the report unverifiable; force the stored verdict to the reusable one.
  p.item().gate!.result = 'needs-human';
  p.approve('needs-human');
  const diffs = vi.spyOn(p.inspector, 'files');
  expect((await p.submit(head)).result).toBe('unverifiable');
  expect(diffs).toHaveBeenCalledTimes(1);
});

it('reuses a tier kept from earlier evidence only with the ordinary approval', async () => {
  const p = audited();
  const elevated = p.change('auth/key');
  p.waitFor(SCOPE_CHECK);
  await p.submit(elevated);
  p.git('rm', '-q', 'auth/key');
  const narrowed = p.change('docs/readme', 'b');
  await p.submit(narrowed);
  expect(p.item().gate!.riskAssessment).toMatchObject({ tier: 'high', tags: ['auth'] });
  expect(p.item().gate!.riskAssessment!.priorEventIds).toHaveLength(1);
  await p.submit(narrowed);
  expect(p.ran()).toEqual(['auth', 'auth', 'auth']);
  p.approve('needs-human');
  expect((await p.submit(narrowed)).result).toBe('green');
  expect(p.ran()).toEqual(['auth', 'auth', 'auth']);
});

it('keeps legacy reuse: no preview, setup read or diff', async () => {
  const p = audited();
  delete p.state.risk;
  p.waitFor(SCOPE_CHECK);
  const head = p.change('docs/readme', 'b');
  // v3 setup refuses a Goal without risk, so record the legacy gate as a v2 setup would have.
  const report = p.gate.runPackage(spec.id, PACKAGE, p.dir, head, p.base);
  Object.assign(p.item(), {
    status: 'needs-human',
    submission: { commit: head, base: p.base, by: 'agent:lead' },
    gate: { ...report, result: 'needs-human', checks: report.checks.filter(check => check.checkId === SCOPE_CHECK) },
  });
  p.approve('needs-human');
  const preview = vi.spyOn(p.gate, 'previewPackageRisk');
  const diffs = vi.spyOn(p.inspector, 'files');
  const reads = p.setupReads();
  expect((await p.submit(head)).result).toBe('green');
  expect(preview).not.toHaveBeenCalled();
  expect(diffs).not.toHaveBeenCalled();
  expect(p.setupReads()).toBe(reads);
});
