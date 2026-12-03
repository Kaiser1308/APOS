// Authoring only. Reuse the checked demo story, stopping at its first green
// submission: no review or Human closure. The generated module is always removed.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const generated = resolve(root, 'scripts/.readme-proof-capture.mjs');
let story = readFileSync(resolve(root, 'scripts/demo-goal.mjs'), 'utf8');
const replace = (before, after) => {
  if (!story.includes(before)) throw new Error(`Demo contract changed: ${before.slice(0, 70)}`);
  story = story.replace(before, after);
};
replace('let failed;', 'let failed;\nconst transcript = [];');
replace(
  'const code = done.status ?? 1;',
  `const code = done.status ?? 1;
  transcript.push({ note, argv, code, stdout: shown(done.stdout), stderr: shown(done.stderr) });
  writeFileSync(join(temp, 'transcript.json'), JSON.stringify(transcript, null, 2) + '\\n');`,
);
const cutStart = story.indexOf("    const edit = step('worker-edits-test'");
const cutEnd = story.indexOf("    const buggy = step('worker-buggy'", cutStart);
if (cutStart < 0 || cutEnd < 0) throw new Error('Demo contract changed: test edit');
story = story.slice(0, cutStart) + story.slice(cutEnd);
const reviewStart = story.indexOf("    const review = step('reviewer'");
const reviewEnd = story.indexOf("    apos(0, 'the assurance table:", reviewStart);
if (reviewStart < 0 || reviewEnd < 0) throw new Error('Demo contract changed: review');
story = story.slice(0, reviewStart) + story.slice(reviewEnd);
try {
  writeFileSync(generated, story);
  const result = spawnSync(process.execPath, [generated, 'ts-orders', '--keep'], {
    cwd: root,
    stdio: 'inherit',
  });
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(generated, { force: true });
}
