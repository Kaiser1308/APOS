/** One synchronous gate owns one collection. A slot denotes an independent sample. */
export class GateSamples<T> {
  private readonly samples = new Map<string, Map<number, T>>();

  obtain(key: string | undefined, slot: number, execute: () => T): { sample: T; shared: boolean } {
    if (key === undefined) return { sample: execute(), shared: false };
    const slots = this.samples.get(key) ?? new Map<number, T>();
    const existing = slots.get(slot);
    if (existing !== undefined) return { sample: existing, shared: true };
    const sample = execute();
    slots.set(slot, sample);
    this.samples.set(key, slots);
    return { sample, shared: false };
  }
}
