import { readFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
const read = (round, part) =>
  JSON.parse(readFileSync(join(root, `results-${round}-${part}`, 'vitest-results.json'), 'utf8'));
const files = result =>
  result.testResults.map(file => ({
    name: file.name.replaceAll('\\', '/').replace(/^.*?\/source\//, ''),
    tests: file.assertionResults.map(test => `${test.fullName}\u0000${test.status}`).sort(),
  }));
const canonical = entries => JSON.stringify(entries.sort((a, b) => a.name.localeCompare(b.name)));
const lines = ['## Vitest coverage comparison'];
for (const round of [1, 2]) {
  const baseline = read(round, 'baseline');
  const shards = [1, 2, 3, 4].map(part => read(round, part));
  const expected = files(baseline);
  const actual = shards.flatMap(files);
  const names = actual.map(file => file.name);
  if (new Set(names).size !== names.length) throw new Error(`Round ${round}: duplicate shard file`);
  if (canonical(expected) !== canonical(actual)) throw new Error(`Round ${round}: file, test, or status mismatch`);
  for (const key of ['numTotalTests', 'numPassedTests', 'numFailedTests', 'numPendingTests']) {
    const sum = shards.reduce((total, shard) => total + shard[key], 0);
    if (baseline[key] !== sum) throw new Error(`Round ${round}: ${key} ${baseline[key]} != ${sum}`);
  }
  lines.push(
    `Round ${round}: ${expected.length} files; ${baseline.numTotalTests} tests, ${baseline.numPassedTests} passed, ${baseline.numPendingTests} skipped; all matched.`,
  );
}
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
