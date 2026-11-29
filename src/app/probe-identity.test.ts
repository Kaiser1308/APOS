import { expect, it } from 'vitest';
import { normalizeProbeTest, probePath } from './probe-identity.js';

it('normalizes relative paths but cannot attribute absolute or escaping paths to a part', () => {
  expect(probePath('./app\\tests/x.ts')).toBe('app/tests/x.ts');
  expect(probePath('/outside/app/tests/x.ts')).toBeUndefined();
  expect(probePath('C:\\repo\\app\\tests\\x.ts')).toBeUndefined();
  expect(probePath('app/../other/x.ts')).toBeUndefined();
  expect(normalizeProbeTest({ id: '/outside/x.ts::case', file: '/outside/x.ts', status: 'pass' })).toEqual({
    id: '/outside/x.ts::case',
    status: 'pass',
    identityUnstable: true,
  });
});
