import { afterEach, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runCli } from '../cli.js';
import { AssuranceService } from '../app/assurance-service.js';
import { newEvent } from '../app/events.js';
import { GateService } from '../app/gate-service.js';
import { GitCommitInspector } from '../app/integration.js';
import { ToolRunner } from '../app/layer-runner.js';
import { PackageService } from '../app/package-service.js';
import { loadPinnedSetup } from '../app/pinned-setup.js';
import { proposal, sourceText, spec } from '../domain/fixtures.test-support.js';
import { yamlCodec } from '../domain/setup-codec.js';
import { ProjectJournal } from '../store/journal.js';
import type { GoalState } from '../domain/transitions.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

// The scanner logs the tool actually executed, outside all temporary Git worktrees.
// L1 emits a real JUnit report for the independent inventory check.
const script = `const fs = require('node:fs');
const [tool, report, log] = process.argv.slice(2);
if (tool === 'unit') fs.writeFileSync(report, '<testsuite name="fixture"><testcase classname="fixture" name="unit"/></testsuite>');
else if (tool !== 'proof') {
  fs.appendFileSync(log, tool + '\\n');
  if (tool === 'auth' && fs.existsSync('src/auth/deny')) process.exitCode = 1;
}
`;

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'apos-risk-acceptance-'));
  roots.push(root);
  const repo = join(root, 'repo');
  const home = join(root, 'controller');
  const log = join(root, 'tools.log');
  mkdirSync(repo);
  const gitEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'no-global-config') };
  execFileSync('git', ['init', '-q', '-b', 'main', repo], { env: gitEnv });
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repo, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@local.invalid', ...args], {
      encoding: 'utf8',
      env: gitEnv,
    }).trim();
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.autocrlf', 'false');
  git('config', 'core.hooksPath', join(root, 'no-hooks'));
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  };
  const commit = (message: string) => {
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  const invoke = (...args: string[]) =>
    runCli(['--repo', repo, ...args], {
      home,
      write: () => {},
      writeError: () => {},
      io: { isTTY: false, prompt: () => Promise.reject(new Error('fixture has no terminal')) },
    });
  await invoke('init');
  write('tools.cjs', script);
  write('src/auth/policy.txt', 'base\n');
  write('src/migrations/data.txt', 'base\n');
  write('docs/guide.md', 'base\n');
  const scanner = (id: string) => ({
    id,
    command: `node tools.cjs ${id} unused ${JSON.stringify(log.replaceAll('\\', '/'))}`,
    format: 'exit',
  });
  const common = {
    parts: {
      app: { root: '.', layers: { L1: [{ id: 'unit', command: 'node tools.cjs unit {report}', format: 'junit' }] } },
    },
    system: { L5: [scanner('auth'), scanner('data')] },
    floor: { submit: [], integrate: [], close: [] },
  };
  const checks = (tool: string) => ({ submit: [`system.L5.${tool}`], close: [`system.L5.${tool}`] });
  const configs = [
    { ...common, schemaVersion: 2 },
    {
      ...common,
      schemaVersion: 3,
      riskPolicy: {
        lightPaths: ['docs/**'],
        minimums: {},
        tags: { auth: { tier: 'high', checks: checks('auth') }, migration: { tier: 'high', checks: checks('data') } },
        rules: [
          { id: 'auth-path', tags: ['auth'], when: { paths: ['src/auth/**'] } },
          { id: 'migration-path', tags: ['migration'], when: { paths: ['src/migrations/**'] } },
        ],
        signals: {},
      },
    },
  ];
  for (const [index, config] of configs.entries()) {
    const text = yamlCodec.stringify(config);
    write('.apos/project.yaml', text);
    const setupCommit = commit(`setup ${index + 1}`);
    const sha256 = createHash('sha256').update(text).digest('hex');
    const opened = ProjectJournal.open(repo, home, newEvent);
    try {
      opened.journal.appendProjectEvent({
        id: `probe-${index}`,
        type: 'setup-probed',
        at: new Date().toISOString(),
        data: { sha256, commit: setupCommit, ok: true, results: [] },
      });
      opened.journal.appendProjectEvent({
        id: `approval-${index}`,
        type: 'setup-approved',
        at: new Date().toISOString(),
        data: { sha256, commit: setupCommit, version: index + 1, confirmation: { by: 'human' } },
      });
    } finally {
      opened.close();
    }
  }
  const base = git('rev-parse', 'HEAD');
  const goal = {
    ...spec,
    acceptance: [{ ...spec.acceptance[0], proof: 'manual', checkIds: ['CHK-1', 'CHK-MANUAL'] }],
    checks: [
      { ...spec.checks[0], command: 'node tools.cjs proof' },
      {
        id: 'CHK-MANUAL',
        kind: 'manual',
        procedure: 'Review the fixture change',
        expectedResult: 'The scoped change is present',
      },
    ],
  };
  writeFileSync(join(root, 'source.md'), sourceText);
  writeFileSync(join(root, 'goal.json'), JSON.stringify(goal));
  await invoke('goal', 'create', '--file', join(root, 'goal.json'), '--source', join(root, 'source.md'));
  const approve = (...extra: string[]) =>
    invoke(
      'goal',
      'approve',
      spec.id,
      '--size',
      'M',
      '--max-minutes',
      '240',
      '--max-attempts',
      '3',
      '--on-behalf',
      'fixture',
      ...extra,
    );
  const state = () => {
    const opened = ProjectJournal.open(repo, home, newEvent);
    try {
      return opened.journal.getGoal(spec.id);
    } finally {
      opened.close();
    }
  };
  const events = () => {
    const opened = ProjectJournal.open(repo, home, newEvent);
    try {
      return opened.journal.events(spec.id).map(event => event.type);
    } finally {
      opened.close();
    }
  };
  const delivery = (paths: string | string[], content: string) => {
    git('checkout', '-q', '--detach', base);
    const files = Array.isArray(paths) ? paths : [paths];
    for (const path of files) write(path, content);
    git('add', '--', ...files);
    git('commit', '-qm', `change ${files.join(' and ')}`);
    return git('rev-parse', 'HEAD');
  };
  const execute = async (heads: string[]) => {
    const opened = ProjectJournal.open(repo, home, newEvent);
    try {
      const journal = opened.journal;
      journal.append(newEvent(spec.id, 'goal-selected'));
      journal.append(
        newEvent(spec.id, 'proposal-drafted', { ...proposal, baseCommit: base, paths: ['src/**', 'docs/**'] }),
      );
      journal.append(newEvent(spec.id, 'proposal-approved', { by: 'fixture', testing: false }));
      const inspector = new GitCommitInspector();
      const artifactRoot = join(root, 'artifacts');
      const runner = new ToolRunner(repo, { artifactRoot });
      const assuranceDeps = {
        repo,
        runner,
        inspector,
        loadSetup: (current: GoalState) =>
          loadPinnedSetup(repo, journal.setupHistory(), current.setupVersion, yamlCodec),
        loadRiskPin: (current: GoalState) =>
          journal.setupHistory().approvals.find(pin => pin.version === current.setupVersion),
      };
      const assurance = new AssuranceService(assuranceDeps);
      const gate = new GateService(journal, { artifactRoot, assurance, inspector });
      const packages = new PackageService(journal, { gate, repoPath: repo, inspector });
      const reports = [];
      for (const head of heads) {
        writeFileSync(log, '');
        gate.confirmManual(spec.id, {
          checkId: 'CHK-MANUAL',
          deliveryCommit: head,
          by: 'fixture-reviewer',
          note: 'Reviewed this fixture commit',
        });
        await packages.submit(spec.id, 'WP-MAIN', head, 'fixture-worker');
        reports.push({
          gate: journal.getGoal(spec.id)?.packages?.['WP-MAIN']?.gate,
          calls: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean),
        });
      }
      return reports;
    } finally {
      opened.close();
    }
  };
  return { approve, state, events, delivery, execute };
}

