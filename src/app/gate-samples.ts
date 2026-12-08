import type { ExecutionSource } from '../domain/gate.js';
import type { ParsedReport } from '../domain/results/index.js';
import type { ExecResult } from './shell-executor.js';

/** A retained sample is seen by every later consumer, so none of them may change it. */
function deepFreeze(value: unknown, seen = new WeakSet<object>()): void {
  if (typeof value !== 'object' || value === null || seen.has(value)) return;
  seen.add(value);
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child, seen);
}

/** One synchronous gate owns one collection. A slot denotes an independent sample. */
export class GateSamples<T> {
  private readonly samples = new Map<string, Map<number, T>>();

  obtain(
    key: string | undefined,
    slot: number,
    execute: () => T,
    retain: (value: T) => boolean = () => true,
  ): { sample: T; shared: boolean } {
    if (key === undefined) return { sample: execute(), shared: false };
    const slots = this.samples.get(key) ?? new Map<number, T>();
    const existing = slots.get(slot);
    if (existing !== undefined) return { sample: existing, shared: true };
    const sample = execute();
    if (retain(sample)) {
      deepFreeze(sample);
      slots.set(slot, sample);
      this.samples.set(key, slots);
    }
    return { sample, shared: false };
  }
}

/** Only submit/integration inventory and planned full-layer reads receive these slots. */
export type SampleRequest = {
  gate?: GateSamples<Sample>;
  setup: string;
  side: 'base' | 'delivery';
  slot: number;
  evidence: ExecutionSource[];
};

export type Sample = { reusable?: boolean; runId?: string; exec: ExecResult; report?: ParsedReport };
