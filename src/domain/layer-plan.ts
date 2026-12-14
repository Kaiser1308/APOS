import { z } from 'zod';
import { globToRegExp, globsOverlap } from './glob.js';
import { LAYER_IDS, type LayerId } from './layers.js';
import type { LayerSpec, ProjectSetup } from './project-setup.js';

export type Stage = 'submit' | 'integrate' | 'close';
export const STAGES: readonly Stage[] = ['submit', 'integrate', 'close'];

/** Spec 6.2. L6 is a manual check of the Goal, not a tool, so no floor lists it. */
export const DEFAULT_FLOOR: Record<Stage, LayerId[]> = {
  submit: ['L0', 'L1', 'L2'],
  integrate: ['L1', 'L2', 'L3'],
  close: ['L0', 'L1', 'L2', 'L3', 'L4', 'L5'],
};

/**
 * Why a layer runs: the setup's floor, a layer the Lead added to the package, a trigger that fired on a changed file
 * or on a Goal flag, a criterion of the Goal that names the tool (`benchmark`, `scan`), or the whole-part compile
 * (`compile`), which runs whatever the rest says.
 */
export type LayerWhy = 'floor' | 'lead' | 'trigger' | 'goal-flag' | 'goal-kind' | 'proof' | 'risk' | 'compile';

/** The id of the run that compiles a whole part: its `compile` command, at L0, at every stage. */
export const COMPILE_TOOL_ID = 'compile-all';

/** The whole-part compile of `part`, as a tool, or undefined when the setup declares none (a setup from before). */
export const compileToolOf = (setup: ProjectSetup, part: string): LayerSpec | undefined => {
  const command = setup.parts[part]?.compile;
  return command ? { id: COMPILE_TOOL_ID, command, format: 'exit' } : undefined;
};
export type LayerRun = {
  /** A part name, or `system` for the layers that span parts. */
  part: string;
  layer: LayerId;
  tool: LayerSpec;
  why: LayerWhy;
  /** The floor says run this and an approved exception says not to: the plan keeps it so the table can show it. The gate does not run it. */
  reduced?: boolean;
};

/** The layers a maintenance Goal runs at the submit stage on every part it touches, whatever the floor says. */
export const MAINTENANCE_LAYERS: readonly LayerId[] = ['L1', 'L2', 'L3', 'L5'];

export type PlanInput = {
  setup: ProjectSetup;
  /** The kind of the Goal: a `maintenance` Goal adds `MAINTENANCE_LAYERS` at the submit stage. */
  kind?: string;
  stage: Stage;
  /** Files changed from the base: at `submit` they pick the parts; a trigger's globs match them at every stage. */
  changed: string[];
  /** The layers the Lead added for this package, by stage. */
  packageLayers?: Partial<Record<Stage, LayerId[]>>;
  /** Flags the Human approved with the Goal. */
  goalFlags: string[];
  reductions: { stage: Stage; layer: LayerId }[];
  /** Tools (`<part>.<layer>.<id>`) that criteria of the Goal depend on: they run at `close`. */
  requiredTools?: string[];
  /** Exact tools selected by the current stage risk assessment. */
  riskTools?: string[];
};

