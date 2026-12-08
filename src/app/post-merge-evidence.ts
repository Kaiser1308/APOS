import type { LayerTestsObservation, LayerTestsResult } from './layer-runner.js';

/** Reports from this post-merge gate only, indexed by their individual tool and commit. */
export class PostMergeEvidence {
  private readonly reports = new Map<string, LayerTestsResult>();
  constructor(private readonly commit: string) {}
  private key(part: string, layer: string, tool: string) {
    return JSON.stringify([part, layer, tool]);
  }
  record(observation: LayerTestsObservation): void {
    const tool = observation.tools.length === 1 ? observation.tools[0] : undefined;
    if (!tool || observation.commit !== this.commit) return;
    const key = this.key(observation.part, observation.layer, tool.id);
    if (!this.reports.has(key)) this.reports.set(key, observation.result);
  }
  get(commit: string, part: string, layer: string, tool: string): LayerTestsResult | undefined {
    const stored = commit === this.commit ? this.reports.get(this.key(part, layer, tool)) : undefined;
    return (
      stored && {
        ...stored,
        executions: stored.executions?.map(source => ({ ...source, reason: 'post-merge layer report from this pass' })),
      }
    );
  }
}
