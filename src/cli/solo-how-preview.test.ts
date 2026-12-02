import { afterEach, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCli } from '../cli.js';
import { cleanProjects, lockedProject } from '../app/test-lock.test-support.js';
import { jsonCodec } from '../domain/setup-codec.js';

afterEach(() => {
  process.exitCode = undefined;
  cleanProjects();
});

it('previews a candidate plan and test commit without changing the Goal', async () => {
  const p = await lockedProject();
  const before = p.state();
  const events = p.journal.events(p.goalId);
  const path = join(p.dir, 'candidate.json');
  writeFileSync(path, JSON.stringify({ ...before.proposal!, version: 2, paths: ['src/new.txt'] }));
  const output: string[] = [];
  await runCli(['--repo', p.dir, 'lead', 'preview-how', p.goalId, '--file', path, '--commit', p.lockCommit], {
    home: p.home,
    codec: jsonCodec,
    gate: { artifactRoot: p.artifacts },
    write: text => output.push(text),
  });
  expect(output.join('\n')).toMatch(/preview.*nothing.*changed/i);
  expect(p.journal.events(p.goalId)).toEqual(events);
  expect(p.state()).toEqual(before);
}, 120_000);
