import { afterEach, expect, it } from 'vitest';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  BRIEF_LF,
  HEX64,
  ON_BEHALF,
  QA_KEYS,
  SELF_REPORTED,
  derivedPath,
  goalSpec,
  headerLine,
  indexIn,
  matchingHeader,
  qaProject,
  reportText,
  reverseKeys,
  sha256,
  sortKeys,
  withCurrentReport,
  type Header,
  type QaProject,
} from './qa-approval-warning.test-support.js';

/**
 * GOAL-QA-001: goal show and goal approve report the state of the pre-approval QA report of the current Goal, as advice
 * only. Every test calls APOS through runCli and asserts only frozen tokens: the status words, the full digests, the
 * relative path, the disposition and the self-reported marker.
 */

const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const T = 60_000;
const ID = 'GOAL-001';
const project = (setups = 1) => qaProject(dirs, setups);
const drafted = async (setups = 1) => {
  const p = await project(setups);
  await p.draft();
  return p;
};
const errText = (said: { err: string[] }) => said.err.join('\n');
const isErr = (token: string) => (entry: string) => entry.startsWith('err:') && entry.includes(token);
/** Makes a symlink; false where the platform or the account cannot (the test then expects no report at all). */
const symlinksWork = (target: string, path: string, type: 'file' | 'dir'): boolean => {
  try {
    symlinkSync(target, path, process.platform === 'win32' && type === 'dir' ? 'junction' : type);
    return true;
  } catch {
    return false;
  }
};

/** Writes the derived report of GOAL-001 with `header` (raw line or fields), and returns the status JSON reports. */
const statusWith = async (p: QaProject, header: string | ((qa: Awaited<ReturnType<QaProject['qa']>>) => Header)) => {
  const qa = await p.qa();
  const line = typeof header === 'string' ? header : headerLine(header(qa));
  p.put(derivedPath(ID, qa), reportText(line));
  return p.showJson();
};

// AC-1: no current QA report: show says so, approve warns on stderr before the Human prompt and approves as before.

it(
  'AC-1 show of an eligible draft with no report says missing and the expected save path, in text and JSON',
  async () => {
    const p = await drafted();
    const { qa } = await p.showJson();
    expect(qa.status).toBe('missing');
    expect(qa.path).toBeNull();
    expect(qa.reportDigest).toBeNull();
    expect(qa.disposition).toBeNull();
    const { text } = await p.showText();
    expect(text).toContain('missing');
    expect(text).toContain(derivedPath(ID, qa));
    expect(text).not.toContain(SELF_REPORTED);
  },
  T,
);

it(
  'AC-1 approve with --on-behalf prints the missing advisory on stderr only, approves and pins the requested setup',
  async () => {
    const p = await drafted(2);
    const path = derivedPath(ID, await p.qa());
    const said = await p.approve(ID, ['--setup-version', '1', ...ON_BEHALF]);
    expect(said.error).toBeUndefined();
    expect(errText(said)).toContain('missing');
    expect(errText(said)).toContain(path);
    expect(said.out).toEqual([`Approved ${ID} on setup v1`]);
    const { doc } = await p.showJson();
    expect(doc.status).toBe('approved');
    expect(doc.setupVersion).toBe(1);
  },
  T,
);

it(
  'AC-1 the missing advisory comes before the Human prompt, and a confirmed prompt approves',
  async () => {
    const p = await drafted();
    const path = derivedPath(ID, await p.qa());
    const said = await p.approve(ID, [], { tty: true, answer: ID });
    expect(said.error).toBeUndefined();
    const advisory = indexIn(said.log, isErr(path));
    const prompt = said.log.indexOf('prompt');
    expect(advisory).toBeGreaterThanOrEqual(0);
    expect(prompt).toBeGreaterThan(advisory);
    expect(said.log.indexOf(`out:Approved ${ID} on setup v1`)).toBeGreaterThan(prompt);
    expect(await p.status()).toBe('approved');
  },
  T,
);

