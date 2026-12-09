// Paired real-repo measurement for gate-sharing-copied-modules-be4e439.md. Run after npm run build:
//   node benchmark/evidence/real-gate-copied-modules.mjs <abs dist dir> <abs repo with node_modules> <base sha> <head sha> <sides, e.g. BA>
// Pass full SHAs: sharing needs them.
// usage: node real-gate.mjs <apos dist dir> <repo> <base> <head> <order e.g. AB>
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const [dist, repo, base, head, order] = process.argv.slice(2);
const { ToolRunner } = await import(join(dist, 'app/layer-runner.js'));
const { GateSamples } = await import(join(dist, 'app/gate-samples.js'));
const yaml = (await import(join(dist, 'domain/setup-codec.js'))).yamlCodec;
const doc = yaml.parse(readFileSync(join(repo, '.apos/project.yaml'), 'utf8'));
const layers = doc.parts.apos.layers;
const rows = [];
for (const side of order) {
  const share = side === 'B';
  const tools = name => layers[name].map(t => ({ ...t, shareInGate: share }));
  const runner = new ToolRunner(repo, {
    artifactRoot: mkdtempSync(join(tmpdir(), 'apos-real-gate-')),
    timeoutMs: 1_800_000,
  });
  const gate = new GateSamples();
  const evidence = [];
  const read = (commit, sideName, layer, slot) => {
    const t0 = performance.now();
    const result = runner.layerTests(commit, 'apos', '.', layer, tools(layer), undefined, {
      gate,
      setup: 'real',
      side: sideName,
      slot,
      evidence,
    });
    const e = evidence.at(-1);
    console.error(
      `${side} ${sideName} ${layer} slot${slot} ${e.reason} ${Math.round(performance.now() - t0)}ms tests=${result.tests.length} problems=${result.problems.length}`,
    );
    return result;
  };
  const start = performance.now();
  // Package submit order: inventory (base, delivery with the locked layer L2 at slot 1), then the layer gate (slot 0).
  read(base, 'base', 'L1', 0);
  read(base, 'base', 'L2', 0);
  read(head, 'delivery', 'L1', 0);
  read(head, 'delivery', 'L2', 1);
  read(base, 'base', 'L1', 0);
  read(base, 'base', 'L2', 0);
  read(head, 'delivery', 'L1', 0);
  read(head, 'delivery', 'L2', 0);
  const processes = new Set(evidence.map(e => e.runId)).size;
  rows.push({ side, share, wallMs: Math.round(performance.now() - start), processes, reads: evidence.length });
  console.error(JSON.stringify(rows.at(-1)));
}
console.log(JSON.stringify(rows));
