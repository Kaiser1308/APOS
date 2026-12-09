import type { GoalSpec } from '../domain/contracts.js';
import { QA_SELF_REPORTED, qaIdentity, qaReportPath, type QaLookup } from '../domain/qa-report.js';
import { readQaReport } from '../app/qa-report-reader.js';

/**
 * The pre-approval QA report as `goal show` and `goal approve` print it. Advice only: it decides nothing, and every
 * path printed is the derived one, never text taken from the report.
 */
export function qaLookup(repo: string, spec: GoalSpec): QaLookup {
  const identity = qaIdentity(spec);
  return { ...identity, ...readQaReport(repo, identity), path: qaReportPath(identity) };
}

/** One line about the report, with every token the reader needs on it. */
function qaLine(qa: QaLookup): string {
  switch (qa.status) {
    case 'current':
      return `current: ${qa.path} sha256 ${qa.reportDigest}, disposition ${qa.disposition}, ${QA_SELF_REPORTED}: APOS checked the header against this Goal, not the review itself`;
    case 'missing':
      return `missing: no pre-approval QA report for this contract; save one at ${qa.path}`;
    case 'stale':
      return `stale: the QA report found is about another Goal version, contract or brief; a report for this one goes at ${qa.path}`;
    case 'incomplete':
      return `incomplete: the QA report at ${qa.path} says review-incomplete`;
    case 'invalid':
      return `invalid: the QA report at ${qa.path} could not be read safely or has no valid line-1 header`;
  }
}

/** The QA block of `goal show` text. */
export function qaTextLines(qa: QaLookup): string[] {
  return [
    `QA trước duyệt: ${qaLine(qa)}`,
    `  contractDigest ${qa.contractDigest}`,
    `  sourceDigest   ${qa.sourceDigest}`,
  ];
}

/** The stderr advisory of `goal approve`, printed before the Human confirms; it never blocks the approval. */
export function qaAdvisory(qa: QaLookup): string {
  return `QA advisory (does not block approval): ${qaLine(qa)}`;
}