it('uses the legacy approved setup by default and opts into v3 only by explicit version', async () => {
  const legacy = await fixture();
  await legacy.approve();
  expect(legacy.state()?.setupVersion).toBe(1);
  expect(legacy.events()).toContain('goal-approved');
  expect(legacy.events()).not.toContain('risk-goal-approved');
  const risk = await fixture();
  await risk.approve('--setup-version', '2');
  expect(risk.state()?.setupVersion).toBe(2);
  expect(risk.events()).toContain('risk-goal-approved');
});

it.each([
  ['src/auth/policy.txt', 'auth', 'data'],
  ['src/migrations/data.txt', 'data', 'auth'],
])('executes only the risk scanner for %s during actual submit', async (path, relevant, unrelated) => {
  const p = await fixture();
  await p.approve('--setup-version', '2');
  const [result] = await p.execute([p.delivery(path, 'changed\n')]);
  expect(result?.gate?.result).toBe('green');
  expect(result?.calls).toEqual([relevant]);
  expect(result?.gate).toMatchObject({ riskAssessment: { tier: 'high', tools: [`system.L5.${relevant}`] } });
  expect(result?.calls).not.toContain(unrelated);
});

it('blocks a failing risk tool and keeps its obligation on a narrower retry', async () => {
  const p = await fixture();
  await p.approve('--setup-version', '2');
  const red = p.delivery('src/auth/deny', 'deny\n');
  const narrow = p.delivery('docs/guide.md', 'updated\n');
  const [first, retry] = await p.execute([red, narrow]);
  expect(first?.gate?.result).toBe('red');
  expect(first?.calls).toEqual(['auth']);
  expect(first?.gate).toMatchObject({ riskAssessment: { tier: 'high', tags: ['auth'], tools: ['system.L5.auth'] } });
  expect(first?.calls).not.toContain('data');
  expect(retry?.gate?.result).toBe('green');
  expect(retry?.calls).toEqual(['auth']);
  expect(retry?.gate).toMatchObject({ riskAssessment: { tier: 'high', tags: ['auth'], tools: ['system.L5.auth'] } });
  expect(retry?.calls).not.toContain('data');
});

it('executes both scanners when both risk paths change', async () => {
  const p = await fixture();
  await p.approve('--setup-version', '2');
  const [result] = await p.execute([p.delivery(['src/auth/policy.txt', 'src/migrations/data.txt'], 'changed\n')]);
  expect(result?.gate?.result).toBe('green');
  expect(result?.calls).toEqual(['auth', 'data']);
  expect(result?.gate).toMatchObject({
    riskAssessment: { tier: 'high', tags: ['auth', 'migration'], tools: ['system.L5.auth', 'system.L5.data'] },
  });
});
