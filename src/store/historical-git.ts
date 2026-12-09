import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { UserError } from '../domain/errors.js';

/** Git's batch protocol returns raw bytes; never decode blob bodies before hashing them. */
export function readHistoricalGit(
  repo: string,
  candidate: string,
  locks: string[],
  paths: string[],
  setups: string[] = [],
  originBlobs: string[] = [],
) {
  const git = (args: string[], input?: string) =>
    execFileSync('git', ['-C', repo, ...args], {
      ...(input === undefined ? {} : { input }),
      env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1' },
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  const commit = git(['rev-parse', '--verify', `${candidate}^{commit}`])
    .toString()
    .trim();
  const shallow = git(['rev-parse', '--is-shallow-repository']).toString().trim() === 'true';
  const ancestry = git(['rev-list', commit]).toString();
  const ancestors = new Set(ancestry.trim().split('\n').filter(Boolean));
  if (paths.some(path => /[\r\n\0]/.test(path))) throw new UserError('Cannot audit a path containing a newline or NUL');
  const requests = [
    ...new Set(locks),
    ...paths.map(path => `${commit}:${path}`),
    ...setups.map(sha => `${sha}:.apos/project.yaml`),
    ...new Set(originBlobs),
  ];
  const result = git(['cat-file', '--batch'], `${requests.join('\n')}\n`);
  const fingerprint = createHash('sha256')
    .update(JSON.stringify({ commit, shallow, ancestry, requests }))
    .update(result)
    .digest('hex');
  const objects = new Map<string, Buffer | undefined>();
  let offset = 0;
  for (const request of requests) {
    const end = result.indexOf(10, offset);
    if (end < 0) throw new UserError('Incomplete Git batch response');
    const header = result.subarray(offset, end).toString();
    offset = end + 1;
    if (header.endsWith(' missing')) {
      objects.set(request, undefined);
      continue;
    }
    const match = /^[0-9a-f]+ (\w+) (\d+)$/.exec(header);
    if (!match) throw new UserError(`Invalid Git batch response: ${header}`);
    const length = Number(match[2]);
    if (offset + length >= result.length || result[offset + length] !== 10)
      throw new UserError('Incomplete Git object');
    objects.set(request, result.subarray(offset, offset + length));
    offset += length + 1;
  }
  const hashes = new Map<string, string>();
  const sizes = new Map<string, number>();
  for (const path of paths) {
    const bytes = objects.get(`${commit}:${path}`);
    if (bytes !== undefined) {
      sizes.set(path, bytes.length);
      hashes.set(path, createHash('sha256').update(bytes).digest('hex'));
    }
  }
  return {
    commit,
    shallow,
    ancestors,
    hashes,
    sizes,
    fingerprint,
    originBlobs: new Map(originBlobs.map(ref => [ref, objects.get(ref)])),
    setups: new Map(setups.map(sha => [sha, objects.get(`${sha}:.apos/project.yaml`)])),
    missing: new Set(locks.filter(lock => objects.get(lock) === undefined)),
  };
}
