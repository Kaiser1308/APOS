import type { CheckResult, GateReport } from '../domain/gate.js';
import { attemptKey } from '../domain/gate.js';
import { LOCKED_CHECK } from '../domain/assurance.js';
import { removalEvidence } from '../domain/removal-report.js';
import { proofDemands } from '../domain/proof-tools.js';
import { acceptanceProof, needsTest } from '../domain/test-plan.js';
import type { GoalState } from '../domain/transitions.js';

type Status = 'pass' | 'fail' | 'missing' | 'stale' | 'manual' | 'unverifiable' | 'out-of-scope' | 'excluded';
type CheckEvidence = {
  id: string;
  status: Status;
  scope: string;
  commit?: string;
  reason: string;
  freshness: 'current' | 'stale';
  recordedStatus?: CheckResult['status'];
  staleReason?: string;
  limitation?: string;
  gateId?: string;
};
const aggregate = (statuses: Status[]): Status => {
  for (const status of ['stale', 'fail', 'missing', 'unverifiable', 'manual'] as const)
    if (statuses.includes(status)) return status;
  return statuses.length ? 'pass' : 'missing';
};
const statusOf = (check: CheckResult): Status =>
  check.status === 'manual-pending' || check.status === 'needs-human' ? 'manual' : check.status;

/** Presentation only: current controller checks plus the domain's locked/removal proof, never package green. */
export function requirementEvidence(state: GoalState) {
  const expected =
    state.verifiedCommit ?? state.integration?.commitRef ?? state.packages?.['WP-MAIN']?.submission?.commit;
  function freshAttempt(gate: GateReport): boolean {
    if (gate.attemptKey === attemptKey(state)) return true;
    const solo = state.packages?.['WP-MAIN'];
    // A Solo red record itself advances exactly this counter. Multi-WP Goal gates do not.
    return (
      state.proposal?.mode !== 'multi-wp' &&
      Object.keys(state.packages ?? {}).length === 1 &&
      gate.result === 'red' &&
      solo?.status === 'red' &&
      solo.gate?.gateId === gate.gateId &&
      solo.gate.attemptKey === gate.attemptKey &&
      solo.submission?.commit === gate.deliveryCommit &&
      gate.attemptKey === `WP-MAIN@${solo.spec.version}:${solo.attempts - 1}`
    );
  }
  function stale(gate: GateReport): boolean {
    return (
      gate.goalId !== state.spec.id ||
      gate.goalVersion !== state.spec.version ||
      gate.sourceSha256 !== state.spec.source.sha256 ||
      gate.setupVersion !== state.setupVersion ||
      (expected !== undefined && gate.deliveryCommit.toLowerCase() !== expected.toLowerCase()) ||
      (Object.keys(state.packages ?? {}).length > 0 && !freshAttempt(gate))
    );
  }
  function evidence(id: string, gate: GateReport | undefined, scope: string, check?: CheckResult): CheckEvidence {
    const outdated = gate !== undefined && stale(gate);
    return {
      id: check?.checkId ?? id,
      status: outdated ? 'stale' : check ? statusOf(check) : 'missing',
      scope,
      commit: gate?.deliveryCommit,
      gateId: gate?.gateId,
      freshness: outdated ? 'stale' : 'current',
      recordedStatus: check?.status,
      reason: check?.reason ?? 'Chưa có kết quả kiểm tra được liên kết trong bản ghi.',
      ...(outdated
        ? { staleReason: 'Bằng chứng không còn khớp Goal / nguồn / setup / lần nộp / commit hiện tại.' }
        : {}),
    };
  }
  const demands = proofDemands(state.spec);
  const criteria = state.spec.acceptance.map(criterion => {
    const proof = acceptanceProof(criterion);
    const relatedToolChecks: CheckEvidence[] = [];
    const checks = criterion.checkIds.map(id =>
      evidence(
        id,
        state.gate,
        'goal',
        state.gate?.checks.find(c => c.checkId === id),
      ),
    );
    if (criterion.benchmark || criterion.scan) {
      const benchmark = criterion.benchmark,
        tool = benchmark?.tool ?? criterion.scan!.tool;
      const metricIndex =
        demands.find(d => d.tool === tool)?.metrics.findIndex(m => m.name === benchmark?.metric) ?? -1;
      const id = benchmark && metricIndex > 0 ? tool + ':' + benchmark.metric : tool;
      const toolChecks = (state.closeGate?.checks ?? []).filter(
        c => c.checkId === tool || c.checkId.startsWith(tool + ':'),
      );
      // Setup-owned metrics can precede Goal demands. Resolve identified evidence before any execution-only fallback.
      const named =
        benchmark &&
        toolChecks.find(
          c =>
            c.metric?.name === benchmark.metric && (c.checkId === tool || c.checkId === tool + ':' + benchmark.metric),
        );
      const suffixedFailure =
        benchmark &&
        toolChecks.find(c => c.checkId === tool + ':' + benchmark.metric && !c.metric && c.status !== 'pass');
      const check = benchmark
        ? named || suffixedFailure || toolChecks.find(c => c.checkId === id && !c.metric && c.status !== 'pass')
        : toolChecks.find(c => c.checkId === tool);
      const row = evidence(id, state.closeGate, 'close', check || undefined);
      if (benchmark && check && !check.metric)
        row.limitation = 'Chỉ có kết quả thực thi công cụ trước khi có phép đo; không suy ra giá trị metric.';
      checks.push(row);
      for (const other of toolChecks.filter(c => c !== check))
        relatedToolChecks.push(evidence(other.checkId, state.closeGate, 'close', other));
    }
    if (needsTest(criterion) && (state.testLock || state.setupVersion !== undefined)) {
      const mapped = state.testLock?.map.filter(entry => entry.acceptanceId === criterion.id) ?? [];
      const locked = state.gate?.checks.find(c => c.checkId === LOCKED_CHECK);
      const row = evidence(LOCKED_CHECK, state.gate, 'goal', mapped.length ? locked : undefined);
      if (!mapped.length) row.limitation = 'Chưa có ánh xạ test đã khóa cho điều kiện này.';
      // The journal preserves a combined lock verdict, not per-test outcomes. Never assign its failure to unrelated criteria.
      if (
        mapped.length &&
        locked &&
        locked.status !== 'pass' &&
        new Set(state.testLock!.map.map(e => e.acceptanceId)).size > 1
      ) {
        if (row.freshness === 'current') row.status = 'unverifiable';
        row.limitation = 'Bộ test đã khóa chưa đạt; bản ghi chưa tách được kết quả riêng của điều kiện này.';
      }
      checks.push(row);
    }
    if (proof === 'removed') {
      const removal = removalEvidence(state)?.find(item => item.acceptanceId === criterion.id);
      const row = evidence(
        'APOS-INVENTORY',
        state.gate,
        'goal',
        state.gate?.checks.find(c => c.checkId === 'APOS-INVENTORY'),
      );
      if (row.status === 'pass' && !removal?.proven) {
        row.status = 'unverifiable';
        row.limitation = 'Chưa có bằng chứng xoá tính năng đầy đủ theo báo cáo bảo đảm.';
      }
      checks.push(row);
    }
    return {
      id: criterion.id,
      text: criterion.text,
      requirementIds: criterion.requirementIds,
      proof,
      status: aggregate(checks.map(check => check.status)),
      checks,
      relatedToolChecks,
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