it(
  'AC-1 approve stdout is byte-identical with no report and with a current report',
  async () => {
    const without = await drafted();
    const withReport = await drafted();
    const current = await withCurrentReport(withReport);
    expect((await without.qa()).status).toBe('missing');
    expect((await withReport.qa()).status).toBe('current');
    const a = await without.approve(ID, ON_BEHALF);
    const b = await withReport.approve(ID, ON_BEHALF);
    expect(a.error).toBeUndefined();
    expect(b.error).toBeUndefined();
    expect(Buffer.from(a.out.join('\n'))).toEqual(Buffer.from(b.out.join('\n')));
    expect(errText(a)).toContain('missing');
    expect(errText(b)).toContain(current.path);
    expect((await without.showJson()).doc.setupVersion).toBe((await withReport.showJson()).doc.setupVersion);
  },
  T,
);

it(
  'AC-1 without confirmation the missing advisory is printed, the confirmation refusal follows and nothing is approved',
  async () => {
    const p = await drafted();
    const path = derivedPath(ID, await p.qa());
    const before = p.journalHash();
    const said = await p.approve(ID, []);
    expect(said.error).toBe(
      'goal approve is a Human decision: confirm in an interactive terminal or pass --on-behalf "<why>"',
    );
    expect(errText(said)).toContain('missing');
    expect(errText(said)).toContain(path);
    expect(said.out).toEqual([]);
    expect(p.journalHash()).toEqual(before);
    expect(await p.status()).toBe('draft');
  },
  T,
);

// AC-2: a matching report is shown as self-reported evidence, with its real disposition.

it(
  'AC-2 show publishes both full digests of a draft in text and JSON, sourceDigest being the SHA-256 of the LF brief',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    expect(qa.contractDigest).toMatch(HEX64);
    expect(qa.sourceDigest).toBe(sha256(BRIEF_LF));
    const { text } = await p.showText();
    expect(text).toContain(qa.contractDigest);
    expect(text).toContain(qa.sourceDigest);
  },
  T,
);

for (const disposition of ['ready-to-present', 'needs-clarification']) {
  it(
    `AC-2 a matching ${disposition} report is current in show, with its path, digest, disposition and the self-reported marker`,
    async () => {
      const p = await drafted();
      const { path, reportDigest } = await withCurrentReport(p, disposition);
      const { qa } = await p.showJson();
      expect(qa).toEqual({
        status: 'current',
        contractDigest: qa.contractDigest,
        sourceDigest: sha256(BRIEF_LF),
        path,
        reportDigest,
        disposition,
      });
      const { text } = await p.showText();
      for (const token of [
        'current',
        path,
        reportDigest,
        disposition,
        SELF_REPORTED,
        qa.contractDigest,
        qa.sourceDigest,
      ])
        expect(text).toContain(token);
    },
    T,
  );

  it(
    `AC-2 approve shows the current ${disposition} report on stderr before the Human prompt and approves`,
    async () => {
      const p = await drafted();
      const { path, reportDigest } = await withCurrentReport(p, disposition);
      const said = await p.approve(ID, [], { tty: true, answer: ID });
      expect(said.error).toBeUndefined();
      const err = errText(said);
      for (const token of ['current', path, reportDigest, disposition, SELF_REPORTED]) expect(err).toContain(token);
      expect(said.out.join('\n')).not.toContain(SELF_REPORTED);
      const prompt = said.log.indexOf('prompt');
      expect(indexIn(said.log, isErr(SELF_REPORTED))).toBeGreaterThanOrEqual(0);
      expect(indexIn(said.log, isErr(SELF_REPORTED))).toBeLessThan(prompt);
      expect(said.log.indexOf(`out:Approved ${ID} on setup v1`)).toBeGreaterThan(prompt);
      expect(await p.status()).toBe('approved');
    },
    T,
  );
}

it(
  'AC-2 the same spec with its keys in another order gives the same contractDigest in two projects',
  async () => {
    const a = await project();
    const b = await project();
    await a.draft(goalSpec());
    await b.draft(reverseKeys(goalSpec()) as Record<string, unknown>);
    const qaA = await a.qa();
    const qaB = await b.qa();
    expect(qaA.contractDigest).toBe(qaB.contractDigest);
    expect(qaA.sourceDigest).toBe(qaB.sourceDigest);
  },
  T,
);

it(
  'AC-2 changing one criterion text changes the contractDigest and the derived path',
  async () => {
    const a = await project();
    const b = await project();
    await a.draft(goalSpec(ID, 'valid QR works'));
    await b.draft(goalSpec(ID, 'valid QR works once'));
    const qaA = await a.qa();
    const qaB = await b.qa();
    expect(qaA.contractDigest).not.toBe(qaB.contractDigest);
    expect(qaA.sourceDigest).toBe(qaB.sourceDigest);
    expect(derivedPath(ID, qaA)).not.toBe(derivedPath(ID, qaB));
  },
  T,
);

