import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../cli.js';
import { ProjectJournal } from '../store/journal.js';
import { MergeService } from '../app/merge.js';
import { newEvent } from '../app/events.js';
import { proposal, sourceText, spec as baseSpec } from '../domain/fixtures.test-support.js';
import type { GoalSpec } from '../domain/contracts.js';

/** Whole Goals through the CLI on a scratch Git repo: no Orca, no agent, no controller. Human commands use --on-behalf. */
const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const check = (id: string, file: string) => ({
  id,
  kind: 'command' as const,
  command: `node ${file}`,
  expect: 'pass' as const,
  runs: 1,
  timeoutMs: 60_000,
  env: {},
});
const exists = (file: string) => `process.exit(require('fs').existsSync('${file}') ? 0 : 1);`;

async function project(spec: GoalSpec, harness: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'apos-e2e-'));
  const home = mkdtempSync(join(tmpdir(), 'apos-e2e-home-'));
  const artifacts = mkdtempSync(join(tmpdir(), 'apos-e2e-art-'));
  dirs.push(dir, home, artifacts);
  execFileSync('git', ['init', '-q', dir]);
  writeFileSync(join(dir, '.git', 'info', 'exclude'), '*.json\nbrief.md\n');
  for (const [name, content] of Object.entries(harness)) writeFileSync(join(dir, name), content);
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('add', '-A');
  git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'commit', '-qm', 'harness');
  const out: string[] = [];
  const invoke = async (...args: string[]) => {
    process.exitCode = undefined;
    await runCli(['--repo', dir, ...args], { home, gate: { artifactRoot: artifacts }, write: line => out.push(line) });
    return process.exitCode as number | undefined;
  };
  const commit = (files: Record<string, string>, message: string) => {
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    git('add', '-A');
    git('-c', 'user.name=Lead', '-c', 'user.email=lead@local.invalid', 'commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  const json = (name: string, value: unknown) => {
    writeFileSync(join(dir, name), JSON.stringify(value));
    return join(dir, name);
  };
  writeFileSync(join(dir, 'brief.md'), sourceText);
  await invoke('init');
  const base = git('rev-parse', 'HEAD');
  const human = ['--on-behalf', 'item 1'];
  await invoke('goal', 'create', '--file', json('goal.json', spec), '--source', join(dir, 'brief.md'));
  const noSetup = ['--no-setup', '--reason', 'test fixture without a setup'];
  await invoke(
    'goal',
    'approve',
    spec.id,
    '--size',
    'M',
    '--max-minutes',
    '240',
    '--max-attempts',
    '3',
    ...human,
    ...noSetup,
  );
  await invoke('goal', 'select', spec.id, ...human);
  const state = () => {
    const opened = ProjectJournal.open(dir, home);
    try {
      return opened.journal.getGoal(spec.id)!;
    } finally {
      opened.close();
    }
  };
  return { dir, git, base, out, invoke, commit, json, human, state, home };
}

