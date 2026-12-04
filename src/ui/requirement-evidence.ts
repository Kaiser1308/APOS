import type { GateReport } from '../domain/gate.js';
import { attemptKey } from '../domain/gate.js';
import { acceptanceProof } from '../domain/test-plan.js';
import type { GoalState } from '../domain/transitions.js';

type Status = 'pass' | 'fail' | 'missing' | 'stale' | 'manual' | 'unverifiable' | 'out-of-scope' | 'excluded';
type CheckEvidence = { id: string; status: Status; scope: string; commit?: string; reason: string };
const aggregate = (statuses: Status[]): Status => {
  for (const status of ['stale', 'fail', 'missing', 'unverifiable', 'manual'] as const)
    if (statuses.includes(status)) return status;
  return statuses.length ? 'pass' : 'missing';
};

/** Presentation only: never substitutes package green, coverage or owner prose for a Goal check. */
export function requirementEvidence(state: GoalState) {
  const expected =
    state.verifiedCommit ?? state.integration?.commitRef ?? state.packages?.['WP-MAIN']?.submission?.commit;
  function stale(gate: GateReport): boolean {
    return (
      gate.goalId !== state.spec.id ||
      gate.goalVersion !== state.spec.version ||
      gate.sourceSha256 !== state.spec.source.sha256 ||
      gate.setupVersion !== state.setupVersion ||
      (expected !== undefined && gate.deliveryCommit.toLowerCase() !== expected.toLowerCase()) ||
      (gate.result === 'green' && Object.keys(state.packages ?? {}).length > 0 && gate.attemptKey !== attemptKey(state))
    );
  }
  const criteria = state.spec.acceptance.map(criterion => {
    const proof = acceptanceProof(criterion);
    const close = proof === 'benchmark' || proof === 'scan';
    const gate = close ? state.closeGate : state.gate;
    const ids = close
      ? criterion.benchmark
        ? [criterion.benchmark.tool + ':' + criterion.benchmark.metric]
        : criterion.scan
          ? [criterion.scan.tool]
          : []
      : criterion.checkIds;
    const checks: CheckEvidence[] = ids.map(id => {
      const check = gate?.checks.find(item =>
        criterion.benchmark
          ? (item.checkId === criterion.benchmark.tool || item.checkId === id) &&
            item.metric?.name === criterion.benchmark.metric
          : item.checkId === id,
      );
      const status: Status =
        gate && stale(gate)
          ? 'stale'
          : !check
            ? 'missing'
            : check.status === 'manual-pending' || check.status === 'needs-human'
              ? 'manual'
              : check.status;
      return {
        id: check?.checkId ?? id,
        status,
        scope: close ? 'close' : 'goal',
        commit: gate?.deliveryCommit,
        reason:
          status === 'stale'
            ? 'Bằng chứng không còn khớp Goal / nguồn / setup / lần nộp / commit hiện tại.'
            : (check?.reason ?? 'Chưa có kết quả kiểm tra ở cấp Goal.'),
      };
    });
    return {
      id: criterion.id,
      text: criterion.text,
      requirementIds: criterion.requirementIds,
      proof,
      status: aggregate(checks.map(check => check.status)),
      checks,
      packages: Object.values(state.packages ?? {})
        .filter(item => item.spec.acceptance.some(ac => ac.goalAcceptanceId === criterion.id))
        .map(item => ({
          id: item.spec.id,
          status: item.status,
          commit: item.gate?.deliveryCommit,
          acceptance: item.spec.acceptance.filter(ac => ac.goalAcceptanceId === criterion.id),
        })),
    };
  });
  return state.spec.requirements.map(requirement => {
    const bound = criteria.filter(criterion => criterion.requirementIds.includes(requirement.id));
    const status: Status =
      requirement.disposition === 'excluded'
        ? requirement.exclusion?.kind === 'out-of-scope'
          ? 'out-of-scope'
          : 'excluded'
        : aggregate(bound.map(criterion => criterion.status));
    return { ...requirement, status, criteria: bound, source: state.spec.source, goalVersion: state.spec.version };
  });
}
