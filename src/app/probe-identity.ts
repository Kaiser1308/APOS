import { posix } from 'node:path';
import type { TestOutcome } from '../domain/results/index.js';

/** Only normalize repository-relative paths; absolute and escaping paths cannot prove a part identity. */
export function probePath(file: string): string | undefined {
  const path = file.replaceAll('\\', '/');
  if (!path || path.startsWith('/') || /^[a-z]:/i.test(path) || path.split('/').includes('..')) return undefined;
  const normalized = posix.normalize(path);
  return normalized === '.' ? undefined : normalized;
}

export function normalizeProbeTest(test: TestOutcome): TestOutcome {
  if (!test.file) return test;
  const file = probePath(test.file);
  if (!file) {
    const rest = { ...test };
    delete rest.file;
    return { ...rest, identityUnstable: true };
  }
  const id = test.id.startsWith(`${test.file}::`) ? `${file}${test.id.slice(test.file.length)}` : test.id;
  return { ...test, file, id };
}

/** Equal file and name with different classnames may be distinct tests or scope-dependent classnames. */
export function hasAmbiguousClassnames(entries: { layer: string; tests: TestOutcome[] }[]): boolean {
  const seen = new Map<string, { layer: string; id: string }[]>();
  for (const entry of entries)
    for (const test of entry.tests) {
      if (!test.file || test.status === 'skip') continue;
      const separator = test.id.indexOf('::');
      if (separator < 0) continue;
      const key = JSON.stringify([test.file, test.id.slice(separator + 2)]);
      const previous = seen.get(key) ?? [];
      if (previous.some(item => item.layer !== entry.layer && item.id !== test.id)) return true;
      previous.push({ layer: entry.layer, id: test.id });
      seen.set(key, previous);
    }
  return false;
}
