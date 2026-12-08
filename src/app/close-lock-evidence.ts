import type { CheckResult } from '../domain/gate.js';
import type { ProjectSetup } from '../domain/project-setup.js';
import type { TestOutcome } from '../domain/results/index.js';
import type { TestMapEntry } from '../domain/test-lock.js';
import type { GoalState } from '../domain/transitions.js';
import type { LayerRun, Stage } from '../domain/layer-plan.js';

type CloseInput = { stage: Stage; postMergeVerified?: string };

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
export function closeLockOwnershipChecks(
  entries: TestMapEntry[],
  owners: Map<string, Set<string>>,
  checks: CheckResult[],
  setup: ProjectSetup,
): CheckResult[] {
  return entries.flatMap(entry => {
    const key = `${entry.part}.${entry.layer}`;
    const missing = entry.testIds.filter(id => !owners.get(key)?.has(id));
    if (!missing.length) return [];
    const tools = new Set((setup.parts[entry.part]?.layers[entry.layer] ?? []).map(tool => `${key}.${tool.id}`));
    const executions = checks
      .filter(check => tools.has(check.checkId))
      .flatMap(check => {
        const sources = check.executions ?? [];
        const base = sources.filter(source => source.side === 'base');
        // A failed delivery attempt can prevent the corresponding base from running.
        return (base.length ? base : sources).map(source => ({
          ...source,
          reason: 'layer evidence for lock ownership',
        }));
      });
    return missing.map(id => ({
      checkId: 'APOS-LOCKED',
      executions,
      status: 'unverifiable' as const,
      reason: `${entry.acceptanceId} ${key} ${id}: locked test ownership could not be established from the lock commit`,
      base: [],
      delivery: [],
      newFailures: [],
    }));
  });
}

export function closeLockApplies(state: GoalState, input: CloseInput, run: LayerRun): boolean {
  return (
    input.stage === 'close' &&
    (state.testLock?.map.some(entry => entry.part === run.part && entry.layer === run.layer) ?? false)
  );
}

/** Duplicate IDs within one tool report cannot identify which outcome proves a locked test. */
export function closeLockAmbiguity(
  state: GoalState,
  input: CloseInput,
  run: LayerRun,
  tests: TestOutcome[],
): string | undefined {
  if (!closeLockApplies(state, input, run)) return undefined;
  const locked = new Set(
    (state.testLock?.map ?? [])
      .filter(entry => entry.part === run.part && entry.layer === run.layer)
      .flatMap(entry => entry.testIds),
  );
  const duplicate = duplicateLockedTestId(tests, locked);
  return duplicate
    ? `duplicate locked test ID ${duplicate} in ${run.part}.${run.layer}.${run.tool.id} report`
    : undefined;
}

/** Check one tool report at a time so identical IDs from separate tools remain independent. */
export function duplicateLockedTestId(tests: TestOutcome[], locked: ReadonlySet<string>): string | undefined {
  const seen = new Set<string>();
  for (const test of tests) {
    const original = test.identityUnstable ? test.id.replace(/#\d+$/, '') : undefined;
    if (test.identityUnstable && locked.has(test.id)) return test.id;
    if (original && locked.has(original)) return original;
    if (locked.has(test.id) && seen.has(test.id)) return test.id;
    seen.add(test.id);
  }
  return undefined;
}
