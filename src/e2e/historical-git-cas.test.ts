import { afterEach, expect, it } from 'vitest';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { legacyFixture } from './historical-lock-fixture.test-support.js';
import { readHistoricalGit } from '../store/historical-git.js';
import { assertHistoricalReceipt } from '../store/historical-receipt.js';
import { newEvent } from '../app/events.js';
import { GitWorktreeFactory } from '../app/gate-workspace.js';
import { fileAt } from '../app/git-files.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('checks out the original candidate bytes even when Git has a replacement object', () => {
  const { p } = legacyFixture(dirs);
  p.git('config', '--local', 'core.autocrlf', 'false');
  const path = 'replacement-check.txt';
  const candidate = p.commit({ [path]: 'original\n' }, 'original');
  const replacement = p.commit({ [path]: 'replacement\n' }, 'replacement');
  p.git('replace', candidate, replacement);
  expect(fileAt(p.dir, candidate, path)?.toString()).toBe('original\n');
  const workspace = new GitWorktreeFactory().checkout(p.dir, candidate);
  try {
    expect(readFileSync(join(workspace.path, path), 'utf8')).toBe('original\n');
  } finally {
    workspace.dispose();
  }
});

it('refuses a receipt if the candidate blob changes under the same object name', () => {
  const { p } = legacyFixture(dirs);
  const path = 'tests/acceptance/cas-object.test.cjs';
  const commit = p.commit({ [path]: 'original object\n' }, 'new object');
  const seen = readHistoricalGit(p.dir, commit, [], [path], [], []);
  const proof = {
    candidate: commit,
    locks: [],
    paths: [path],
    setups: [],
    originBlobs: [],
    fingerprint: seen.fingerprint,
  };
  const blob = p.git('rev-parse', `${commit}:${path}`);
  const dir = join(p.dir, '.git', 'objects', blob.slice(0, 2));
  mkdirSync(dir, { recursive: true });
  chmodSync(join(dir, blob.slice(2)), 0o644);
  writeFileSync(join(dir, blob.slice(2)), deflateSync(Buffer.from('blob 8\0changed\n')));
  const event = newEvent('GOAL-2', 'tests-locked', {
    commit,
    expectedHistoricalCommit: commit,
    expectedHistoricalGit: proof,
  });
  expect(() => assertHistoricalReceipt(event, undefined, () => '', p.dir, [])).toThrow();
});
