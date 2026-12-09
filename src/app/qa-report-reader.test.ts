import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { qaReportName, type QaIdentity } from '../domain/qa-report.js';
import { readQaReport } from './qa-report-reader.js';

const identity: QaIdentity = {
  goalId: 'GOAL-001',
  goalVersion: 1,
  contractDigest: 'a'.repeat(64),
  sourceDigest: 'b'.repeat(64),
};
const header = `<!-- ${JSON.stringify({ schemaVersion: 1, mode: 'pre-approval', ...identity, disposition: 'needs-clarification' })} -->\n`;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-qa-reader-'));
  dirs.push(dir);
  return dir;
};
const reviews = (root: string) => join(root, '.apos', 'goals', 'GOAL-001', 'reviews');
const withReviews = () => {
  const root = repo();
  mkdirSync(reviews(root), { recursive: true });
  return root;
};
const linked = (target: string, path: string, type: 'file' | 'dir') => {
  try {
    symlinkSync(target, path, process.platform === 'win32' && type === 'dir' ? 'junction' : type);
    return true;
  } catch {
    return false;
  }
};

describe('readQaReport', () => {
  it('is missing with no .apos, no reviews or an empty reviews directory', () => {
    expect(readQaReport(repo(), identity).status).toBe('missing');
    expect(readQaReport(withReviews(), identity).status).toBe('missing');
  });

  it('is current for a matching derived report', () => {
    const root = withReviews();
    writeFileSync(join(reviews(root), qaReportName(identity.contractDigest)), header);
    expect(readQaReport(root, identity)).toMatchObject({ status: 'current', disposition: 'needs-clarification' });
  });

  it('is invalid for an id that is not one path segment', () => {
    expect(readQaReport(withReviews(), { ...identity, goalId: '../GOAL-001' }).status).toBe('invalid');
  });

  it('is invalid when a directory on the way is a link', () => {
    const root = repo();
    const elsewhere = repo();
    mkdirSync(join(elsewhere, 'reviews'));
    writeFileSync(join(elsewhere, 'reviews', qaReportName(identity.contractDigest)), header);
    mkdirSync(join(root, '.apos'));
    expect(readQaReport(root, identity).status).toBe('missing');
    const made = linked(elsewhere, join(root, '.apos', 'goals'), 'dir');
    expect(readQaReport(root, identity).status).toBe(made ? 'invalid' : 'missing');
  });

  it('is invalid for a FIFO at the derived name, without blocking', () => {
    if (process.platform === 'win32') return;
    const root = withReviews();
    execFileSync('mkfifo', [join(reviews(root), qaReportName(identity.contractDigest))]);
    expect(readQaReport(root, identity).status).toBe('invalid');
  });

  it('lists at most 256 entries before deciding', () => {
    const root = withReviews();
    for (let i = 0; i < 256; i++) writeFileSync(join(reviews(root), `n-${i}.md`), '');
    expect(readQaReport(root, identity).status).toBe('missing');
    writeFileSync(join(reviews(root), 'n-256.md'), '');
    expect(readQaReport(root, identity).status).toBe('invalid');
  });

  it('is stale for another qa-pre regular file, not for a directory of that name', () => {
    const root = withReviews();
    mkdirSync(join(reviews(root), 'qa-pre-0123456789ab.md'));
    expect(readQaReport(root, identity).status).toBe('missing');
    writeFileSync(join(reviews(root), 'qa-pre-ba9876543210.md'), 'not opened');
    expect(readQaReport(root, identity).status).toBe('stale');
  });
});
