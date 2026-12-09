import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { parseGoalSpec } from './contracts.js';
import {
  QA_REPORT_MAX_BYTES,
  contractDigest,
  isQaPreReportName,
  parseQaHeader,
  qaFindingOf,
  qaIdentity,
  qaJson,
  qaReportPath,
} from './qa-report.js';

const spec = (extra: Record<string, unknown> = {}) =>
  parseGoalSpec({
    id: 'GOAL-001',
    version: 1,
    outcome: 'check in',
    scope: ['QR'],
    source: { path: 'brief.md', sha256: 'a'.repeat(64), capturedAt: '2026-01-01T00:00:00.000Z', origin: 'human' },
    requirements: [{ id: 'R-1', sourceSpan: 'l1', text: 'one check-in', disposition: 'acceptance' }],
    acceptance: [{ id: 'AC-1', text: 'works', requirementIds: ['R-1'], checkIds: ['CHK-1'] }],
    checks: [{ id: 'CHK-1', kind: 'command', command: 'npm test', expect: 'pass' }],
    ...extra,
  });
const identity = qaIdentity(spec());
const header = (fields: Record<string, unknown> = {}) =>
  `<!-- ${JSON.stringify({ schemaVersion: 1, mode: 'pre-approval', ...identity, disposition: 'ready-to-present', ...fields })} -->`;
const bytes = (text: string) => Buffer.from(text, 'utf8');

describe('contractDigest', () => {
  it('ignores the source and key order, and follows the contract', () => {
    const moved = spec({
      source: { path: 'x.md', sha256: 'b'.repeat(64), capturedAt: '2027-01-01T00:00:00Z', origin: 'pm' },
    });
    expect(contractDigest(moved)).toBe(identity.contractDigest);
    expect(contractDigest(spec({ outcome: 'check in twice' }))).not.toBe(identity.contractDigest);
    expect(identity.contractDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(identity.sourceDigest).toBe('a'.repeat(64));
  });

  it('is the SHA-256 of the sorted-key JSON without source', () => {
    const sort = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(sort)
        : value && typeof value === 'object'
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map(key => [key, sort((value as Record<string, unknown>)[key])]),
            )
          : value;
    const plain = JSON.parse(JSON.stringify(spec())) as Record<string, unknown>;
    delete plain.source;
    expect(
      createHash('sha256')
        .update(JSON.stringify(sort(plain)))
        .digest('hex'),
    ).toBe(identity.contractDigest);
  });

  it('derives the report path from the first 12 hex', () => {
    expect(qaReportPath(identity)).toBe(
      `.apos/goals/GOAL-001/reviews/qa-pre-${identity.contractDigest.slice(0, 12)}.md`,
    );
    expect(isQaPreReportName('qa-pre-0123456789ab.md')).toBe(true);
    expect(isQaPreReportName('qa-pre-0123456789AB.md')).toBe(false);
    expect(isQaPreReportName('qa-post-0123456789ab.md')).toBe(false);
  });
});

describe('qaFindingOf', () => {
  it('is current for a matching header, with the digest of the bytes', () => {
    const report = bytes(`${header()}\n\nbody\n`);
    expect(qaFindingOf(identity, report)).toEqual({
      status: 'current',
      reportDigest: createHash('sha256').update(report).digest('hex'),
      disposition: 'ready-to-present',
    });
  });

  it('tolerates CR, no inner spaces and extra keys; rejects a BOM', () => {
    const tight = header({ reviewer: 'x' }).replace('<!-- ', '<!--').replace(' -->', '-->');
    expect(qaFindingOf(identity, bytes(`${tight}\r\nbody`)).status).toBe('current');
    expect(qaFindingOf(identity, bytes(`﻿${header()}\n`)).status).toBe('invalid');
    expect(parseQaHeader(bytes('# no header'))).toBeUndefined();
  });

  it.each([
    ['goalId', { goalId: '../GOAL-001' }, 'stale'],
    ['goalVersion', { goalVersion: 2 }, 'stale'],
    ['contractDigest', { contractDigest: 'c'.repeat(64) }, 'stale'],
    ['sourceDigest', { sourceDigest: 'c'.repeat(64) }, 'stale'],
    ['review-incomplete', { disposition: 'review-incomplete' }, 'incomplete'],
    ['schemaVersion 2', { schemaVersion: 2 }, 'invalid'],
    ['post-build', { mode: 'post-build' }, 'invalid'],
    ['unknown disposition', { disposition: 'fine' }, 'invalid'],
    ['short digest', { contractDigest: 'c'.repeat(12) }, 'invalid'],
    ['fractional version', { goalVersion: 1.5 }, 'invalid'],
  ])('%s gives %s', (_name, fields, status) => {
    expect(qaFindingOf(identity, bytes(`${header(fields)}\n`)).status).toBe(status);
  });

  it('allows the size limit and refuses one byte more', () => {
    const at = (size: number) => {
      const head = bytes(`${header()}\n`);
      return Buffer.concat([head, Buffer.alloc(size - head.length, 'x')]);
    };
    expect(qaFindingOf(identity, at(QA_REPORT_MAX_BYTES)).status).toBe('current');
    expect(qaFindingOf(identity, at(QA_REPORT_MAX_BYTES + 1)).status).toBe('invalid');
  });
});

describe('qaJson', () => {
  it('nulls path, digest and disposition unless current', () => {
    const base = { ...identity, path: 'p', reportDigest: 'd', disposition: 'ready-to-present' as const };
    expect(qaJson({ ...base, status: 'current' })).toMatchObject({ path: 'p', reportDigest: 'd' });
    expect(qaJson({ ...base, status: 'stale' })).toEqual({
      status: 'stale',
      contractDigest: identity.contractDigest,
      sourceDigest: identity.sourceDigest,
      path: null,
      reportDigest: null,
      disposition: null,
    });
  });
});