it(
  'AC-2 contractDigest is the SHA-256 of the sorted-key JSON of the approved spec without source',
  async () => {
    const p = await drafted();
    const { contractDigest } = await p.qa();
    expect((await p.approve(ID, ON_BEHALF)).error).toBeUndefined();
    const doc = readFileSync(join(p.dir, '.apos', 'goals', ID, 'goal.md'), 'utf8');
    const json = /```json\n([\s\S]*?)\n```/.exec(doc)?.[1];
    expect(json).toBeDefined();
    const spec = JSON.parse(json!) as Record<string, unknown>;
    delete spec.source;
    expect(sha256(JSON.stringify(sortKeys(spec)))).toBe(contractDigest);
  },
  T,
);

// AC-3: a report that is not current is never shown as current, and the JSON shape stays stable.

it(
  'AC-3 the qa object has exactly six keys, one JSON document, and the verdict and exit code are unchanged',
  async () => {
    const p = await drafted();
    const without = await p.showJson();
    const qa = without.qa;
    expect(Object.keys(qa).sort()).toEqual(QA_KEYS);
    expect(without.code).toBe(3);
    expect(without.doc.verdict).toBe('unverifiable');
    p.put(derivedPath(ID, qa), reportText(headerLine({ ...matchingHeader(ID, qa), disposition: 'review-incomplete' })));
    const incomplete = await p.showJson();
    expect(Object.keys(incomplete.qa).sort()).toEqual(QA_KEYS);
    expect(incomplete.code).toBe(3);
    const strip = (doc: Record<string, unknown>) => ({ ...doc, qa: undefined });
    expect(strip(incomplete.doc)).toEqual(strip(without.doc));
    await withCurrentReport(p);
    const current = await p.showJson();
    expect(Object.keys(current.qa).sort()).toEqual(QA_KEYS);
    expect(current.code).toBe(3);
    expect(strip(current.doc)).toEqual(strip(without.doc));
  },
  T,
);

const staleCases: [string, (qa: Awaited<ReturnType<QaProject['qa']>>) => Header][] = [
  ['goalId', qa => ({ ...matchingHeader(ID, qa), goalId: 'GOAL-002' })],
  ['goalVersion', qa => ({ ...matchingHeader(ID, qa), goalVersion: 2 })],
  ['contractDigest', qa => ({ ...matchingHeader(ID, qa), contractDigest: sha256('another contract') })],
  ['sourceDigest', qa => ({ ...matchingHeader(ID, qa), sourceDigest: sha256('another brief') })],
];
for (const [field, header] of staleCases)
  it(
    `AC-3 a derived report with another ${field} is stale, with path, reportDigest and disposition null`,
    async () => {
      const p = await drafted();
      const { qa } = await statusWith(p, header);
      expect(qa).toMatchObject({ status: 'stale', path: null, reportDigest: null, disposition: null });
      const { text } = await p.showText();
      expect(text).toContain('stale');
      expect(text).not.toContain(SELF_REPORTED);
    },
    T,
  );

it(
  'AC-3 only an older qa-pre report under another 12-hex name is stale, and it is never opened',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const other = qa.contractDigest.startsWith('0') ? '111111111111' : '000000000000';
    // Not even a header: had it been opened, it could only be invalid.
    p.put(`.apos/goals/${ID}/reviews/qa-pre-${other}.md`, 'an older report, not opened\n');
    expect((await p.qa()).status).toBe('stale');
    expect((await p.showText()).text).not.toContain(SELF_REPORTED);
  },
  T,
);

it(
  'AC-3 a matching review-incomplete report is incomplete, never current',
  async () => {
    const p = await drafted();
    const { qa } = await statusWith(p, q => matchingHeader(ID, q, 'review-incomplete'));
    expect(qa).toMatchObject({ status: 'incomplete', path: null, reportDigest: null, disposition: null });
    const { text } = await p.showText();
    expect(text).toContain('incomplete');
    expect(text).not.toContain(SELF_REPORTED);
  },
  T,
);

