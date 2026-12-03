// Export only the disposable demo's evidence, never a real project's state.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const temp = resolve(process.argv[2] ?? 'missing-demo-directory');
if (!temp.startsWith('/tmp/apos-demo-ts-orders-')) throw new Error('Expected disposable ts-orders demo');
const out = resolve(import.meta.dirname, '../docs/assets/proof');
mkdirSync(out, { recursive: true });
cpSync(join(temp, 'transcript.json'), join(out, 'transcript.json'));
const projects = join(temp, 'home/projects');
const project = join(
  projects,
  readdirSync(projects).find(name => name.startsWith('v3-')),
);
const events = readFileSync(join(project, 'events/GOAL-001.jsonl'), 'utf8');
writeFileSync(join(out, 'events.ndjson'), events);
const gates = events
  .split('\n')
  .filter(Boolean)
  .map(line => JSON.parse(line).event)
  .filter(event => event.type === 'package-gate-recorded')
  .map(event => event.data.report);
if (gates.length !== 2 || gates[0].result !== 'red' || gates[1].result !== 'green')
  throw new Error('Expected exactly red then green, before closure');
writeFileSync(join(out, 'gates.json'), JSON.stringify(gates, null, 2) + '\n');
for (const gate of gates) {
  const log = gate.checks.find(check => check.checkId === 'CHK-1').delivery[0];
  cpSync(log.logRef, join(out, `${gate.result}.txt`));
}
execFileSync('git', ['-C', join(temp, 'repo'), 'bundle', 'create', join(out, 'fixture.bundle'), '--all']);
writeFileSync(
  join(out, 'fix.diff'),
  execFileSync('git', ['-C', join(temp, 'repo'), 'diff', gates[0].deliveryCommit, gates[1].deliveryCommit]),
);
console.log(`Exported ${gates.map(gate => `${gate.result} ${gate.deliveryCommit}`).join('; ')}`);
