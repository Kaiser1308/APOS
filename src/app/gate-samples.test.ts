import { expect, it } from 'vitest';
import { GateSamples, type Sample } from './gate-samples.js';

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

it('deep-freezes a retained sample: exec result, report, its tests and each outcome', () => {
  const samples = new GateSamples<Sample>();
  const make = (): Sample => ({
    reusable: true,
    runId: 'run',
    exec: { exitCode: 0, timedOut: false, output: 'ok' },
    report: { kind: 'tests', tests: [{ id: 'A > a', status: 'pass' }] } as Sample['report'],
  });
  const { sample } = samples.obtain('key', 0, make, () => true);
  const other = samples.obtain('key', 0, make).sample;
  expect(other).toBe(sample);
  const report = sample.report as { tests: { status: string }[] };
  expect(() => {
    sample.exec.output = 'changed';
  }).toThrow(TypeError);
  expect(() => {
    (sample.report as { kind: string }).kind = 'unreadable';
  }).toThrow(TypeError);
  expect(() => report.tests.push({ status: 'fail' })).toThrow(TypeError);
  expect(() => {
    report.tests[0]!.status = 'fail';
  }).toThrow(TypeError);
  expect(other.exec.output).toBe('ok');
  expect((other.report as { tests: { status: string }[] }).tests).toEqual([{ id: 'A > a', status: 'pass' }]);
});

it('leaves a sample it does not retain unfrozen', () => {
  const { sample } = new GateSamples<{ value: number }>().obtain(
    'key',
    0,
    () => ({ value: 1 }),
    () => false,
  );
  sample.value = 2;
  expect(sample.value).toBe(2);
});