it(
  'AC-3 no reviews directory, and an empty one, are missing',
  async () => {
    const p = await drafted();
    expect(existsSync(p.reviewsDir())).toBe(false);
    expect((await p.qa()).status).toBe('missing');
    mkdirSync(p.reviewsDir(), { recursive: true });
    expect((await p.qa()).status).toBe('missing');
  },
  T,
);

it(
  'AC-3 a reviews directory with only qa-post reports is missing',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    p.put(
      `.apos/goals/${ID}/reviews/qa-post-${qa.contractDigest.slice(0, 12)}.md`,
      reportText(headerLine({ ...matchingHeader(ID, qa), mode: 'post-build' })),
    );
    p.put(`.apos/goals/${ID}/reviews/qa-post-001.md`, '# post-build QA\n');
    const { qa: after } = await p.showJson();
    expect(after).toMatchObject({ status: 'missing', path: null, reportDigest: null, disposition: null });
  },
  T,
);

const invalidCases: [string, string | ((qa: Awaited<ReturnType<QaProject['qa']>>) => Header)][] = [
  ['no header line', '# QA trước duyệt'],
  ['a header that is not JSON', '<!-- {"schemaVersion": 1, "mode": -->'],
  ['schemaVersion 2', qa => ({ ...matchingHeader(ID, qa), schemaVersion: 2 })],
  ['mode post-build in a qa-pre name', qa => ({ ...matchingHeader(ID, qa), mode: 'post-build' })],
  ['an unknown disposition', qa => ({ ...matchingHeader(ID, qa), disposition: 'looks-fine' })],
];
for (const [name, header] of invalidCases)
  it(
    `AC-3 a derived report with ${name} is invalid`,
    async () => {
      const p = await drafted();
      const { qa, code } = await statusWith(p, header);
      expect(qa).toMatchObject({ status: 'invalid', path: null, reportDigest: null, disposition: null });
      expect(code).toBe(3);
      const { text } = await p.showText();
      expect(text).toContain('invalid');
      expect(text).not.toContain(SELF_REPORTED);
    },
    T,
  );

it(
  'AC-3 a header line with a BOM is invalid',
  async () => {
    const p = await drafted();
    const { qa } = await statusWith(p, q => `﻿${headerLine(matchingHeader(ID, q))}`);
    expect(qa.status).toBe('invalid');
  },
  T,
);

it(
  'AC-3 a header line ending in CR, with no spaces inside the delimiters and an extra key, is current',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const line = `<!--${JSON.stringify({ ...matchingHeader(ID, qa), reviewer: 'qa-bot' })}-->\r`;
    const path = derivedPath(ID, qa);
    const bytes = p.put(path, reportText(line));
    const { qa: after } = await p.showJson();
    expect(after).toMatchObject({
      status: 'current',
      path,
      reportDigest: sha256(bytes),
      disposition: 'ready-to-present',
    });
  },
  T,
);

const sized = (header: string, size: number): Buffer => {
  const head = Buffer.from(`${header}\n\n`, 'utf8');
  const tail = Buffer.from('\n', 'utf8');
  return Buffer.concat([head, Buffer.alloc(size - head.length - tail.length, 'x'), tail]);
};

it(
  'AC-3 a valid report of 131073 bytes is invalid',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const bytes = sized(headerLine(matchingHeader(ID, qa)), 131073);
    expect(bytes.length).toBe(131073);
    p.put(derivedPath(ID, qa), bytes);
    expect(await p.qa()).toMatchObject({ status: 'invalid', path: null, reportDigest: null, disposition: null });
  },
  T,
);

it(
  'AC-3 a valid report of exactly 131072 bytes is current',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const bytes = sized(headerLine(matchingHeader(ID, qa)), 131072);
    expect(bytes.length).toBe(131072);
    const path = derivedPath(ID, qa);
    p.put(path, bytes);
    expect(await p.qa()).toMatchObject({ status: 'current', path, reportDigest: sha256(bytes) });
  },
  T,
);

// AC-4: QA changes no approval condition, writes nothing and runs nothing; the combined approvals are unchanged.

