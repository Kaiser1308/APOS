import type { GateSamples, Sample } from './gate-samples.js';
import { closeLockTools } from './close-lock-evidence.js';
import { sourceFilesOf } from './source-files.js';
import { MUTATION_FLAG, goalFlagsOf } from '../domain/goal-flags.js';
import { floorReductions } from '../domain/exceptions.js';
import { planLayers, skippedLayers, type PlanInput, type Stage } from '../domain/layer-plan.js';
import { proofDemands } from '../domain/proof-tools.js';
import { scanTools } from '../domain/maintenance.js';
import type { ProjectSetup } from '../domain/project-setup.js';
import type { GoalState } from '../domain/transitions.js';
import type { LayerPlanRecord } from '../domain/gate.js';

export type LayerGateInput = {
  samples?: GateSamples<Sample>;
  stage: Stage;
  /** The verified delivery being merged; present only for the post-merge close policy. */
  postMergeVerified?: string;
  /** A package id at `submit`; the Goal id at `integrate` and `close`. Picks the exceptions that reduce the floor. */
  scope: string;
  head: string;
  /** The commit the tests were locked on (or the plan's base): what "new failure" is measured against. */
  base: string | undefined;
  changed: string[];
  riskTools?: string[];
  setupSnapshot?: ProjectSetup;
};

const packageLayers = (state: GoalState, stage: Stage, scope: string): PlanInput['packageLayers'] => {
  const packages = state.packages ?? {};
  const mine = packages[scope];
  if (mine) return mine.spec.layers;
  const merged = [...new Set(Object.values(packages).flatMap(item => item.spec.layers?.[stage] ?? []))];
  return merged.length ? { [stage]: merged } : undefined;
};
/** One planner for both execution and a command-free risk preview. */
export function buildLayerGatePlan(state: GoalState, input: LayerGateInput, setup: ProjectSetup) {
  const demands = new Map(proofDemands(state.spec).map(item => [item.tool, item]));
  const lockEntries = input.stage === 'close' ? (state.testLock?.map ?? []) : [];
  const plan: PlanInput = {
    setup,
    stage: input.stage,
    kind: state.spec.kind,
    changed: input.changed,
    packageLayers: packageLayers(state, input.stage, input.scope),
    goalFlags: goalFlagsOf(state),
    reductions: floorReductions(state, input.scope, input.stage),
    riskTools: input.riskTools,
    requiredTools: [
      ...demands.keys(),
      ...closeLockTools(setup, lockEntries),
      ...(state.spec.kind === 'maintenance' && state.spec.security?.length
        ? scanTools(setup, state.spec.part).map(item => item.key)
        : []),
    ],
  };
  const runs = planLayers(plan);
  const skip = new Set<string>();
  for (const run of runs) {
    const key = `${run.part}.${run.layer}.${run.tool.id}`;
    const demand = demands.get(key);
    const root = run.part === 'system' ? '.' : (setup.parts[run.part]?.root ?? '.');
    if (
      !run.reduced &&
      run.why !== 'risk' &&
      run.tool.format === 'metric' &&
      run.tool.when === `flag:${MUTATION_FLAG}` &&
      !demand?.metrics.length &&
      run.tool.command.includes('{changed}') &&
      !sourceFilesOf(setup, run.part, root, input.changed).length
    )
      skip.add(key);
  }
  const record: LayerPlanRecord = {
    stage: input.stage,
    runs: runs.map(run => ({
      part: run.part,
      layer: run.layer,
      tool: run.tool.id,
      format: run.tool.format,
      why: run.why,
      ...(run.reduced ? { reduced: true } : {}),
    })),
    skipped: [
      ...skippedLayers(plan, runs),
      ...[...skip].map(key => `${key}: skipped; no eligible source files changed, mutation was not measured`),
    ],
  };
  return { runs, record, skip, demands, lockEntries };
}
