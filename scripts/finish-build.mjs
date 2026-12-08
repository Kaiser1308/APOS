import { chmodSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * What `tsc` leaves out of a build: the bin's executable bit. `npm link` sets it only when it creates the link, so a
 * rebuild behind an existing link would leave `apos` unrunnable (Permission denied). Windows has no such bit.
 */
export function finishBuild(dist) {
  const bin = join(dist, 'cli.js');
  if (!existsSync(bin)) throw new Error(`${bin} is missing: run tsc first`);
  if (process.platform !== 'win32') chmodSync(bin, 0o755);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  finishBuild(resolve(import.meta.dirname, '..', 'dist'));
