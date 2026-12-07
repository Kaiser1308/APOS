import type { CheckResult } from '../domain/gate.js';
import type { ProjectSetup } from '../domain/project-setup.js';
import type { TestOutcome } from '../domain/results/index.js';
import type { TestMapEntry } from '../domain/test-lock.js';

/** Force only tools that can report the locked layers, regardless of floor, flags, or reductions. */
export function closeLockTools(setup: ProjectSetup, entries: TestMapEntry[]): string[] {
  return entries.flatMap(entry =>
    (setup.parts[entry.part]?.layers[entry.layer] ?? [])
      .filter(tool => tool.format === 'junit' || tool.format === 'apos-json')
      .map(tool => `${entry.part}.${entry.layer}.${tool.id}`),
  );
}

export function recordLockOwners(owners: Map<string, Set<string>>, part: string, layer: string, tests: TestOutcome[]) {
  const key = `${part}.${layer}`;
  const ids = owners.get(key) ?? new Set<string>();
  for (const test of tests) ids.add(test.id);
  owners.set(key, ids);
}

/** An ID absent from every lock-commit report has no proven owner and cannot be silently dropped. */
export function closeLockOwnershipChecks(entries: TestMapEntry[], owners: Map<string, Set<string>>): CheckResult[] {
  return entries.flatMap(entry => {
    const key = `${entry.part}.${entry.layer}`;
    return entry.testIds
      .filter(id => !owners.get(key)?.has(id))
      .map(id => ({
        checkId: 'APOS-LOCKED',
        status: 'unverifiable' as const,
        reason: `${entry.acceptanceId} ${key} ${id}: locked test ownership could not be established from the lock commit`,
        base: [],
        delivery: [],
        newFailures: [],
      }));
  });
}
