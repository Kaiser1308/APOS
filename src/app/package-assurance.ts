import type { GoalState, PackageState } from '../domain/transitions.js';
import type { AssuranceService } from './assurance-service.js';
import { GateSamples, type Sample } from './gate-samples.js';
import type { LayerGateInput } from './layer-gate.js';

/** Inventory and planned layers consume the same sample collection only inside this submission. */
export function packageAssurance(
  assurance: Pick<AssuranceService, 'checks' | 'layerChecks'>,
  state: GoalState,
  item: PackageState,
  input: LayerGateInput & { base: string },
) {
  const samples = new GateSamples<Sample>();
  const inventory = assurance.checks(state, item, input.head, input.base, input.changed, input.setupSnapshot, samples);
  const layers = assurance.layerChecks(state, { ...input, samples });
  return { ...layers, checks: [...inventory, ...layers.checks] };
}
