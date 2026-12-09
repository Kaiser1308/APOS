import { closeSync, constants, fstatSync, lstatSync, openSync, opendirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import {
  QA_LIST_LIMIT,
  QA_REPORT_MAX_BYTES,
  isQaPreReportName,
  qaFindingOf,
  qaReportName,
  type QaFinding,
  type QaIdentity,
} from '../domain/qa-report.js';

/**
 * Reads the pre-approval QA report of a Goal from `<repo>/.apos/goals/<id>/reviews/`, read-only and bounded. Only the
 * derived name is opened; no link is followed, and every error becomes `invalid` instead of being thrown.
 */
export function readQaReport(repo: string, identity: QaIdentity): QaFinding {
  try {
    return lookup(repo, identity);
  } catch {
    return { status: 'invalid' };
  }
}

type Entry = 'absent' | 'directory' | 'file' | 'other';

function entryAt(path: string): Entry {
  try {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) return 'other';
    if (stat.isDirectory()) return 'directory';
    return stat.isFile() ? 'file' : 'other';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'absent';
    throw error;
  }
}

function lookup(repo: string, identity: QaIdentity): QaFinding {
  // A Goal id is one path segment by contract; anything else is not looked up.
  if (!/^[A-Z][A-Z0-9-]+$/.test(identity.goalId)) return { status: 'invalid' };
  let dir = repo;
  for (const segment of ['.apos', 'goals', identity.goalId, 'reviews']) {
    dir = join(dir, segment);
    const entry = entryAt(dir);
    if (entry === 'absent') return { status: 'missing' };
    if (entry !== 'directory') return { status: 'invalid' };
  }
  const file = join(dir, qaReportName(identity.contractDigest));
  const entry = entryAt(file);
  if (entry === 'file') return qaFindingOf(identity, readBounded(file));
  if (entry !== 'absent') return { status: 'invalid' };
  return otherReports(dir);
}

/** At most one byte past the limit, opened without following a link and without blocking on a FIFO. */
function readBounded(file: string): Uint8Array {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    if (!fstatSync(fd).isFile()) throw new Error('not a regular file');
    const buffer = Buffer.alloc(QA_REPORT_MAX_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = readSync(fd, buffer, length, buffer.length - length, null);
      if (read === 0) break;
      length += read;
    }
    return buffer.subarray(0, length);
  } finally {
    closeSync(fd);
  }
}

/** With no derived report: another qa-pre report means stale, none means missing, too many entries means invalid. */
function otherReports(dir: string): QaFinding {
  const listing = opendirSync(dir);
  try {
    for (let seen = 0; ; seen++) {
      const item = listing.readSync();
      if (!item) return { status: 'missing' };
      if (seen >= QA_LIST_LIMIT) return { status: 'invalid' };
      if (item.isFile() && isQaPreReportName(item.name)) return { status: 'stale' };
    }
  } finally {
    listing.closeSync();
  }
}
