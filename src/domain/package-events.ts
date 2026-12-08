import type { GoalEvent, GoalState } from './transitions.js';
import type { GateReport } from './gate.js';
import { parseWorkPackage, validatePackageGraph } from './packages.js';
import { assertRiskPackageLock } from './risk-invariants.js';
import { attemptLimit, FULL_SHA, minutesOverBudget, requireThat } from './transition-policy.js';

/** Package contracts, submissions and their gate outcomes; called only after the central replay guards. */
export function applyPackageEvent(state: GoalState, event: GoalEvent): GoalState {
  switch (event.type) {
    case 'package-added':
    case 'package-plan-added': {
      requireThat(
        (event.type === 'package-added'
          ? state.status === 'planned'
          : ['planned', 'executing'].includes(state.status)) && state.proposal?.mode === 'multi-wp',
        'Draft Multi-WP proposal required before approval',
      );
      const data =
        event.type === 'package-plan-added' ? (event.data as { spec?: unknown; reason?: unknown }) : undefined;
      if (data) requireThat(typeof data.reason === 'string' && data.reason.trim(), 'Package addition reason required');
      const spec = parseWorkPackage(data ? data.spec : event.data);
      requireThat(
        spec.goalId === state.spec.id && spec.goalVersion === state.spec.version,
        'Package Goal version mismatch',
      );
      requireThat(!state.packages?.[spec.id], `Package ${spec.id} already exists`);
      if (data && state.status !== 'planned')
        validatePackageGraph(state.spec, state.proposal!, [
          ...Object.values(state.packages ?? {}).map(item => item.spec),
          spec,
        ]);
      return {
        ...state,
        packages: { ...state.packages, [spec.id]: { spec, status: 'pending', attempts: 0 } },
        ...(data && state.status !== 'planned'
          ? { gate: undefined, integration: undefined, reviews: state.reviews.filter(r => r.subject !== 'goal') }
          : {}),
      };
    }
    case 'package-removed': {
      const data = event.data as { packageId?: string; reason?: unknown };
      const item = state.packages?.[data?.packageId ?? ''];
      requireThat(
        state.proposal?.mode === 'multi-wp' && ['planned', 'executing'].includes(state.status),
        'Draft or active Multi-WP required',
      );
      requireThat(typeof data?.reason === 'string' && data.reason.trim(), 'Package removal reason required');
      requireThat(item && item.status !== 'green', 'Package must not be green');
      if (state.status === 'planned') {
        const packages = { ...state.packages };
        delete packages[item.spec.id];
        return { ...state, packages };
      }
      requireThat(
        !Object.values(state.packages ?? {}).some(other => other.spec.dependencies.includes(item.spec.id)),
        'Package has dependents',
      );
      const packages = { ...state.packages };
      delete packages[item.spec.id];
      validatePackageGraph(
        state.spec,
        state.proposal,
        Object.values(packages).map(other => other.spec),
      );
      return {
        ...state,
        packages,
        gate: undefined,
        integration: undefined,
        reviews: state.reviews.filter(review => review.subject !== 'goal'),
      };
    }
    case 'package-revised': {
      requireThat(
        state.proposal?.mode === 'multi-wp' &&
          (state.status === 'planned' || state.proposalApprovedVersion === state.proposal.version),
        'Draft or approved Multi-WP proposal required',
      );
      const data = event.data as { spec?: unknown; reason?: unknown };
      requireThat(typeof data?.reason === 'string' && data.reason.trim(), 'Package revision reason required');
      const spec = parseWorkPackage(data.spec);
      const current = state.packages?.[spec.id];
      requireThat(
        current &&
          spec.goalId === state.spec.id &&
          spec.goalVersion === state.spec.version &&
          spec.version > current.spec.version,
        'Current package and newer version required',
      );
      if (state.status === 'planned')
        return { ...state, packages: { ...state.packages, [spec.id]: { ...current, spec } } };
      requireThat(spec.owner === current.spec.owner, 'Package owner change requires reassignment');
      requireThat(
        JSON.stringify(spec.acceptance.map(item => item.goalAcceptanceId)) ===
          JSON.stringify(current.spec.acceptance.map(item => item.goalAcceptanceId)),
        'Goal reapproval required for acceptance mapping change',
      );
      const replacement = { ...state.packages, [spec.id]: { ...current, spec } };
      validatePackageGraph(
        state.spec,
        state.proposal,
        Object.values(replacement).map(item => item.spec),
      );
      // A new contract invalidates the package and everything built on it.
      const affected = new Set([spec.id]);
      let expanded = true;
      while (expanded) {
        expanded = false;
        for (const item of Object.values(replacement)) {
          if (!affected.has(item.spec.id) && item.spec.dependencies.some(dep => affected.has(dep))) {
            affected.add(item.spec.id);
            expanded = true;
          }
        }
      }
      const packages = { ...replacement };
      for (const packageId of affected)
        packages[packageId] = {
          spec: packages[packageId].spec,
          status: 'pending',
          attempts: packageId === spec.id ? 0 : packages[packageId].attempts,
        };
      return { ...state, packages, integration: undefined, gate: undefined, evidence: [] };
    }
    case 'package-submitted': {
      requireThat(state.status === 'executing', 'Executing Goal required to submit a package');
      requireThat(
        !minutesOverBudget(state, event.at),
        `The time budget is exhausted: ${minutesOverBudget(state, event.at)}`,
      );
      const data = event.data as {
        packageId?: string;
        version?: number;
        commit?: string;
        base?: string;
        by?: string;
        submissionId?: string;
      };
      const item = state.packages?.[data?.packageId ?? ''];
      requireThat(item, 'Unknown package');
      requireThat(
        ['pending', 'red', 'needs-human', 'submitted'].includes(item.status),
        `Package ${item.spec.id} is ${item.status}; only a pending, red or needs-human package can be submitted`,
      );
      requireThat(data.version === item.spec.version, 'Submission is for another package version');
      requireThat(FULL_SHA.test(data.commit ?? '') && FULL_SHA.test(data.base ?? ''), 'Full commit hashes required');
      requireThat(data.by?.trim(), 'Submission needs who submitted');
      requireThat(data.submissionId === undefined || data.submissionId.trim(), 'Submission identity must not be empty');
      requireThat(
        item.spec.dependencies.every(dep => state.packages?.[dep]?.status === 'green'),
        'Package dependencies must be green',
      );
      return {
        ...state,
        packages: {
          ...state.packages,
          [item.spec.id]: {
            ...item,
            status: 'submitted',
            submission: {
              commit: data.commit!,
              base: data.base!,
              by: data.by!,
              ...(data.submissionId ? { submissionId: data.submissionId } : {}),
            },
          },
        },
      };
    }
    case 'package-gate-recorded': {
      const data = event.data as { packageId?: string; report?: GateReport; signature?: string; submissionId?: string };
      const item = state.packages?.[data?.packageId ?? ''];
      requireThat(state.status === 'executing', 'Executing Goal required for a package gate');
      requireThat(
        item?.status === 'submitted' &&
          data.report &&
          data.report.attemptKey === `${item.spec.id}@${item.spec.version}:${item.attempts}` &&
          data.report.deliveryCommit.toLowerCase() === item.submission?.commit.toLowerCase(),
        'Package gate must be for the submitted commit and attempt',
      );
      requireThat(
        !item.submission?.submissionId || item.submission.submissionId === data.submissionId,
        'Package gate submission identity does not match',
      );
      const report = data.report;
      const solo = state.proposal?.mode !== 'multi-wp';
      if (report.result === 'green') {
        assertRiskPackageLock(state, item);
        const packages = {
          ...state.packages,
          [item.spec.id]: { ...item, status: 'green' as const, gate: report, finding: undefined },
        };
        // A Solo Goal is the one package: its green gate verifies the Goal in this same event, so no crash between the
        // gate record and a separate `verified` can leave a green package under an executing Goal.
        return solo
          ? { ...state, gate: report, packages, status: 'verified', verifiedCommit: report.deliveryCommit }
          : { ...state, packages };
      }
      const finding = report.checks
        .filter(check => check.status !== 'pass')
        .map(
          check =>
            `${check.checkId} ${check.status}: ${check.reason}${check.newFailures.length ? ` (new: ${check.newFailures.join(', ')})` : ''}`,
        )
        .join('; ');
      if (report.result !== 'red')
        return {
          ...state,
          ...(solo ? { gate: report } : {}),
          packages: { ...state.packages, [item.spec.id]: { ...item, status: 'needs-human', gate: report, finding } },
        };
      const attempts = item.attempts + 1;
      const next: GoalState = {
        ...state,
        ...(solo ? { gate: report } : {}),
        packages: { ...state.packages, [item.spec.id]: { ...item, status: 'red', attempts, gate: report, finding } },
      };
      return attempts > attemptLimit(state)
        ? {
            ...next,
            status: 'blocked',
            blocker: {
              kind: 'technical',
              note: `${item.spec.id} failed its gate ${attempts} times, over the approved limit of ${attemptLimit(state)}`,
            },
          }
        : next;
    }
    default:
      return state;
  }
}