it(
  'AC-4 a current report does not let a blocked ambiguity through: same refusal, no advisory, nothing recorded',
  async () => {
    const p = await project();
    const spec = goalSpec();
    const acceptance = spec.acceptance as Record<string, unknown>[];
    acceptance[0]!.ambiguity = { status: 'blocked', question: 'Which QR?' };
    await p.draft(spec);
    await withCurrentReport(p);
    expect((await p.qa()).status).toBe('current');
    const before = p.journalHash();
    const said = await p.approve(ID, ON_BEHALF);
    expect(said.error).toBe('Goal not approvable: Acceptance AC-1 has an open question: Which QR?');
    expect(said.err).toEqual([]);
    expect(said.out).toEqual([]);
    expect(p.journalHash()).toEqual(before);
    expect(await p.status()).toBe('draft');
  },
  T,
);

it(
  'AC-4 a current report does not replace a missing setup: same refusal, no advisory, nothing recorded',
  async () => {
    const p = await project(0);
    await p.draft();
    await withCurrentReport(p);
    expect((await p.qa()).status).toBe('current');
    const before = p.journalHash();
    const said = await p.approve(ID, ON_BEHALF);
    expect(said.error).toBe(
      `${ID} cannot be approved: there is no approved setup to pin it to, so locked acceptance tests, the test inventory, the close floor, the layer tools and the risk policy would be off. Draft, probe and approve a setup first (apos setup draft, apos setup probe --commit <sha>, apos setup approve), or approve with no setup on purpose: --no-setup --reason "<why>"`,
    );
    expect(said.err).toEqual([]);
    expect(p.journalHash()).toEqual(before);
    expect(await p.status()).toBe('draft');
  },
  T,
);

it(
  'AC-4 a current report does not make a never-approved setup version pinnable: same refusal, no advisory',
  async () => {
    const p = await drafted();
    await withCurrentReport(p);
    expect((await p.qa()).status).toBe('current');
    const before = p.journalHash();
    const said = await p.approve(ID, ['--setup-version', '7', ...ON_BEHALF]);
    expect(said.error).toBe('Setup version 7 was never approved (approved: 1)');
    expect(said.err).toEqual([]);
    expect(p.journalHash()).toEqual(before);
    expect(await p.status()).toBe('draft');
  },
  T,
);

it(
  'AC-4 a current report does not replace the Human confirmation: same refusal, nothing recorded',
  async () => {
    const p = await drafted();
    await withCurrentReport(p);
    expect((await p.qa()).status).toBe('current');
    const before = p.journalHash();
    const said = await p.approve(ID, []);
    expect(said.error).toBe(
      'goal approve is a Human decision: confirm in an interactive terminal or pass --on-behalf "<why>"',
    );
    expect(said.out).toEqual([]);
    expect(p.journalHash()).toEqual(before);
    expect(await p.status()).toBe('draft');
  },
  T,
);

it(
  'AC-4 a valid --no-setup --reason approval with an invalid report still approves and shows the advisory',
  async () => {
    const p = await project(0);
    await p.draft();
    const qa = await p.qa();
    p.put(derivedPath(ID, qa), 'no header here\n');
    expect((await p.qa()).status).toBe('invalid');
    const said = await p.approve(ID, ['--no-setup', '--reason', 'spike without checks', ...ON_BEHALF]);
    expect(said.error).toBeUndefined();
    expect(said.out).toEqual([`Approved ${ID}`]);
    expect(errText(said)).toContain('invalid');
    expect(said.err.at(-1)).toBe(
      `${ID} has no setup: locked acceptance tests, the test inventory, the close floor, the layer tools and the risk policy are off for it (draft, probe and approve a setup with apos setup draft|probe|approve to have them on later Goals)`,
    );
    const { doc } = await p.showJson();
    expect(doc.status).toBe('approved');
    expect(doc.setupVersion).toBeNull();
  },
  T,
);

it(
  'AC-4 goal show leaves the journal and .apos byte-identical and runs no setup tool',
  async () => {
    const p = await drafted();
    await withCurrentReport(p);
    expect(existsSync(p.marker)).toBe(false);
    const journal = p.journalHash();
    const apos = p.aposHash();
    expect((await p.qa()).status).toBe('current');
    await p.showText();
    expect(p.journalHash()).toEqual(journal);
    expect(p.aposHash()).toEqual(apos);
    // An invalid report whose body looks like a command changes nothing either.
    p.put(derivedPath(ID, await p.qa()), `$(node ${JSON.stringify(join(p.dir, 'report.cjs'))} x y)\n`);
    const withInvalid = p.aposHash();
    expect((await p.qa()).status).toBe('invalid');
    await p.showText();
    expect(p.journalHash()).toEqual(journal);
    expect(p.aposHash()).toEqual(withInvalid);
    expect(existsSync(p.marker)).toBe(false);
  },
  T,
);

