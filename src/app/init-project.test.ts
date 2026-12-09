import { afterEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import type * as NodeFs from 'node:fs';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { initProject } from './init-project.js';
import { runCli } from '../cli-app.js';

const copyFailure = vi.hoisted(() => ({ target: '' }));
vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal<typeof NodeFs>();
  return {
    ...actual,
    copyFileSync: (...args: Parameters<typeof actual.copyFileSync>) => {
      if (args[1] === copyFailure.target) throw Object.assign(new Error('permission denied'), { code: 'EPERM' });
      return actual.copyFileSync(...args);
    },
  };
});

const dirs: string[] = [];
afterEach(() => {
  copyFailure.target = '';
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('preserves an existing directory even when Windows copy would return EPERM', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-copy-eperm-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q', dir]);
  const target = join(dir, '.agents/skills/apos-lead/SKILL.md');
  fs.mkdirSync(target, { recursive: true });
  copyFailure.target = target;
  await expect(initProject(dir, undefined, undefined, { agentsMd: false })).resolves.toBeUndefined();
  expect(fs.lstatSync(target).isDirectory()).toBe(true);
});

it('propagates a real copy permission error when the destination does not exist', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-copy-denied-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q', dir]);
  const denied = join(dir, '.claude/skills/apos-pm/SKILL.md');
  copyFailure.target = denied;
  await expect(initProject(dir, undefined, undefined, { agentsMd: false })).rejects.toThrow('permission denied');
  expect(existsSync(denied)).toBe(false);
});

it('reports unreadable entrypoints during init and read-only checks without replacing them', async () => {
  const { mkdirSync, symlinkSync, lstatSync, readlinkSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'apos-unreadable-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q', dir]);
  const directory = join(dir, '.agents/skills/apos-lead/SKILL.md');
  const dangling = join(dir, '.claude/skills/apos-worker/SKILL.md');
  mkdirSync(directory, { recursive: true });
  mkdirSync(join(dangling, '..'), { recursive: true });
  if (process.platform !== 'win32') symlinkSync('missing-custom-skill', dangling);
  const messages: string[] = [];
  await runCli(['--repo', dir, 'init', '--no-agents-md'], { write: message => messages.push(message) });
  expect(messages.join('\n')).toMatch(/apos-lead\/SKILL.md.*(unreadable|cannot read)/i);
  if (process.platform !== 'win32') expect(messages.join('\n')).toMatch(/apos-worker\/SKILL.md.*unreadable/i);
  expect(lstatSync(directory).isDirectory()).toBe(true);
  if (process.platform !== 'win32') expect(readlinkSync(dangling)).toBe('missing-custom-skill');
  const head = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  messages.length = 0;
  await runCli(['--repo', dir, 'skills-check'], { write: message => messages.push(message) });
  expect(messages.join('\n')).toMatch(/apos-lead\/SKILL.md.*(unreadable|cannot read)/i);
  if (process.platform !== 'win32') expect(messages.join('\n')).toMatch(/apos-worker\/SKILL.md.*unreadable/i);
  expect(execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' })).toBe(head);
  if (process.platform !== 'win32') expect(readlinkSync(dangling)).toBe('missing-custom-skill');
});
it('initializes a managed Git project twice without losing the first state', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-init-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q', dir]);
  await initProject(dir);
  await initProject(dir);
  expect(existsSync(join(dir, '.apos', 'project.yaml'))).toBe(true);
  expect(existsSync(join(dir, '.apos', 'goals'))).toBe(true);
  expect(existsSync(join(dir, '.claude', 'skills', 'apos-pm', 'SKILL.md'))).toBe(true);
  expect(existsSync(join(dir, '.claude', 'skills', 'apos-lead', 'SKILL.md'))).toBe(true);
  expect(existsSync(join(dir, '.claude', 'skills', 'apos-worker', 'SKILL.md'))).toBe(true);
  expect(existsSync(join(dir, '.claude', 'skills', 'apos-reviewer', 'SKILL.md'))).toBe(true);
  const committed = execFileSync('git', ['-C', dir, 'ls-tree', '-r', '--name-only', 'HEAD'], { encoding: 'utf8' });
  expect(committed).toContain('.apos/project.yaml');
  expect(committed).toContain('.claude/skills/apos-worker/SKILL.md');
  expect(execFileSync('git', ['-C', dir, 'rev-list', '--count', 'HEAD'], { encoding: 'utf8' }).trim()).toBe('1');
});