describe('Solo Goal without any agent runtime', () => {
  const spec: GoalSpec = { ...baseSpec, checks: [check('CHK-1', 'harness.js')] };

  it('goes init → create → approve → select → propose → commit → red submit → green submit → close', async () => {
    const p = await project(spec, { 'harness.js': exists('feature.js') });
    await p.invoke('lead', 'propose', '--file', p.json('plan.json', { ...proposal, baseCommit: p.base }));
    expect(p.state().status).toBe('planned');
    await p.invoke('lead', 'commit', spec.id);
    expect(p.state()).toMatchObject({ status: 'executing', packages: { 'WP-MAIN': { status: 'pending' } } });

    await expect(p.invoke('outcome', 'close', spec.id, ...p.human)).rejects.toThrow(/Verified Goal required/);

    const wip = p.commit({ 'notes.txt': 'wip' }, 'wip');
    expect(await p.invoke('package', 'submit', spec.id, 'WP-MAIN', '--commit', wip)).toBe(1);
    expect(p.out.join('\n')).toMatch(/WP-MAIN red/);
    expect(p.state().packages?.['WP-MAIN']).toMatchObject({ status: 'red', attempts: 1 });

    const done = p.commit({ 'feature.js': 'module.exports = 1;' }, 'feature');
    expect(await p.invoke('package', 'submit', spec.id, 'WP-MAIN', '--commit', done, '--json')).toBe(0);
    expect(p.state()).toMatchObject({ status: 'verified', verifiedCommit: done });

    await p.invoke('outcome', 'close', spec.id, ...p.human);
    expect(p.state().status).toBe('closed');
  }, 120_000);

  it('recovers an interrupted merge without closing before the post-merge gate', async () => {
    const p = await project(spec, { 'harness.js': exists('feature.js') });
    const target = p.git('branch', '--show-current');
    await p.invoke('lead', 'propose', '--file', p.json('plan.json', { ...proposal, baseCommit: p.base }));
    await p.invoke('lead', 'commit', spec.id);
    p.git('switch', '-q', '-c', 'work');
    const done = p.commit({ 'feature.js': 'module.exports = 1;' }, 'feature');
    expect(await p.invoke('package', 'submit', spec.id, 'WP-MAIN', '--commit', done)).toBe(0);
    p.git('switch', '-q', target);
    expect(p.state().mergeAuthorization).toBeUndefined();
    const opened = ProjectJournal.open(p.dir, p.home, newEvent);
    try {
      new MergeService(opened.journal).authorize(spec.id, target, 'human');
    } finally {
      opened.close();
    }
    expect(p.state().mergeAuthorization?.targetBranch).toBe(target);
    await expect(p.invoke('outcome', 'close', spec.id, ...p.human)).rejects.toThrow(/merge.*authorized/i);
    expect(p.state().status).toBe('verified');
    expect(p.state().postMergeGate).toBeUndefined();
    p.out.length = 0;
    expect(await p.invoke('outcome', 'close', spec.id, ...p.human, '--json')).toBe(3);
    expect(JSON.parse(p.out.at(-1)!)).toMatchObject({
      verdict: 'unverifiable',
      error: expect.stringMatching(/inspect Git/i),
    });
    await expect(p.invoke('outcome', 'close', spec.id, ...p.human, '--merge-to', 'other')).rejects.toThrow(/not other/);
    p.git('-c', 'user.name=T', '-c', 'user.email=t@local.invalid', 'merge', '--no-ff', '--no-edit', done);
    const merged = p.git('rev-parse', 'HEAD');
    expect(p.state().merge).toBeUndefined();
    await p.invoke('outcome', 'close', spec.id, ...p.human, '--merge-to', target);
    expect(p.state()).toMatchObject({
      status: 'closed',
      merge: { mergeCommit: merged },
      postMergeGate: { result: 'green' },
    });
  }, 120_000);

  it('guides a recorded merge to a plain close and reruns the post-merge gate', async () => {
    const p = await project(spec, { 'harness.js': exists('feature.js') });
    const target = p.git('branch', '--show-current');
    await p.invoke('lead', 'propose', '--file', p.json('plan.json', { ...proposal, baseCommit: p.base }));
    await p.invoke('lead', 'commit', spec.id);
    p.git('switch', '-q', '-c', 'work');
    const done = p.commit({ 'feature.js': 'module.exports = 1;' }, 'feature');
    await p.invoke('package', 'submit', spec.id, 'WP-MAIN', '--commit', done);
    p.git('switch', '-q', target);
    const opened = ProjectJournal.open(p.dir, p.home, newEvent);
    try {
      const service = new MergeService(opened.journal);
      service.authorize(spec.id, target, 'human');
      service.merge(spec.id, p.dir, done, target);
    } finally {
      opened.close();
    }
    await expect(p.invoke('outcome', 'close', spec.id, ...p.human, '--merge-to', target)).rejects.toThrow(
      /without --merge-to/,
    );
    expect(p.state().status).toBe('verified');
    expect(p.state().postMergeGate).toBeUndefined();
    await p.invoke('outcome', 'close', spec.id, ...p.human);
    expect(p.state()).toMatchObject({ status: 'closed', postMergeGate: { result: 'green' } });
  }, 120_000);

  it('refuses a Human command with no terminal and no --on-behalf, and a commit that is not in the repo', async () => {
    const p = await project(spec, { 'harness.js': exists('feature.js') });
    await p.invoke('lead', 'propose', '--file', p.json('plan.json', { ...proposal, baseCommit: p.base }));
    await p.invoke('lead', 'commit', spec.id);
    await expect(p.invoke('outcome', 'stop', spec.id)).rejects.toThrow(/Human decision/);
    expect(p.state().status).toBe('executing');
    await expect(p.invoke('package', 'submit', spec.id, 'WP-MAIN', '--commit', 'f'.repeat(40))).rejects.toThrow(
      /does not exist/,
    );
    expect(p.state().packages?.['WP-MAIN']).toMatchObject({ status: 'pending', attempts: 0 });
  }, 120_000);

  it('shows a post-merge timeout in text and keeps the JSON response structured', async () => {
    const slow = { ...check('CHK-2', 'slow.js'), timeoutMs: 1000 };
    const goal: GoalSpec = {
      ...spec,
      checks: [check('CHK-1', 'harness.js'), slow],
      acceptance: [{ ...baseSpec.acceptance[0], checkIds: ['CHK-1', 'CHK-2'] }],
    };
    const p = await project(goal, {
      'harness.js': exists('feature.js'),
      'slow.js':
        "if (require('fs').existsSync('slow.flag')) { console.log('partial output'); setInterval(() => {}, 1000); }",
    });
    const target = p.git('branch', '--show-current');
    await p.invoke('lead', 'propose', '--file', p.json('plan.json', { ...proposal, baseCommit: p.base }));
    await p.invoke('lead', 'commit', spec.id);
    p.git('switch', '-q', '-c', 'work');
    const done = p.commit({ 'feature.js': 'module.exports = 1;' }, 'feature');
    expect(await p.invoke('package', 'submit', spec.id, 'WP-MAIN', '--commit', done)).toBe(0);
    p.git('switch', '-q', target);
    p.commit({ 'slow.flag': 'x' }, 'slow post-merge');
    p.out.length = 0;
    await expect(p.invoke('outcome', 'close', spec.id, ...p.human, '--merge-to', target)).rejects.toThrow(
      /Post-merge gate is unverifiable/,
    );
    expect(p.out.join('\n')).toMatch(/CHK-2.*timed out.*timeoutMs 1000.*ran \d+ms/);
    expect(p.state()).toMatchObject({ status: 'verified', postMergeGate: { result: 'unverifiable' } });
    p.out.length = 0;
    expect(await p.invoke('outcome', 'close', spec.id, ...p.human, '--json')).toBe(3);
    expect(p.out).toHaveLength(1);
    expect(JSON.parse(p.out[0])).toMatchObject({ status: 'verified', verdict: 'unverifiable' });
  }, 120_000);

  it('reports a baseline timeout alongside a broken delivery report without exposing check output', async () => {
    const regression = {
      ...check('CHK-2', 'slow.js'),
      command: 'node slow.js {report}',
      expect: 'no-new-failures' as const,
      format: 'junit' as const,
      timeoutMs: 1000,
    };
    const goal: GoalSpec = {
      ...spec,
      checks: [check('CHK-1', 'harness.js'), regression],
      acceptance: [{ ...baseSpec.acceptance[0], checkIds: ['CHK-1', 'CHK-2'] }],
    };
    const p = await project(goal, {
      'harness.js': exists('feature.js'),
      'slow.js': `const fs = require('fs');
if (fs.existsSync('slow.flag')) {
  if (!fs.existsSync('feature.js')) { console.log('private-baseline-output'); setInterval(() => {}, 1000); }
} else fs.writeFileSync(process.argv[2], '<testsuite><testcase name="ok"/></testsuite>');`,
    });
    const target = p.git('branch', '--show-current');
    await p.invoke('lead', 'propose', '--file', p.json('plan.json', { ...proposal, baseCommit: p.base }));
    await p.invoke('lead', 'commit', spec.id);
    p.git('switch', '-q', '-c', 'work');
    const done = p.commit({ 'feature.js': 'module.exports = 1;' }, 'feature');
    expect(await p.invoke('package', 'submit', spec.id, 'WP-MAIN', '--commit', done)).toBe(0);
    p.git('switch', '-q', target);
    p.commit({ 'slow.flag': 'x' }, 'slow baseline');
    p.out.length = 0;
    await expect(p.invoke('outcome', 'close', spec.id, ...p.human, '--merge-to', target)).rejects.toThrow(
      /Post-merge gate is unverifiable/,
    );
    const output = p.out.join('\n');
    expect(output).toMatch(/CHK-2.*delivery report unusable/);
    expect(output).toMatch(/CHK-2.*baseline.*timed out.*timeoutMs 1000.*ran \d+ms/);
    expect(output).not.toContain('private-baseline-output');
    expect(p.state()).toMatchObject({ status: 'verified', postMergeGate: { result: 'unverifiable' } });
    p.out.length = 0;
    expect(await p.invoke('outcome', 'close', spec.id, ...p.human, '--json')).toBe(3);
    expect(p.out).toHaveLength(1);
    expect(JSON.parse(p.out[0])).toMatchObject({ status: 'verified', verdict: 'unverifiable' });
  }, 120_000);

  it('keeps the Goal open when the target branch moved after verification and the post-merge gate is red', async () => {
    const p = await project(
      { ...spec, checks: [check('CHK-1', 'harness.js')] },
      {
        'harness.js': `${exists('feature.js').replace('process.exit(', "if (require('fs').existsSync('legacy.flag')) process.exit(1); process.exit(")}`,
      },
    );
    const target = p.git('branch', '--show-current');
    await p.invoke('lead', 'propose', '--file', p.json('plan.json', { ...proposal, baseCommit: p.base }));
    await p.invoke('lead', 'commit', spec.id);
    p.git('switch', '-q', '-c', 'work');
    const done = p.commit({ 'feature.js': 'module.exports = 1;' }, 'feature');
    expect(await p.invoke('package', 'submit', spec.id, 'WP-MAIN', '--commit', done)).toBe(0);
    p.git('switch', '-q', target);
    p.commit({ 'legacy.flag': 'x' }, 'unrelated change');
    await expect(p.invoke('outcome', 'close', spec.id, ...p.human, '--merge-to', target)).rejects.toThrow(
      /Post-merge gate is red/,
    );
    expect(p.state()).toMatchObject({ status: 'verified', postMergeGate: { result: 'red' } });
  }, 120_000);
});

