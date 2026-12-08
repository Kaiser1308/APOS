import type { GateSamples, Sample } from './gate-samples.js';
import type { ExecutionSource } from '../domain/gate.js';
import { testSetOf, type TestSet } from '../domain/assurance.js';
import type { LayerId } from '../domain/layers.js';
import type { ProjectSetup } from '../domain/project-setup.js';
import type { LayerOutcome, LockedLayer, TestLock } from '../domain/test-lock.js';
import type { ToolRunner } from './layer-runner.js';
import type { PostMergeEvidence } from './post-merge-evidence.js';

/** Run the requested full layers and keep the execution sources used by assurance checks. */
export function runAssuranceTests(
  runner: ToolRunner,
  setup: ProjectSetup,
  wanted: Map<string, { part: string; layer: LayerId }>,
  commit: string,
  lock?: TestLock,
  evidence?: PostMergeEvidence,
  sample?: {
    gate?: GateSamples<Sample>;
    side: ExecutionSource['side'];
    independent?: ReadonlyArray<{ part: string; layer: LayerId }>;
  },
) {
  const executions: ExecutionSource[] = [];
  const setupKey = sample?.gate ? JSON.stringify(setup) : '';
  const outcomes: LayerOutcome[] = [];
  const problems: string[] = [];
  for (const { part, layer } of wanted.values()) {
    const where = setup.parts[part];
    if (!where) continue;
    const locked =
      lock &&
      new Set(lock.map.filter(entry => entry.part === part && entry.layer === layer).flatMap(entry => entry.testIds));
    const tools = where.layers[layer] ?? [];
    // Slot one keeps the lock proof independent from the layer's first delivery sample.
    // When a stability check plans a second sample, it can consume that existing slot.
    const slot =
      sample?.side === 'delivery' && sample.independent?.some(entry => entry.part === part && entry.layer === layer)
        ? 1
        : 0;
    const read = (selected: typeof tools) =>
      runner.layerTests(commit, part, where.root, layer, selected, locked, {
        gate: sample?.gate,
        setup: setupKey,
        side: sample?.side ?? 'delivery',
        slot,
        evidence: [],
      });
    const results = evidence
      ? tools.map(tool => evidence.get(commit, part, layer, tool.id) ?? read([tool]))
      : [read(tools)];
    for (const result of results) {
      executions.push(...(result.executions ?? []));
      problems.push(...result.problems, ...result.processFailures);
      outcomes.push({ part, layer: layer as LockedLayer, tests: result.tests });
    }
  }
  return { set: testSetOf(outcomes) as TestSet, problems, executions };
}
