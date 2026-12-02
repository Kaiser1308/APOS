import { basename, dirname, isAbsolute, join, relative } from 'node:path';

/**
 * A gate log reference recorded as an absolute path inside the controller home. After `apos home migrate` renamed the
 * `v2-` home to `v3-`, a reference into the old home is read from the same relative place in the current one; the log
 * itself is unchanged, so readers still check it against its recorded sha256. References elsewhere (an APOS_ARTIFACTS
 * folder) are returned as they are; the recorded events are never rewritten.
 */
export function relocatedRef(ref: string, home: string): string {
  const name = basename(home);
  if (!name.startsWith('v3-')) return ref;
  const inside = relative(join(dirname(home), `v2-${name.slice(3)}`), ref);
  return inside && !inside.startsWith('..') && !isAbsolute(inside) ? join(home, inside) : ref;
}
