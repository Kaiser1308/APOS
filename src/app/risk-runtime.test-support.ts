import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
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
export function cleanupRiskFixtures(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
}
export function riskFixture(format: 'exit' | 'sarif' = 'exit', result = 0) {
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
  // A risk Goal whose criteria need tests goes through a lock first; this fixture exercises the gate without one.
  const state: GoalState = {
    spec: { ...spec, acceptance: spec.acceptance.map(item => ({ ...item, proof: 'manual' as const })) },
    status: 'executing',
    selected: true,
    reviews: [],
    evidence: [],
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
  let setupReads = 0;
  const assurance = new AssuranceService({
    repo: dir,
    runner,
    inspector,
    loadSetup: s => {
      setupReads++;
      return loadPinnedSetup(dir, history, s.setupVersion, jsonCodec);
    },
    loadRiskPin: () => pin,
  });
  let waiting: string[] = [];
  const gate = new GateService(store, {
    inspector,
    artifactRoot: join(artifacts, 'reports'),
    sourceDigest: () => spec.source.sha256,
    assurance: {
      layerChecks: assurance.layerChecks.bind(assurance),
      prepareRisk: assurance.prepareRisk.bind(assurance),
      checks: () =>
        waiting.map(checkId => ({
          checkId,
          status: 'needs-human' as const,
          reason: 'waits for a decision',
          base: [],
          delivery: [],
          newFailures: [],
        })),
    },
  });
  return {
    dir,
    git,
    put,
    commit,
    state,
    gate,
    events,
    calls,
    base,
    inspector,
    pin,
    store,
    artifacts,
    assurance,
    setupReads: () => setupReads,
    waitFor: (...checkIds: string[]) => {
      waiting = checkIds;
    },
  };
}
