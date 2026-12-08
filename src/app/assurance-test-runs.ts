import { testSetOf, type TestSet } from '../domain/assurance.js';
import type { LayerId } from '../domain/layers.js';
import type { ProjectSetup } from '../domain/project-setup.js';
import type { LayerOutcome, LockedLayer, TestLock } from '../domain/test-lock.js';
import type { ToolRunner } from './layer-runner.js';
import type { PostMergeEvidence } from './post-merge-evidence.js';

/** Run each requested layer, sharing only eligible reports from this post-merge pass. */
export function runAssuranceTests(
  runner: ToolRunner,
  setup: ProjectSetup,
  wanted: Map<string, { part: string; layer: LayerId }>,
  commit: string,
  lock?: TestLock,
  evidence?: PostMergeEvidence,
) {
  const outcomes: LayerOutcome[] = [];
  const problems: string[] = [];
  for (const { part, layer } of wanted.values()) {
    const where = setup.parts[part];
    if (!where) continue;
    const locked =
      lock &&
      new Set(lock.map.filter(entry => entry.part === part && entry.layer === layer).flatMap(entry => entry.testIds));
    const tools = where.layers[layer] ?? [];
    const results = evidence
      ? tools.map(
          tool =>
            evidence.get(commit, part, layer, tool.id) ??
            runner.layerTests(commit, part, where.root, layer, [tool], locked),
        )
      : [runner.layerTests(commit, part, where.root, layer, tools, locked)];
    for (const result of results) {
      problems.push(...result.problems, ...result.processFailures);
      outcomes.push({ part, layer: layer as LockedLayer, tests: result.tests });
    }
  }
  return { set: testSetOf(outcomes) as TestSet, problems };
}
