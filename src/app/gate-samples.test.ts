import { expect, it } from 'vitest';
import { GateSamples } from './gate-samples.js';

it('keeps independent slots, invocation contexts and gate lifetimes separate', () => {
  const samples = new GateSamples<number>();
  let calls = 0;
  const execute = () => ++calls;
  expect(samples.obtain('context A', 0, execute)).toEqual({ sample: 1, shared: false });
  expect(samples.obtain('context A', 1, execute)).toEqual({ sample: 2, shared: false });
  expect(samples.obtain('context A', 0, execute)).toEqual({ sample: 1, shared: true });
  expect(samples.obtain('context B', 0, execute).sample).toBe(3);
  expect(samples.obtain(undefined, 0, execute).sample).toBe(4);
  expect(samples.obtain(undefined, 0, execute).sample).toBe(5);
  expect(new GateSamples<number>().obtain('context A', 0, execute).sample).toBe(6);
});
