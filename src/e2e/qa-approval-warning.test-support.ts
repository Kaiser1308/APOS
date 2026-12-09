import { expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runCli } from '../cli.js';

/**
 * Fixtures for the GOAL-QA-001 acceptance tests. Everything goes through `runCli` and the files a project holds; no
 * internal module is imported. The digests come from `goal show --json` (the frozen contract), never from a hand hash
 * of a raw goal file.
 */

export const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
export const HEX64 = /^[0-9a-f]{64}$/;
export const SELF_REPORTED = 'tự khai (self-reported)';
export const QA_KEYS = ['contractDigest', 'disposition', 'path', 'reportDigest', 'sourceDigest', 'status'];
export const ON_BEHALF = ['--on-behalf', 'GOAL-QA-001 acceptance fixture'];
export const APPETITE = ['--size', 'M', '--max-minutes', '240', '--max-attempts', '3'];

/** The brief, with CRLF line endings: APOS stores the digest of the LF text. */
export const BRIEF = '# QR check-in\r\n\r\nA valid QR code creates exactly one check-in.\r\n';
export const BRIEF_LF = BRIEF.replaceAll('\r\n', '\n');

export type Qa = {
  status: string;
  contractDigest: string;
  sourceDigest: string;
  path: string | null;
  reportDigest: string | null;
  disposition: string | null;
};

/** An eligible feature Goal; `source` is left out so APOS fills it in from the brief. */
export function goalSpec(id = 'GOAL-001', criterion = 'valid QR works'): Record<string, unknown> {
  return {
    id,
    version: 1,
    outcome: 'check in',
    requirements: [
      { id: 'R-1', sourceSpan: 'line 3', text: 'valid QR creates one check-in', disposition: 'acceptance' },
    ],
    scope: ['QR'],
    exclusions: [],
    acceptance: [{ id: 'AC-1', text: criterion, requirementIds: ['R-1'], checkIds: ['CHK-1'] }],
    checks: [{ id: 'CHK-1', kind: 'command', command: 'npm test', expect: 'pass' }],
    dependencies: [],
    priority: 1,
  };
}

/** The same value with the keys of every object in reverse order; arrays keep their order. */
export function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .reverse()
        .map(([key, item]) => [key, reverseKeys(item)]),
    );
  return value;
}

/** The same value with the keys of every object sorted by name; arrays keep their order. */
export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map(key => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  return value;
}

/** The top-level `qa` object of a `goal show --json` document; an assertion fails when it is absent or malformed. */
export function qaOf(doc: Record<string, unknown>): Qa {
  const qa = doc.qa as Qa | undefined;
  expect(qa, 'goal show --json has a top-level qa object').toBeTypeOf('object');
  expect(qa).not.toBeNull();
  expect(qa!.contractDigest).toMatch(HEX64);
  expect(qa!.sourceDigest).toMatch(HEX64);
  return qa!;
}

/** The repo-relative path APOS derives for the pre-approval report of `id`. */
export const derivedPath = (id: string, qa: Qa): string =>
  `.apos/goals/${id}/reviews/qa-pre-${qa.contractDigest.slice(0, 12)}.md`;

export type Header = Record<string, unknown>;
export const headerLine = (fields: Header): string => `<!-- ${JSON.stringify(fields)} -->`;
export const matchingHeader = (id: string, qa: Qa, disposition = 'ready-to-present', goalVersion = 1): Header => ({
  schemaVersion: 1,
  mode: 'pre-approval',
  goalId: id,
  goalVersion,
  contractDigest: qa.contractDigest,
  sourceDigest: qa.sourceDigest,
  disposition,
});
export const reportText = (header: string, body = '# QA trước duyệt\n\nKhông có vấn đề chặn.\n'): string =>
  `${header}\n\n${body}`;

export type Said = {
  out: string[];
  err: string[];
  /** stdout, stderr and the Human prompt in the order they happened: `out:<line>`, `err:<line>`, `prompt`. */
  log: string[];
  error?: string;
  code?: number;
};

type RunOptions = { tty?: boolean; answer?: string };

/** Every file under `root` (links not followed) with the SHA-256 of its bytes, or the link target. */
export function treeHash(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const rel = `${prefix}${entry.name}`;
      if (entry.isDirectory()) walk(full, `${rel}/`);
      else if (entry.isSymbolicLink()) result[rel] = `link:${lstatSync(full).size}`;
      else result[rel] = sha256(readFileSync(full));
    }
  };
  if (existsSync(root)) walk(root, '');
  return result;
}

/**
 * A git repo with `apos init`, and `setups` approved setups (0 for none). The one setup tool writes a JUnit report and
 * appends a line to `marker`, so a test can see whether any setup tool ran; the marker is removed after the probes.
 */
