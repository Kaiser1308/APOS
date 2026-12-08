import { afterEach, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { GateService } from './gate-service.js';
import { AssuranceService } from './assurance-service.js';
import { ToolRunner } from './layer-runner.js';
import { loadPinnedSetup } from './pinned-setup.js';
import { GitCommitInspector } from './integration.js';
import { jsonCodec } from '../domain/setup-codec.js';
import { proposal, spec } from '../domain/fixtures.test-support.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { SetupApproved } from '../domain/setup-history.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function fixture(format: 'exit' | 'sarif' = 'exit', result = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'apos-risk-service-'));
  dirs.push(dir);
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const commit = () => {
    git('add', '-A');
    git('commit', '-qm', 'test');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  git('config', 'user.email', 'risk@example.test');
  git('config', 'user.name', 'Risk Test');
  const artifacts = mkdtempSync(join(tmpdir(), 'apos-risk-artifacts-'));
  dirs.push(artifacts);
  const calls = join(artifacts, 'calls');
  const command = (name: string) => `node scan.cjs ${calls} ${name} ${result}`;
  const document = JSON.stringify({
    schemaVersion: 3,
    parts: { app: { root: '.', layers: {} } },
    floor: { submit: [], integrate: [], close: [] },
    system: {
      L4: [{ id: 'proof', command: `node proof.cjs {report} ${calls}`, format: 'sarif' }],
      L5: [
        { id: 'auth', command: command('auth'), format },
        { id: 'data', command: command('data'), format: 'exit' },
      ],
    },
    riskPolicy: {
      lightPaths: ['docs/**'],
      minimums: {},
      tags: {
        auth: {
          tier: 'high',
          checks: { submit: ['system.L5.auth'], integrate: ['system.L5.auth'], close: ['system.L5.auth'] },
        },
        migration: {
          tier: 'high',
          checks: { submit: ['system.L5.data'], integrate: ['system.L5.data'], close: ['system.L5.data'] },
        },
      },
      rules: [
        { id: 'auth', tags: ['auth'], when: { paths: ['auth/**'] } },
        { id: 'data', tags: ['migration'], when: { paths: ['data/**'] } },
      ],
      signals: {},
    },
  });
  put('.apos/project.yaml', document);
  put(
    'scan.cjs',
    "require('fs').appendFileSync(process.argv[2], process.argv[3] + '\\n'); process.exitCode = Number(process.argv[4]);",
  );
  put(
    'proof.cjs',
    "require('fs').writeFileSync(process.argv[2], JSON.stringify({ runs: [{ tool: { driver: { name: 'proof' } }, results: [] }] })); require('fs').appendFileSync(process.argv[3], 'proof\\n');",
  );
  put('docs/readme', 'a');
  const base = commit();
  const pin: SetupApproved = {
    version: 1,
    commit: base,
    sha256: createHash('sha256').update(document).digest('hex'),
    confirmation: { by: 'human' },
  };
  const history = { probes: [], approvals: [pin] };
  const inspector = new GitCommitInspector();
  const state: GoalState = {
    spec,
    status: 'executing',
    selected: true,
    reviews: [],
    setupVersion: 1,
    risk: { level: 'light', reason: 'small' },
    proposal: { ...proposal, baseCommit: base },
    packages: {
      'WP-MAIN': {
        status: 'pending',
        attempts: 0,
        spec: {
          id: 'WP-MAIN',
          goalId: spec.id,
          goalVersion: spec.version,
          version: 1,
          owner: 'lead',
          outcome: 'change',
          scope: ['all'],
          exclusions: [],
          dependencies: [],
          interfaces: ['api'],
          acceptance: [{ id: 'AC-1', text: 'works' }],
          integration: 'test',
        },
      },
    },
  };
  const events: GoalEvent[] = [];
  const store: GoalRepository = {
    getGoal: () => state,
    listGoals: () => [state],
    events: () => events,
    append: event => {
      events.push(event);
    },
  };
  const runner = new ToolRunner(dir, { artifactRoot: join(artifacts, 'runs') });
  const assurance = new AssuranceService({
    repo: dir,
    runner,
    inspector,
    loadSetup: s => loadPinnedSetup(dir, history, s.setupVersion, jsonCodec),
    loadRiskPin: () => pin,
  });
  const gate = new GateService(store, {
    inspector,
    artifactRoot: join(artifacts, 'reports'),
    sourceDigest: () => spec.source.sha256,
    assurance: {
      layerChecks: assurance.layerChecks.bind(assurance),
      prepareRisk: assurance.prepareRisk.bind(assurance),
      checks: () => [],
    },
  });
  return { dir, git, put, commit, state, gate, events, calls, base, inspector, pin, store, artifacts, assurance };
}

it('runs only matched scanner, retains red risk on narrowed retry, and closes with retained tag', () => {
  const p = fixture('exit', 1);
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
  const p = fixture('sarif');
  p.put('auth/key', 'secret');
  const head = p.commit();
  const report = p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, head, p.base);
  expect(report.result).toBe('unverifiable');
  expect(report.checks.find(check => check.checkId === 'system.L5.auth')?.status).toBe('unverifiable');
});

it('executes both scanners for combined impact and preserves close proof outside the floor', () => {
  const p = fixture();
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
  const p = fixture();
  p.put('auth/key', 'a');
  const head = p.commit();
  const files = vi.spyOn(p.inspector, 'files');
  expect(p.gate.runPackage(spec.id, 'WP-MAIN', p.dir, head, p.base).result).toBe('green');
  expect(files).toHaveBeenCalledTimes(1);
});

it('blocks submit and close when the approved setup blob does not match the pin', () => {
  const p = fixture();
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
  const p = fixture();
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
  const p = fixture();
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
  const p = fixture('exit', 1);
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
  const p = fixture();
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
  const p = fixture();
  p.state.spec = { ...spec, checks: [] };
  p.put('docs/readme', 'x');
  const head = p.commit();
  expect(() => p.gate.run(spec.id, p.dir, { deliveryCommit: head, baseCommit: p.base })).toThrow(/package/i);
});

it('retains an unverifiable package assessment when integration reruns the required scanner', () => {
  const p = fixture('sarif');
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
  const p = fixture();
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