for (const [command, open, goalId] of [
  [
    'bug',
    ['bug', 'open', 'QR check-in twice', '--given', 'a valid QR', '--when', 'scanned twice', '--then', 'one check-in'],
    'GOAL-BUG-001',
  ],
  ['maintenance', ['maintenance', 'open', 'Bump the QR library', '--paths', 'vendor/**'], 'GOAL-MAINT-001'],
] as const)
  it(
    `AC-4 ${command} approve prints the same stdout and stderr with and without a qa-pre file, and no advisory`,
    async () => {
      const runs = [];
      for (const withFile of [false, true]) {
        const p = await project();
        await p.ok([...open]);
        const qa = await p.qa(goalId);
        if (withFile) p.put(derivedPath(goalId, qa), reportText(headerLine(matchingHeader(goalId, qa))));
        const said = await p.ok([command, 'approve', goalId, ...ON_BEHALF]);
        runs.push({ said, path: derivedPath(goalId, qa) });
      }
      const [plain, file] = runs;
      expect(file!.said.out).toEqual(plain!.said.out);
      expect(file!.said.err).toEqual(plain!.said.err);
      for (const token of [SELF_REPORTED, file!.path]) expect(errText(file!.said)).not.toContain(token);
    },
    T,
  );

// AC-5: only a regular file at the derived name, inside reviews, within the limits; nothing in it is run or followed.

/** show keeps its exit code and verdict, the status is `expected`, and a valid approve still succeeds. */
const stillWorks = async (p: QaProject, expected: string) => {
  const { qa, code, doc } = await p.showJson();
  expect(qa).toMatchObject({ status: expected });
  if (expected !== 'current') expect(qa).toMatchObject({ path: null, reportDigest: null, disposition: null });
  expect(code).toBe(3);
  expect(doc.verdict).toBe('unverifiable');
  const { text } = await p.showText();
  expect(text).toContain(expected);
  const said = await p.approve(ID, ON_BEHALF);
  expect(said.error).toBeUndefined();
  expect(said.out).toEqual([`Approved ${ID} on setup v1`]);
  expect(errText(said)).toContain(expected);
  expect(await p.status()).toBe('approved');
};

it(
  'AC-5 a symlink at the derived file pointing inside reviews is invalid, and show and approve still work',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const target = p.put(`.apos/goals/${ID}/reviews/target.md`, reportText(headerLine(matchingHeader(ID, qa))));
    expect(target.length).toBeGreaterThan(0);
    const linked = symlinksWork('target.md', join(p.dir, derivedPath(ID, qa)), 'file');
    await stillWorks(p, linked ? 'invalid' : 'missing');
  },
  T,
);

it(
  'AC-5 a symlink at the derived file pointing outside the repo is invalid, and show and approve still work',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const target = join(p.outside, 'report.md');
    writeFileSync(target, reportText(headerLine(matchingHeader(ID, qa))));
    mkdirSync(p.reviewsDir(), { recursive: true });
    const linked = symlinksWork(target, join(p.dir, derivedPath(ID, qa)), 'file');
    await stillWorks(p, linked ? 'invalid' : 'missing');
  },
  T,
);

it(
  'AC-5 a symlink at the reviews directory is invalid, and show and approve still work',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const elsewhere = join(p.outside, 'reviews');
    mkdirSync(elsewhere);
    writeFileSync(
      join(elsewhere, `qa-pre-${qa.contractDigest.slice(0, 12)}.md`),
      reportText(headerLine(matchingHeader(ID, qa))),
    );
    mkdirSync(join(p.dir, '.apos', 'goals', ID), { recursive: true });
    const linked = symlinksWork(elsewhere, p.reviewsDir(), 'dir');
    await stillWorks(p, linked ? 'invalid' : 'missing');
  },
  T,
);

it(
  'AC-5 a directory at the derived name is invalid, and show and approve still work',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    mkdirSync(join(p.dir, derivedPath(ID, qa)), { recursive: true });
    await stillWorks(p, 'invalid');
  },
  T,
);

