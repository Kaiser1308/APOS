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
  expect(output.join('\n')).toMatch(/Goal.*journal.*unchanged/i);
  expect(output.join('\n')).toMatch(/run.*test.*artifacts/i);
  expect(p.journal.events(p.goalId)).toEqual(events);
  expect(p.state()).toEqual(before);
}, 120_000);

it('reports a candidate without paths as invalid rather than a successful preview', async () => {
  const p = await lockedProject();
  const { paths, ...proposal } = p.state().proposal!;
  expect(paths).toBeDefined();
  const file = join(p.dir, 'candidate.json');
  writeFileSync(file, JSON.stringify({ ...proposal, version: 2 }));
  const out: string[] = [];
  await runCli(['--repo', p.dir, 'lead', 'preview-how', p.goalId, '--file', file, '--commit', p.lockCommit], {
    home: p.home,
    codec: jsonCodec,
    gate: { artifactRoot: p.artifacts },
    write: line => out.push(line),
  });
  expect(process.exitCode).toBe(1);
  expect(out.join('\n')).toContain('proposal.paths is required');
  expect(p.state().testLock?.commit).toBe(p.lockCommit);
}, 120_000);