export async function qaProject(cleanup: string[], setups = 1) {
  const temp = (prefix: string) => {
    const made = mkdtempSync(join(tmpdir(), prefix));
    cleanup.push(made);
    return made;
  };
  const dir = temp('apos-qa-repo-');
  const home = temp('apos-qa-home-');
  const inputs = temp('apos-qa-inputs-');
  const outside = temp('apos-qa-outside-');
  const marker = join(outside, 'setup-tool-ran.log');
  execFileSync('git', ['init', '-q', '-b', 'main', dir]);
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, '-c', 'user.name=T', '-c', 'user.email=t@local.invalid', ...args], {
      encoding: 'utf8',
    }).trim();

  const run = async (args: string[], options: RunOptions = {}): Promise<Said> => {
    const said: Said = { out: [], err: [], log: [] };
    process.exitCode = undefined;
    try {
      await runCli(['--repo', dir, ...args], {
        home,
        write: line => {
          said.out.push(line);
          said.log.push(`out:${line}`);
        },
        writeError: line => {
          said.err.push(line);
          said.log.push(`err:${line}`);
        },
        io: {
          isTTY: options.tty ?? false,
          prompt: question => {
            said.log.push('prompt');
            return options.tty
              ? Promise.resolve(options.answer ?? '')
              : Promise.reject(new Error(`no terminal: ${question}`));
          },
        },
      });
    } catch (error) {
      said.error = error instanceof Error ? error.message : String(error);
    }
    said.code = typeof process.exitCode === 'number' ? process.exitCode : undefined;
    process.exitCode = undefined;
    return said;
  };
  const ok = async (args: string[], options: RunOptions = {}) => {
    const said = await run(args, options);
    expect(said.error, `apos ${args.join(' ')}`).toBeUndefined();
    return said;
  };

  await ok(['init']);
  writeFileSync(
    join(dir, 'report.cjs'),
    'const fs = require(\'fs\');\nfs.appendFileSync(process.argv[3], \'ran\\n\');\nfs.writeFileSync(process.argv[2], \'<testsuite name="s"><testcase classname="s" name="a"/></testsuite>\');\n',
  );
  writeFileSync(join(dir, 'package.json'), '{"name":"qa-fixture","version":"0.0.0"}\n');
  for (let version = 1; version <= setups; version++) {
    const setup = {
      schemaVersion: 2,
      parts: {
        app: {
          root: '.',
          layers: {
            L1: [{ id: `t${version}`, command: `node report.cjs {report} ${JSON.stringify(marker)}`, format: 'junit' }],
          },
          needsHuman: [],
          forbid: [],
          manifests: ['package.json'],
        },
      },
    };
    writeFileSync(join(dir, '.apos', 'project.yaml'), JSON.stringify(setup, null, 2));
    git('add', '-A');
    git('commit', '-qm', `setup ${version}`);
    const commit = git('rev-parse', 'HEAD');
    await ok(['setup', 'probe', '--commit', commit]);
    await ok(['setup', 'approve', '--commit', commit, ...ON_BEHALF]);
  }
  rmSync(marker, { force: true });

  /** Drafts `spec` from the CRLF brief. */
  const draft = async (spec: Record<string, unknown> = goalSpec()) => {
    const file = join(inputs, `${String(spec.id)}.json`);
    const brief = join(inputs, 'brief.md');
    writeFileSync(file, JSON.stringify(spec));
    writeFileSync(brief, BRIEF);
    await ok(['goal', 'create', '--file', file, '--source', brief]);
  };
  /** `goal show --json`: one JSON document, its exit code and its `qa` (asserted present). */
  const showJson = async (id = 'GOAL-001') => {
    const said = await ok(['goal', 'show', id, '--json']);
    expect(said.out, 'goal show --json writes one JSON document').toHaveLength(1);
    const doc = JSON.parse(said.out[0]!) as Record<string, unknown>;
    return { doc, code: said.code, qa: qaOf(doc), said };
  };
  const qa = async (id = 'GOAL-001') => (await showJson(id)).qa;
  const showText = async (id = 'GOAL-001') => {
    const said = await ok(['goal', 'show', id]);
    return { text: said.out.join('\n'), said };
  };
  const approve = (id: string, extra: string[], options: RunOptions = {}) =>
    run(['goal', 'approve', id, ...APPETITE, ...extra], options);
  /** Writes a file at `rel` (repo-relative), making its directories; returns the bytes written. */
  const put = (rel: string, content: string | Buffer): Buffer => {
    const bytes = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), bytes);
    return bytes;
  };
  const reviewsDir = (id = 'GOAL-001') => join(dir, '.apos', 'goals', id, 'reviews');
  const journalHash = () => treeHash(home);
  const aposHash = () => treeHash(join(dir, '.apos'));
  const status = async (id = 'GOAL-001') => (await showJson(id)).doc.status;

  return {
    dir,
    home,
    outside,
    marker,
    git,
    run,
    ok,
    draft,
    showJson,
    qa,
    showText,
    approve,
    put,
    reviewsDir,
    journalHash,
    aposHash,
    status,
  };
}

export type QaProject = Awaited<ReturnType<typeof qaProject>>;

/** A draft of GOAL-001 and its matching, current report at the derived path. */
export async function withCurrentReport(project: QaProject, disposition = 'ready-to-present', id = 'GOAL-001') {
  const qa = await project.qa(id);
  const path = derivedPath(id, qa);
  const bytes = project.put(path, reportText(headerLine(matchingHeader(id, qa, disposition))));
  return { qa, path, bytes, reportDigest: sha256(bytes) };
}

/** The index of the first log entry that satisfies `test`; -1 when none does. */
export const indexIn = (log: string[], test: (entry: string) => boolean): number => log.findIndex(test);