const SYSTEM = 'system';
const under = (file: string, root: string): boolean => root === '.' || file === root || file.startsWith(`${root}/`);
const normal = (path: string): string => path.replaceAll('\\', '/').replace(/^\.\//, '');

const toolsOf = (setup: ProjectSetup, part: string, layer: LayerId): LayerSpec[] =>
  (part === SYSTEM ? setup.system?.[layer] : setup.parts[part]?.layers[layer]) ?? [];
const flagged = (tool: LayerSpec, flags: string[]): boolean =>
  !tool.when || tool.when === 'always' || flags.includes(tool.when.slice('flag:'.length));

/** The floor of a stage: the setup's own list for that stage, else the default. */
export const floorOf = (setup: ProjectSetup, stage: Stage): LayerId[] => setup.floor?.[stage] ?? DEFAULT_FLOOR[stage];

/** The parts a stage looks at: at `submit` those with a changed file, at the later stages all of them. */
export function partsInScope(setup: ProjectSetup, stage: Stage, changed: string[]): string[] {
  const parts = Object.keys(setup.parts);
  const files = changed.map(normal);
  return stage === 'submit' ? parts.filter(name => files.some(file => under(file, setup.parts[name]!.root))) : parts;
}

/**
 * What the gate runs at one stage, and why. A pure function of the pinned setup, the package, the Goal and the
 * change: the same input always gives the same plan, and the plan is recorded with the gate.
 * Each (part, layer, tool) appears once however many reasons name it. A reduction cancels only the floor's reason:
 * a trigger, a Lead's choice or a criterion that also names the layer keeps it running.
 */
export function planLayers(input: PlanInput): LayerRun[] {
  const { setup, stage, goalFlags } = input;
  const changed = input.changed.map(normal);
  const floor = floorOf(setup, stage);
  const scope = partsInScope(setup, stage, changed);
  const reducedLayers = new Set(input.reductions.filter(item => item.stage === stage).map(item => item.layer));

  type Entry = { part: string; layer: LayerId; tool: LayerSpec; origins: Set<LayerWhy>; first: LayerWhy };
  const entries = new Map<string, Entry>();
  const add = (part: string, layer: LayerId, tool: LayerSpec, why: LayerWhy) => {
    const key = `${part}.${layer}.${tool.id}`;
    const entry = entries.get(key);
    if (entry) entry.origins.add(why);
    else entries.set(key, { part, layer, tool, origins: new Set([why]), first: why });
  };
  const addLayer = (part: string, layer: LayerId, why: LayerWhy) => {
    for (const tool of toolsOf(setup, part, layer)) if (flagged(tool, goalFlags)) add(part, layer, tool, why);
  };

  // Every part compiles as a whole at every stage, first: the layers may be narrowed to a few packages for speed, but a
  // change in one place can break another, and no floor, exception or package choice turns this off.
  for (const part of Object.keys(setup.parts)) {
    const compile = compileToolOf(setup, part);
    if (compile) add(part, 'L0', compile, 'compile');
  }
  for (const layer of floor) {
    for (const part of scope) addLayer(part, layer, 'floor');
    if (stage !== 'submit') addLayer(SYSTEM, layer, 'floor');
  }
  if (input.kind === 'maintenance' && stage === 'submit')
    for (const layer of MAINTENANCE_LAYERS) for (const part of scope) addLayer(part, layer, 'goal-kind');
  for (const layer of input.packageLayers?.[stage] ?? []) {
    for (const part of scope) addLayer(part, layer, 'lead');
    addLayer(SYSTEM, layer, 'lead');
  }
  for (const trigger of setup.triggers ?? []) {
    if (trigger.at !== stage) continue;
    const byFile = trigger.when.changed?.some(glob => changed.some(file => globToRegExp(normal(glob)).test(file)));
    const byFlag = trigger.when.goalFlag !== undefined && goalFlags.includes(trigger.when.goalFlag);
    if (!byFile && !byFlag) continue;
    for (const target of trigger.run) {
      const [part, layer] = target.split('.') as [string, LayerId];
      addLayer(part, layer, byFile ? 'trigger' : 'goal-flag');
    }
  }
  if (stage === 'close')
    for (const key of input.requiredTools ?? []) {
      const [part, layer, ...rest] = key.split('.');
      const tool = toolsOf(setup, part ?? '', layer as LayerId).find(item => item.id === rest.join('.'));
      if (tool) add(part!, layer as LayerId, tool, 'proof');
    }

  for (const key of input.riskTools ?? []) {
    const [part, layer, ...rest] = key.split('.');
    const tool = toolsOf(setup, part ?? '', layer as LayerId).find(item => item.id === rest.join('.'));
    if (tool) add(part!, layer as LayerId, tool, 'risk');
  }

  const order = (entry: Entry) => LAYER_IDS.indexOf(entry.layer);
  return [...entries.values()]
    .sort((a, b) => order(a) - order(b))
    .map(entry => {
      const reduced = entry.origins.size === 1 && entry.origins.has('floor') && reducedLayers.has(entry.layer);
      return {
        part: entry.part,
        layer: entry.layer,
        tool: entry.tool,
        why: entry.origins.has('risk') ? 'risk' : entry.first,
        ...(reduced ? { reduced: true } : {}),
      };
    });
}

/** The layers a Lead adds to a package, by stage: what `proposal.layers` and a package's `layers` hold. */
export const stageLayersSchema = z.partialRecord(z.enum(STAGES), z.array(z.enum(LAYER_IDS)).min(1));

const touches = (root: string, paths: string[] | undefined): boolean =>
  root === '.' || !paths?.length || paths.some(path => globsOverlap(`${root}/**`, path));

/**
 * Why the layers a Lead adds to one package cannot run: a layer that no part its paths touch, and not `system`,
 * defines. The Lead can only add what the approved setup already has.
 */
export function layerChoiceProblems(input: {
  setup: ProjectSetup;
  /** The package id, for the message. */
  id: string;
  layers: Partial<Record<string, string[]>> | undefined;
  paths: string[] | undefined;
}): string[] {
  const problems: string[] = [];
  for (const [stage, wanted] of Object.entries(input.layers ?? {})) {
    if (!(STAGES as readonly string[]).includes(stage)) {
      problems.push(`${input.id} adds layers at "${stage}", which is not a stage (${STAGES.join(', ')})`);
      continue;
    }
    for (const layer of wanted ?? []) {
      if (layer === 'L6') {
        problems.push(`${input.id} adds L6 at ${stage}: L6 is a manual check of the Goal, not a tool the gate runs`);
        continue;
      }
      if (!(LAYER_IDS as readonly string[]).includes(layer)) {
        problems.push(`${input.id} adds ${layer} at ${stage}, which is not a layer (${LAYER_IDS.join(', ')})`);
        continue;
      }
      const defined =
        (input.setup.system?.[layer as LayerId]?.length ?? 0) > 0 ||
        Object.values(input.setup.parts).some(
          part => touches(part.root, input.paths) && (part.layers[layer as LayerId]?.length ?? 0) > 0,
        );
      if (!defined)
        problems.push(
          `${input.id} adds ${layer} at ${stage}, but no part its paths touch (and not system) defines ${layer} in the setup`,
        );
    }
  }
  return problems;
}

/** Floor layers and flag-gated tools that are not in the plan, and why: the table says what is off rather than leave it out. */
export function skippedLayers(input: PlanInput, runs: LayerRun[]): string[] {
  const { setup, stage } = input;
  const scope = [...partsInScope(setup, stage, input.changed), ...(stage === 'submit' ? [] : [SYSTEM])];
  const planned = new Set(runs.map(run => `${run.part}.${run.layer}.${run.tool.id}`));
  const notes: string[] = [];
  for (const layer of floorOf(setup, stage)) {
    let any = false;
    for (const part of scope) {
      for (const tool of toolsOf(setup, part, layer)) {
        any = true;
        if (!planned.has(`${part}.${layer}.${tool.id}`) && tool.when?.startsWith('flag:'))
          notes.push(`${part}.${layer}.${tool.id} tắt: Goal không gắn cờ ${tool.when.slice('flag:'.length)}`);
      }
    }
    if (!any) notes.push(`${layer} không chạy ở khâu ${stage}: setup không có công cụ cho lớp này`);
  }
  return notes;
}
