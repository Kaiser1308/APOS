import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { GoalSpec } from './contracts.js';

/**
 * The pre-approval QA report of a Goal, as advice only: APOS derives where it must be, reads its one-line header and
 * says whether it is about the Goal as it stands now. The report body is never read, run or followed.
 */

/** The largest report APOS reads; one byte more is `invalid`. */
export const QA_REPORT_MAX_BYTES = 131_072;
/** The reviews directory is listed at most this far when the derived report is absent. */
export const QA_LIST_LIMIT = 256;
/** Printed next to a current report: APOS checked the header, not what the reviewer claims. */
export const QA_SELF_REPORTED = 'tự khai (self-reported)';

export type QaStatus = 'current' | 'missing' | 'stale' | 'incomplete' | 'invalid';
export type QaDisposition = 'ready-to-present' | 'needs-clarification' | 'review-incomplete';

/** What a report must name to be about this Goal: its id, version, contract and source. */
export type QaIdentity = { goalId: string; goalVersion: number; contractDigest: string; sourceDigest: string };

/** The status of the report at the derived path; `reportDigest` and `disposition` are set only when current. */
export type QaFinding = { status: QaStatus; reportDigest?: string; disposition?: QaDisposition };

export type QaLookup = QaIdentity & QaFinding & { path: string };

const sha256 = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex');

/** The value with the keys of every object sorted by name; arrays keep their order. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map(key => [key, sorted((value as Record<string, unknown>)[key])]),
    );
  return value;
}

/** SHA-256 of the sorted-key JSON of the parsed Goal without its `source` (defaults included, array order kept). */
export function contractDigest(spec: GoalSpec): string {
  const contract: Record<string, unknown> = { ...spec };
  delete contract.source;
  return sha256(JSON.stringify(sorted(contract)));
}

export function qaIdentity(spec: GoalSpec): QaIdentity {
  return {
    goalId: spec.id,
    goalVersion: spec.version,
    contractDigest: contractDigest(spec),
    sourceDigest: spec.source.sha256,
  };
}

/** The file name of the pre-approval report for this contract. */
export const qaReportName = (digest: string): string => `qa-pre-${digest.slice(0, 12)}.md`;

/** The derived report path, relative to the repo root with forward slashes. */
export const qaReportPath = (identity: QaIdentity): string =>
  `.apos/goals/${identity.goalId}/reviews/${qaReportName(identity.contractDigest)}`;

/** Another pre-approval report name: its existence alone makes the status `stale`; it is never opened. */
export const isQaPreReportName = (name: string): boolean => /^qa-pre-[0-9a-f]{12}\.md$/.test(name);

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
const headerSchema = z.object({
  schemaVersion: z.literal(1),
  mode: z.literal('pre-approval'),
  goalId: z.string(),
  goalVersion: z.number().int(),
  contractDigest: hex64,
  sourceDigest: hex64,
  disposition: z.enum(['ready-to-present', 'needs-clarification', 'review-incomplete']),
});
type QaHeader = z.infer<typeof headerSchema>;

const HEADER_LINE = /^<!-- *(.*?) *-->$/;

/** The line-1 header of a report, or undefined when it is absent or malformed. A BOM makes it malformed. */
export function parseQaHeader(bytes: Uint8Array): QaHeader | undefined {
  const end = bytes.indexOf(0x0a);
  let line = Buffer.from(bytes.subarray(0, end < 0 ? bytes.length : end)).toString('utf8');
  if (line.endsWith('\r')) line = line.slice(0, -1);
  const match = HEADER_LINE.exec(line);
  if (!match) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(match[1]!);
  } catch {
    return undefined;
  }
  const parsed = headerSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** The status of the bytes found at the derived path, for the Goal with `identity`. */
export function qaFindingOf(identity: QaIdentity, bytes: Uint8Array): QaFinding {
  if (bytes.length > QA_REPORT_MAX_BYTES) return { status: 'invalid' };
  const header = parseQaHeader(bytes);
  if (!header) return { status: 'invalid' };
  const same =
    header.goalId === identity.goalId &&
    header.goalVersion === identity.goalVersion &&
    header.contractDigest === identity.contractDigest &&
    header.sourceDigest === identity.sourceDigest;
  if (!same) return { status: 'stale' };
  if (header.disposition === 'review-incomplete') return { status: 'incomplete' };
  return { status: 'current', reportDigest: sha256(bytes), disposition: header.disposition };
}

/** The top-level `qa` object of `goal show --json`: path, reportDigest and disposition only when current. */
export function qaJson(lookup: QaLookup) {
  const current = lookup.status === 'current';
  return {
    status: lookup.status,
    contractDigest: lookup.contractDigest,
    sourceDigest: lookup.sourceDigest,
    path: current ? lookup.path : null,
    reportDigest: current ? (lookup.reportDigest ?? null) : null,
    disposition: current ? (lookup.disposition ?? null) : null,
  };
}
