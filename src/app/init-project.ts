import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { yamlCodec, type SetupCodec } from '../domain/setup-codec.js';
import { assertGitRoot } from '../store/project-history.js';
import { writeAgentFiles } from './agents-md.js';

/** The skill/controller contract this build implements; every APOS skill declares it in frontmatter. */
export const APOS_CONTRACT = 3;
const ROLES = ['pm', 'lead', 'worker', 'reviewer', 'tester', 'qa'] as const;

/** The stable copy of the skills, bundled with this repo (`skills/apos-core`, `skills/apos-<role>`). */
export const BUNDLED_SKILLS = fileURLToPath(new URL('../../skills', import.meta.url));

/**
 * Skills come from `--skills <dir>`, else `APOS_SKILLS`, else the stable copy bundled here. The copy
 * under development lives in Custom-Skills: try it with `--skills`, and bring it over with
 * `npm run skills:promote -- <dir>` once it is ready. A skill written for another contract version is
 * refused, so code and skills cannot drift apart silently.
 */
export function resolveSkills(skillsRoot: string = process.env.APOS_SKILLS || BUNDLED_SKILLS): {
  core: string;
  roles: Record<(typeof ROLES)[number], string>;
} {
  const read = (name: string) => {
    const path = join(skillsRoot, name, 'SKILL.md');
    if (!existsSync(path)) throw new Error(`APOS skill missing: ${path}`);
    const text = readFileSync(path, 'utf8');
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
    const version = /^apos-contract:\s*(\d+)\s*$/m.exec(front)?.[1];
    if (Number(version) !== APOS_CONTRACT)
      throw new Error(`${path} declares apos-contract ${version ?? 'none'}; this APOS build needs ${APOS_CONTRACT}`);
    return path;
  };
  return {
    core: read('apos-core'),
    roles: Object.fromEntries(ROLES.map(role => [role, read(`apos-${role}`)])) as Record<
      (typeof ROLES)[number],
      string
    >,
  };
}

export function checkSkillEntrypoints(
  repo: string,
  skillsRoot?: string,
): { path: string; source: string; state: 'missing' | 'different' | 'unreadable' }[] {
  const skills = resolveSkills(skillsRoot);
  const result: { path: string; source: string; state: 'missing' | 'different' | 'unreadable' }[] = [];
  const normalize = (text: string) => text.replace(/\r\n/g, '\n');
  for (const root of ['.claude', '.agents']) {
    for (const role of ROLES) {
      const path = [root, 'skills', 'apos-' + role, 'SKILL.md'].join('/');
      const target = join(repo, path);
      let content: string;
      try {
        lstatSync(target);
      } catch (error) {
        const state = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable';
        result.push({ path, source: skills.roles[role], state });
        continue;
      }
      try {
        if (!statSync(target).isFile()) throw new Error('not a regular file');
        content = readFileSync(target, 'utf8');
      } catch {
        result.push({ path, source: skills.roles[role], state: 'unreadable' });
        continue;
      }
      if (normalize(content) !== normalize(readFileSync(skills.roles[role], 'utf8')))
        result.push({ path, source: skills.roles[role], state: 'different' });
    }
  }
  return result;
}

export async function initProject(
  repoPath: string,
  skillsRoot?: string,
  codec: SetupCodec = yamlCodec,
  options: { agentsMd?: boolean } = {},
): Promise<void> {
  const repo = assertGitRoot(repoPath);
  const skills = resolveSkills(skillsRoot);
  const dir = join(repo, '.apos');
  mkdirSync(join(dir, 'goals'), { recursive: true });
  const config = join(dir, 'project.yaml');
  if (!existsSync(config)) writeFileSync(config, codec.stringify({ schemaVersion: 2, parts: {} }), 'utf8');
  const ignore = join(dir, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, 'state.sqlite*\n', 'utf8');
  const files = [config, ignore];
  // Claude Code reads .claude/skills; Codex and Antigravity read the workspace .agents/skills. A copy already there is the user's.
  for (const root of ['.claude', '.agents'])
    for (const role of ROLES) {
      const source = skills.roles[role];
      const targetDir = join(repo, root, 'skills', `apos-${role}`);
      mkdirSync(targetDir, { recursive: true });
      const target = join(targetDir, 'SKILL.md');
      try {
        lstatSync(target); // Includes dangling symlinks, which belong to the user too.
        continue;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      try {
        // An entry may appear after lstat; never replace it.
        copyFileSync(source, target, constants.COPYFILE_EXCL);
        files.push(target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
  // Briefs pin these committed copies by sha256; APOS owns them, so they track the packaged version.
  const managed: [string, string][] = [[skills.core, join(dir, 'skills', '_core', 'execute.md')]];
  for (const role of ROLES) managed.push([skills.roles[role], join(dir, 'skills', `${role}.md`)]);
  for (const [source, target] of managed) {
    const content = readFileSync(source, 'utf8');
    if (!existsSync(target) || readFileSync(target, 'utf8') !== content) {
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(target, content, 'utf8');
      files.push(target);
    }
  }
  if (options.agentsMd !== false) {
    // The user's own uncommitted edits (or deletion) of these files are theirs to commit, not ours to sweep in.
    const realRepo = realpathSync(repo);
    const inRepo = (path: string) => join(repo, relative(realRepo, path));
    const target = (path: string) => (existsSync(path) ? inRepo(realpathSync(path)) : path);
    const inside = (path: string) => !relative(repo, path).startsWith('..');
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    const dirty = (path: string) => git('status', '--porcelain', '--', relative(repo, path)).trim() !== '';
    const ignored = (path: string) => {
      try {
        git('check-ignore', '-q', '--', relative(repo, path));
        return true;
      } catch {
        return false; // exit 1: not ignored
      }
    };
    const names = ['AGENTS.md', 'CLAUDE.md'].map(name => join(repo, name));
    const before = names
      .filter(path => [path, target(path)].some(p => inside(p) && dirty(p)))
      .flatMap(path => [path, target(path)]);
    for (const real of writeAgentFiles(repo)) {
      const path = inRepo(real);
      if (inside(path) && !ignored(path) && !before.includes(path)) files.push(path);
    }
  }
  const paths = files.map(path => relative(repo, path));
  const status = execFileSync('git', ['-C', repo, 'status', '--porcelain', '--', ...paths], { encoding: 'utf8' });
  if (status.trim()) {
    execFileSync('git', ['-C', repo, '-c', 'core.autocrlf=false', 'add', '--', ...paths]);
    execFileSync('git', [
      '-C',
      repo,
      '-c',
      'core.autocrlf=false',
      '-c',
      'user.name=APOS',
      '-c',
      'user.email=apos@local.invalid',
      'commit',
      '--only',
      '-m',
      'apos: initialize managed project',
      '--',
      ...paths,
    ]);
  }
}
