import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';
import { READABLE } from './page-readable.js';
const summarize = (value: unknown, kind = 'notice'): { title: string; rows: [string, string[]][] } =>
  runInNewContext(READABLE + '; summarizeRecord(input, kind)', { input: value, kind });
it('explains known decisions, package reasons and pending Human gates', () => {
  expect(summarize({ kind: 'product', note: 'Which retry policy?' })).toMatchObject({
    title: 'Cần anh quyết định về yêu cầu',
  });
  expect(summarize({ kind: 'lead-question', note: 'Question' }).rows).toContainEqual([
    'Nội dung ghi nhận',
    ['Question'],
  ]);
  expect(
    summarize({ why: 'package-needs-human', packageId: 'WP-UI', reasons: ['manual pending', 'unverifiable'] }).rows,
  ).toContainEqual(['Lý do', ['manual pending', 'unverifiable']]);
  for (const kind of ['awaiting-approval', 'awaiting-selection', 'awaiting-outcome'])
    expect(summarize('recorded detail', kind).title).toContain('anh');
});
it('retains unknown, incomplete, nested and hostile values as text', () => {
  expect(summarize({ required: [], nested: { empty: {} } }).rows).toEqual([
    ['required', ['[]']],
    ['nested', ['empty: {}']],
  ]);
  const hostile = '<img src=x onerror=alert(1)>';
  expect(summarize({ kind: 'future', extra: { unsafe: hostile }, count: 0 }).rows).toContainEqual([
    'extra',
    ['unsafe: ' + hostile],
  ]);
  expect(summarize({ kind: 'lead-question' }).rows).toHaveLength(1);
  expect(summarize({ note: JSON.stringify({ kind: 'intent-gap', note: hostile }) }).rows.flat(2)).toContain(
    'Nội dung ghi nhận: ' + hostile,
  );
  expect(summarize(null).rows).toContainEqual(['Nội dung ghi nhận', ['null']]);
  expect(summarize('{broken').rows).toContainEqual(['Nội dung ghi nhận', ['{broken']]);
});
