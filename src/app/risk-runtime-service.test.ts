import { afterEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { cleanupRiskFixtures, riskFixture } from './risk-runtime.test-support.js';
import { GateService } from './gate-service.js';
import { spec } from '../domain/fixtures.test-support.js';

afterEach(cleanupRiskFixtures);

it('runs only matched scanner, retains red risk on narrowed retry, and closes with retained tag', () => {
  const p = riskFixture('exit', 1);
  p.put('auth/key', 'secret');
  const head = p.commit();
  const first = p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, head, p.base);
  expect(first.result).toBe('red');
  expect(first.riskAssessment).toMatchObject({ tier: 'high', tags: ['auth'] });
  expect(readFileSync(p.calls, 'utf8').trim().split('\n')).toEqual(['auth']);
  p.events.push({
    id: 'red',
    goalId: spec.id,
    type: 'package-gate-recorded',
    at: 't',
    data: { packageId: 'WP-MAIN', report: first },
  });
  rmSync(join(p.dir, 'auth/key'));
  p.put('docs/readme', 'b');
  const next = p.commit();
  const retry = p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, next, p.base);
  expect(retry.riskAssessment).toMatchObject({ tier: 'high', tags: ['auth'], priorEventIds: ['red'] });
  p.state.status = 'verified';
  p.state.verifiedCommit = next;
  const close = p.gate.runClose(spec.id, p.dir);
  expect(close?.result).toBe('red');
  expect(close?.riskAssessment?.tags).toEqual(['auth']);
  expect(readFileSync(p.calls, 'utf8').trim().split('\n')).toEqual(['auth', 'auth', 'auth']);
});

it('fails closed when a risk-required scanner produces no report', () => {
  const p = riskFixture('sarif');
  p.put('auth/key', 'secret');
  const head = p.commit();
  const report = p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, head, p.base);
  expect(report.result).toBe('unverifiable');
  expect(report.checks.find(check => check.checkId === 'system.L5.auth')?.status).toBe('unverifiable');
});

it('executes both scanners for combined impact and preserves close proof outside the floor', () => {
  const p = riskFixture();
  p.state.spec = {
    ...spec,
    acceptance: [{ ...spec.acceptance[0]!, scan: { tool: 'system.L4.proof', failOn: 'error' } }],
  };
  p.put('auth/key', 'a');
  p.put('data/schema', 'b');
  const head = p.commit();
  const report = p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, head, p.base);
  expect(report.result).toBe('green');
  expect(report.riskAssessment?.tags).toEqual(['auth', 'migration']);
  p.events.push({
    id: 'green',
    goalId: spec.id,
    type: 'package-gate-recorded',
    at: 't',
    data: { packageId: 'WP-MAIN', report },
  });
  p.state.status = 'verified';
  p.state.verifiedCommit = head;
  const close = p.gate.runClose(spec.id, p.dir);
  expect(close?.checks.find(check => check.checkId === 'system.L4.proof')?.status).toBe('pass');
  expect(readFileSync(p.calls, 'utf8').trim().split('\n')).toEqual(['auth', 'data', 'proof', 'auth', 'data']);
});

it('reuses the canonical changed file diff for the same pair', () => {
  const p = riskFixture();
  p.put('auth/key', 'a');
  const head = p.commit();
  const files = vi.spyOn(p.inspector, 'files');
  expect(p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, head, p.base).result).toBe('green');
  expect(files).toHaveBeenCalledTimes(1);
});

it('blocks submit and close when the approved setup blob does not match the pin', () => {
  const p = riskFixture();
  p.put('auth/key', 'a');
  const head = p.commit();
  p.pin.sha256 = 'f'.repeat(64);
  const submit = p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, head, p.base);
  expect(submit.checks).toContainEqual(expect.objectContaining({ checkId: 'APOS-RISK', status: 'unverifiable' }));
  p.state.status = 'verified';
  p.state.verifiedCommit = head;
  const close = p.gate.runClose(spec.id, p.dir);
  expect(close?.checks).toContainEqual(expect.objectContaining({ checkId: 'APOS-RISK', status: 'unverifiable' }));
});

it('blocks when a risk diff cannot be read', () => {
  const p = riskFixture();
  p.put('auth/key', 'a');
  const head = p.commit();
  vi.spyOn(p.inspector, 'files').mockImplementation(() => {
    throw new Error('unreadable diff');
  });
  const report = p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, head, p.base);
  expect(report.result).toBe('unverifiable');
  expect(report.riskAssessment?.problems.join(' ')).toContain('unreadable diff');
});

it('returns a blocking close report when risk machinery is unavailable', () => {
  const p = riskFixture();
  p.state.status = 'verified';
  p.state.verifiedCommit = p.base;
  const gate = new GateService(p.store, {
    inspector: p.inspector,
    artifactRoot: p.artifacts,
    sourceDigest: () => spec.source.sha256,
  });
  const report = gate.runClose(spec.id, p.dir);
  expect(report?.result).toBe('unverifiable');
  expect(report?.checks).toContainEqual(expect.objectContaining({ checkId: 'APOS-RISK', status: 'unverifiable' }));
});

