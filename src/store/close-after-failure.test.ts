import { expect, it, vi } from 'vitest';
import { closeAfterFailure } from './close-after-failure.js';

it('closes and returns the original error when close succeeds', () => {
  const error = new Error('original');
  const close = vi.fn();
  expect(closeAfterFailure(error, close)).toBe(error);
  expect(close).toHaveBeenCalledTimes(1);
  expect((error as Error & { suppressed?: unknown }).suppressed).toBeUndefined();
});

it('keeps the original error and attaches a failing close as suppressed', () => {
  const error = new Error('original');
  const cleanup = new Error('close failed');
  const result = closeAfterFailure(error, () => {
    throw cleanup;
  });
  expect(result).toBe(error);
  expect((error as Error & { suppressed?: unknown }).suppressed).toBe(cleanup);
  expect(Object.keys(error)).not.toContain('suppressed');
});

it('still returns a frozen or non-Error original unchanged when close fails', () => {
  const frozen = Object.freeze(new Error('frozen'));
  const failing = () => {
    throw new Error('close failed');
  };
  expect(closeAfterFailure(frozen, failing)).toBe(frozen);
  expect(closeAfterFailure('text', failing)).toBe('text');
});