describe('a package that needs a Human', () => {
  it('shows in apos inbox and ends inbox --wait, with the manual check and the commit it waits on', async () => {
    const manual = {
      id: 'CHK-M',
      kind: 'manual' as const,
      procedure: 'open the page and look',
      expectedResult: 'it looks right',
    };
    const spec: GoalSpec = {
      ...baseSpec,
      checks: [check('CHK-1', 'harness.js'), manual],
      acceptance: [{ ...baseSpec.acceptance[0], checkIds: ['CHK-1', 'CHK-M'] }],
    };
    const p = await project(spec, { 'harness.js': exists('feature.js') });
    await p.invoke('lead', 'propose', '--file', p.json('plan.json', { ...proposal, baseCommit: p.base }));
    await p.invoke('lead', 'commit', spec.id);
    const done = p.commit({ 'feature.js': 'module.exports = 1;' }, 'feature');
    expect(await p.invoke('package', 'submit', spec.id, 'WP-MAIN', '--commit', done)).toBe(3);
    expect(p.state().packages?.['WP-MAIN']?.status).toBe('needs-human');
    p.out.length = 0;
    await p.invoke('inbox');
    expect(p.out.join('\n')).toMatch(new RegExp(`${spec.id}\\tneeds-decision\\t.*CHK-M.*${done}`));
    p.out.length = 0;
    expect(await p.invoke('inbox', '--wait', '--timeout', '5s')).toBe(0);
    expect(p.out.join('\n')).toContain('CHK-M');
  }, 120_000);
});