it('integrates risk across package scopes and records the captured event digest', () => {
  const p = riskFixture('exit', 1);
  p.put('auth/key', 'a');
  const firstHead = p.commit();
  const packageReport = p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, firstHead, p.base);
  p.events.push({
    id: 'prior-red',
    goalId: spec.id,
    type: 'package-gate-recorded',
    at: 't',
    data: { packageId: 'WP-MAIN', report: packageReport },
  });
  rmSync(join(p.dir, 'auth/key'));
  p.put('docs/readme', 'changed');
  const head = p.commit();
  p.state.spec = { ...spec, checks: [] };
  p.state.proposal = { ...p.state.proposal!, mode: 'multi-wp' };
  const report = p.gate.run(spec.id, p.dir, { deliveryCommit: head, baseCommit: p.base });
  expect(report.riskAssessment).toMatchObject({
    phase: 'integrate',
    tier: 'high',
    tags: ['auth'],
    priorEventIds: ['prior-red'],
  });
  expect(report.checks.find(check => check.checkId === 'system.L5.auth')?.status).toBe('fail');
  expect(report.checks.some(check => check.checkId === 'APOS-INVENTORY')).toBe(true);
  expect((p.events.at(-1)?.data as { expectedGoalEventsDigest?: string }).expectedGoalEventsDigest).toBe(
    createHash('sha256')
      .update(JSON.stringify(['prior-red']))
      .digest('hex'),
  );
});

it('assesses the first target parent, verified commit and plan base after a real merge', () => {
  const p = riskFixture();
  p.git('checkout', '-qb', 'feature');
  p.put('auth/key', 'a');
  const verified = p.commit();
  p.git('checkout', '-q', '-b', 'target', p.base);
  p.put('data/schema', 'b');
  const target = p.commit();
  p.git('merge', '--no-ff', '-qm', 'merge feature', 'feature');
  const merged = p.git('rev-parse', 'HEAD');
  p.state.status = 'verified';
  p.state.verifiedCommit = verified;
  p.state.merge = { sourceRef: 'feature', targetBranch: 'target', mergeCommit: merged };
  p.state.spec = { ...spec, checks: [] };
  const diffs = vi.spyOn(p.inspector, 'files');
  const report = p.gate.runPostMerge(spec.id, p.dir);
  expect(diffs).toHaveBeenCalledTimes(3);
  expect(report.riskAssessment).toMatchObject({ phase: 'post-merge', tags: ['auth', 'migration'] });
  expect(report.riskAssessment?.pairs).toEqual(
    [
      { base: p.base, head: merged },
      { base: verified, head: merged },
      { base: target, head: merged },
    ].sort((a, b) => a.base.localeCompare(b.base)),
  );
  expect(readFileSync(p.calls, 'utf8').trim().split('\n')).toEqual(['auth', 'data']);
  expect((p.events.at(-1)?.data as { expectedGoalEventsDigest?: string }).expectedGoalEventsDigest).toBe(
    createHash('sha256').update('[]').digest('hex'),
  );
});

it('rejects direct delivery gates for an opted-in solo Goal', () => {
  const p = riskFixture();
  p.state.spec = { ...spec, checks: [] };
  p.put('docs/readme', 'x');
  const head = p.commit();
  expect(() => p.gate.run(spec.id, p.dir, { deliveryCommit: head, baseCommit: p.base })).toThrow(/package/i);
});

it('retains an unverifiable package assessment when integration reruns the required scanner', () => {
  const p = riskFixture('sarif');
  p.put('auth/key', 'a');
  const first = p.commit();
  const report = p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, first, p.base);
  expect(report.result).toBe('unverifiable');
  p.events.push({
    id: 'unverifiable',
    goalId: spec.id,
    type: 'package-gate-recorded',
    at: 't',
    data: { packageId: 'WP-MAIN', report },
  });
  rmSync(join(p.dir, 'auth/key'));
  p.put('docs/readme', 'b');
  const head = p.commit();
  p.state.spec = { ...spec, checks: [] };
  p.state.proposal = { ...p.state.proposal!, mode: 'multi-wp' };
  const result = p.gate.run(spec.id, p.dir, { deliveryCommit: head, baseCommit: p.base });
  expect(result.riskAssessment).toMatchObject({ tags: ['auth'], priorEventIds: ['unverifiable'] });
  expect(result.checks.find(check => check.checkId === 'system.L5.auth')?.status).toBe('unverifiable');
});

it('does not pre-read risk setup for a legacy Goal and refuses v3 without activation', () => {
  const p = riskFixture();
  delete p.state.risk;
  p.put('docs/readme', 'b');
  const head = p.commit();
  const prepare = vi.fn(p.assurance.prepareRisk.bind(p.assurance));
  const gate = new GateService(p.store, {
    inspector: p.inspector,
    artifactRoot: p.artifacts,
    sourceDigest: () => spec.source.sha256,
    assurance: { prepareRisk: prepare, layerChecks: p.assurance.layerChecks.bind(p.assurance), checks: () => [] },
  });
  const report = gate.runPackage(spec.id, 'WP-MAIN', p.dir, head, p.base);
  expect(prepare).not.toHaveBeenCalled();
  expect(report.checks).toContainEqual(expect.objectContaining({ checkId: 'APOS-RISK', status: 'unverifiable' }));
  p.state.status = 'verified';
  p.state.verifiedCommit = head;
  const close = gate.runClose(spec.id, p.dir);
  expect(close?.checks).toContainEqual(expect.objectContaining({ checkId: 'APOS-RISK', status: 'unverifiable' }));
});