it('refuses skills that are missing or written for another APOS contract', async () => {
  const { mkdtempSync: mk, mkdirSync: md, writeFileSync: wf, cpSync, rmSync: rm } = await import('node:fs');
  const { tmpdir: tmp } = await import('node:os');
  const { join: j } = await import('node:path');
  const { resolveSkills, BUNDLED_SKILLS } = await import('./init-project.js');
  expect(resolveSkills().core).toMatch(/skills[\\/]apos-core/);
  const root = mk(j(tmp(), 'apos-skills-'));
  cpSync(BUNDLED_SKILLS, root, { recursive: true });
  expect(resolveSkills(root).roles.lead).toMatch(/apos-lead/);
  wf(j(root, 'apos-lead', 'SKILL.md'), ['---', 'name: apos-lead', 'apos-contract: 1', '---', 'old'].join('\n'));
  expect(() => resolveSkills(root)).toThrow(/declares apos-contract 1; this APOS build needs 3/);
  rm(j(root, 'apos-worker'), { recursive: true });
  md(j(root, 'apos-lead'), { recursive: true });
  expect(() => resolveSkills(root)).toThrow(/apos-contract 1|APOS skill missing/);
  rm(root, { recursive: true, force: true });
});

it('installs the role skills where Codex and Antigravity read them too, without overwriting a local copy', async () => {
  const { readFileSync, mkdirSync, writeFileSync } = await import('node:fs');
  const dir = mkdtempSync(join(tmpdir(), 'apos-init-agents-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q', dir]);
  mkdirSync(join(dir, '.agents', 'skills', 'apos-lead'), { recursive: true });
  writeFileSync(join(dir, '.agents', 'skills', 'apos-lead', 'SKILL.md'), 'my own lead skill');
  await initProject(dir);
  for (const role of ['pm', 'worker', 'reviewer', 'tester', 'qa']) {
    expect(readFileSync(join(dir, '.agents', 'skills', `apos-${role}`, 'SKILL.md'), 'utf8')).toBe(
      readFileSync(join(dir, '.claude', 'skills', `apos-${role}`, 'SKILL.md'), 'utf8'),
    );
  }
  expect(readFileSync(join(dir, '.agents', 'skills', 'apos-lead', 'SKILL.md'), 'utf8')).toBe('my own lead skill');
  const committed = execFileSync('git', ['-C', dir, 'ls-tree', '-r', '--name-only', 'HEAD'], { encoding: 'utf8' });
  expect(committed).toContain('.agents/skills/apos-pm/SKILL.md');
  expect(committed).toContain('.apos/skills/tester.md');
  expect(committed).not.toContain('.agents/skills/apos-lead/SKILL.md');
});

it('reports missing and different entrypoints without treating line endings as drift or changing custom files', async () => {
  const { readFileSync, writeFileSync, rmSync } = await import('node:fs');
  const { checkSkillEntrypoints } = await import('./init-project.js');
  const dir = mkdtempSync(join(tmpdir(), 'apos-drift-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q', dir]);
  await initProject(dir);
  const lead = join(dir, '.agents/skills/apos-lead/SKILL.md');
  const worker = join(dir, '.agents/skills/apos-worker/SKILL.md');
  const tester = join(dir, '.agents/skills/apos-tester/SKILL.md');
  writeFileSync(lead, readFileSync(lead, 'utf8').replace('apos-contract: 3', 'apos-contract: 3\nold instructions'));
  writeFileSync(worker, readFileSync(worker, 'utf8').replace(/\n/g, '\r\n'));
  rmSync(tester);
  const custom = join(dir, '.claude/skills/apos-lead/SKILL.md');
  writeFileSync(custom, 'my custom instructions');
  const report = checkSkillEntrypoints(dir);
  expect(report).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ path: '.agents/skills/apos-lead/SKILL.md', state: 'different' }),
      expect.objectContaining({ path: '.agents/skills/apos-tester/SKILL.md', state: 'missing' }),
      expect.objectContaining({ path: '.claude/skills/apos-lead/SKILL.md', state: 'different' }),
    ]),
  );
  expect(report.some(item => item.path.includes('apos-worker'))).toBe(false);
  await initProject(dir);
  expect(readFileSync(custom, 'utf8')).toBe('my custom instructions');
});

it('installs the Solo HOW workflow and Human reopen boundary for every role entrypoint', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-init-solo-guidance-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q', dir]);
  await initProject(dir);
  for (const channel of ['.agents', '.claude']) {
    const read = (role: string) => fs.readFileSync(join(dir, channel, 'skills', `apos-${role}`, 'SKILL.md'), 'utf8');
    const lead = read('lead');
    for (const command of ['lead preview-how', 'lead stage-how', 'lead show-how', 'lead activate-how'])
      expect(lead).toContain(command);
    expect(lead).toMatch(/missing an infrastructure baseline.*refused/i);
    const pm = read('pm');
    expect(pm).toMatch(/Gate D:[^\n]*verified Solo[^\n]*locked tests[^\n]*outcome reopen/i);
    expect(pm).toMatch(/Gate D:[^\n]*pending[^\n]*merge authorization[^\n]*merge/i);
    expect(pm).toMatch(/Gate D:[^\n]*Human[^\n]*outcome reopen/i);
    expect(pm).toMatch(/Gate D:[^\n]*new gate/i);
    for (const role of ['lead', 'worker', 'pm', 'tester']) {
      const instruction = read(role);
      expect(instruction).toContain('outcome close|revise|reopen|stop');
      expect(instruction).toMatch(/Human command/i);
    }
  }
});