describe('Multi-WP Goal without any agent runtime', () => {
  const spec: GoalSpec = {
    ...baseSpec,
    checks: [check('CHK-A', 'check-a.js'), check('CHK-B', 'check-b.js')],
    acceptance: [{ ...baseSpec.acceptance[0], checkIds: ['CHK-A', 'CHK-B'] }],
  };
  const wp = (id: string, owner: string, checkId: string, covers?: string) => ({
    id,
    goalId: spec.id,
    goalVersion: 1,
    version: 1,
    owner,
    outcome: `${id} done`,
    scope: [id],
    exclusions: [],
    dependencies: [],
    interfaces: [`${id}-api@v1`],
    acceptance: [
      { id: `${id}-AC`, text: 'works', ...(covers ? { goalAcceptanceId: covers } : {}), checkIds: [checkId] },
    ],
    integration: 'Lead merges the two branches',
  });

  it('runs two packages, an integration gate, and closes on the integration commit', async () => {
    const p = await project(spec, { 'check-a.js': exists('a.js'), 'check-b.js': exists('b.js') });
    const plan = { ...proposal, mode: 'multi-wp', baseCommit: p.base, estimatedCost: { wallMinutes: 90 } };
    await p.invoke('lead', 'propose', '--file', p.json('plan.json', plan));
    await p.invoke(
      'package',
      'add',
      '--file',
      p.json('wp1.json', wp('WP-A', 'dev-a', 'CHK-A', 'AC-1')),
      '--reason',
      'split',
    );
    await p.invoke('package', 'add', '--file', p.json('wp2.json', wp('WP-B', 'dev-b', 'CHK-B')), '--reason', 'split');
    await p.invoke('lead', 'commit', spec.id);
    expect(p.state().status).toBe('executing');

    const trunk = p.git('branch', '--show-current');
    p.git('switch', '-q', '-c', 'wp-a', p.base);
    const a = p.commit({ 'a.js': 'module.exports = 1;' }, 'a');
    p.git('switch', '-q', '-c', 'wp-b', p.base);
    const b = p.commit({ 'b.js': 'module.exports = 2;' }, 'b');
    expect(await p.invoke('package', 'submit', spec.id, 'WP-A', '--commit', a)).toBe(0);
    expect(await p.invoke('package', 'submit', spec.id, 'WP-B', '--commit', b)).toBe(0);
    expect(p.state().status).toBe('executing');

    p.git('switch', '-q', '-c', 'integration', 'wp-a');
    p.git('-c', 'user.name=Lead', '-c', 'user.email=lead@local.invalid', 'merge', '--no-edit', 'wp-b');
    const integration = p.git('rev-parse', 'HEAD');
    await p.invoke('integration', 'gate', spec.id, '--commit', integration, '--reason', 'merge of WP-A and WP-B');
    await p.invoke('integration', 'complete', spec.id, '--commit', integration);
    expect(p.state()).toMatchObject({ status: 'verified', verifiedCommit: integration });

    await p.invoke('outcome', 'close', spec.id, ...p.human);
    expect(p.state().status).toBe('closed');
    void trunk;
  }, 180_000);
});
