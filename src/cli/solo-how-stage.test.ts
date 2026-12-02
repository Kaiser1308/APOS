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

it('stages and discards a candidate without activating the plan or changing the lock', async () => {
  const p = await lockedProject();
  const before = p.state();
  const path = join(p.dir, 'candidate.json');
  writeFileSync(path, JSON.stringify({ ...before.proposal!, version: 2 }));
  const out: string[] = [];
  const invoke = (...args: string[]) =>
    runCli(['--repo', p.dir, ...args], {
      home: p.home,
      codec: jsonCodec,
      gate: { artifactRoot: p.artifacts },
      write: text => out.push(text),
    });
  await invoke('lead', 'stage-how', p.goalId, '--file', path, '--commit', p.lockCommit, '--reason', 'pivot');
  const candidate = p.state().soloHowCandidate!;
  expect(candidate.candidateId).toMatch(/^[0-9a-f]{64}$/);
  expect(p.state().proposal).toEqual(before.proposal);
  expect(p.state().testLock).toEqual(before.testLock);
  expect(out.join('\n')).toMatch(/not activated/i);
  await invoke('lead', 'discard-how', p.goalId, '--candidate', candidate.candidateId);
  expect(p.state().soloHowCandidate).toBeUndefined();
  expect(p.state().testLock).toEqual(before.testLock);
}, 120_000);