it(
  'AC-5 an unreadable derived file is invalid where permissions deny the read, and show and approve still work',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const file = join(p.dir, derivedPath(ID, qa));
    p.put(derivedPath(ID, qa), reportText(headerLine(matchingHeader(ID, qa))));
    chmodSync(file, 0o000);
    let readable = true;
    try {
      closeSync(openSync(file, 'r'));
    } catch {
      readable = false;
    }
    try {
      // Root, or a platform without POSIX modes, still reads it: then it is a matching report.
      await stillWorks(p, readable ? 'current' : 'invalid');
    } finally {
      chmodSync(file, 0o600);
    }
  },
  T,
);

it(
  'AC-5 shell-like text in the body is only data: nothing runs and the status comes from the header',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const pwned = join(p.outside, 'PWNED');
    const body = [
      `$(touch ${pwned})`,
      `\`touch ${pwned}\``,
      `; touch ${pwned}; rm -rf ${p.dir}`,
      `<!-- ${JSON.stringify({ ...matchingHeader(ID, qa), disposition: 'review-incomplete' })} -->`,
      '',
    ].join('\n');
    const path = derivedPath(ID, qa);
    const bytes = p.put(path, reportText(headerLine(matchingHeader(ID, qa)), body));
    expect(await p.qa()).toMatchObject({
      status: 'current',
      path,
      reportDigest: sha256(bytes),
      disposition: 'ready-to-present',
    });
    await p.showText();
    const said = await p.approve(ID, ON_BEHALF);
    expect(said.error).toBeUndefined();
    expect(existsSync(pwned)).toBe(false);
    expect(existsSync(join(p.dir, 'PWNED'))).toBe(false);
    expect(existsSync(join(p.reviewsDir(), 'PWNED'))).toBe(false);
  },
  T,
);

it(
  'AC-5 ../ text in header fields is never followed: the path is the derived one and the status comes from the header',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    writeFileSync(join(p.outside, 'secret.md'), reportText(headerLine(matchingHeader(ID, qa))));
    const path = derivedPath(ID, qa);
    const escape = `../../../../${p.outside.split(/[\\/]/).pop()}/secret.md`;
    const bytes = p.put(path, reportText(headerLine({ ...matchingHeader(ID, qa), path: escape, report: escape })));
    expect(await p.qa()).toMatchObject({ status: 'current', path, reportDigest: sha256(bytes) });
    p.put(path, reportText(headerLine({ ...matchingHeader(ID, qa), goalId: `../${ID}` })));
    const { qa: stale } = await p.showJson();
    expect(stale).toMatchObject({ status: 'stale', path: null, reportDigest: null, disposition: null });
    expect((await p.showText()).text).not.toContain(escape);
  },
  T,
);

it(
  'AC-5 more than 256 non-matching entries and no derived file is invalid, promptly',
  async () => {
    const p = await drafted();
    const reviews = p.reviewsDir();
    mkdirSync(reviews, { recursive: true });
    for (let i = 0; i < 300; i++) writeFileSync(join(reviews, `note-${String(i).padStart(3, '0')}.md`), '');
    const started = Date.now();
    expect(await p.qa()).toMatchObject({ status: 'invalid', path: null, reportDigest: null, disposition: null });
    expect(Date.now() - started).toBeLessThan(15_000);
    const said = await p.approve(ID, ON_BEHALF);
    expect(said.error).toBeUndefined();
    expect(errText(said)).toContain('invalid');
  },
  T,
);

it(
  'AC-5 another qa-pre report among 200 other entries and no derived file is stale',
  async () => {
    const p = await drafted();
    const qa = await p.qa();
    const reviews = p.reviewsDir();
    mkdirSync(reviews, { recursive: true });
    for (let i = 0; i < 200; i++) writeFileSync(join(reviews, `note-${String(i).padStart(3, '0')}.md`), '');
    const other = qa.contractDigest.startsWith('a') ? 'bbbbbbbbbbbb' : 'aaaaaaaaaaaa';
    writeFileSync(join(reviews, `qa-pre-${other}.md`), reportText(headerLine(matchingHeader(ID, qa))));
    expect(await p.qa()).toMatchObject({ status: 'stale', path: null, reportDigest: null, disposition: null });
  },
  T,
);
