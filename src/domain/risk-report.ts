import type { GateReport } from './gate.js';
import type { RiskProposal } from './contracts.js';
import { riskEvidenceSchema, type RiskEvidence } from './risk-evidence.js';
import type { GoalState } from './transitions.js';

export type RiskPhase = RiskEvidence['phase'];
/** One phase and scope of a risk Goal: the latest assessment the log persisted there, or none yet. */
export type RiskAssessmentRow = {
  phase: RiskPhase;
  /** A package id at `submit`, the Goal id at the later phases. */
  scope: string;
  /** Absent while no gate of this phase recorded an assessment: nothing is derived from the setup instead. */
  assessed?: {
    commit: string;
    result: GateReport['result'];
    /** Absent when the persisted assessment does not parse: no tier is made up for it. */
    tier?: RiskEvidence['tier'];
    ruleHits: string[];
    tags: string[];
    tools: string[];
    problems: string[];
  };
};
export type RiskEvidenceSummary = {
  approval?: RiskProposal & { setupVersion?: number };
  assessments: RiskAssessmentRow[];
};

function rowOf(phase: RiskPhase, scope: string, gate: GateReport | undefined): RiskAssessmentRow {
  if (!gate?.riskAssessment) return { phase, scope };
  const parsed = riskEvidenceSchema.safeParse(gate.riskAssessment);
  const base = { commit: gate.deliveryCommit, result: gate.result };
  if (!parsed.success)
    return {
      phase,
      scope,
      assessed: { ...base, ruleHits: [], tags: [], tools: [], problems: ['đánh giá không hợp lệ'] },
    };
  const risk = parsed.data;
  return {
    phase,
    scope,
    assessed: {
      ...base,
      tier: risk.tier,
      ruleHits: risk.ruleHits,
      tags: risk.tags,
      tools: risk.tools,
      problems: risk.scope === scope ? risk.problems : [...risk.problems, `phạm vi đánh giá là ${risk.scope}`],
    },
  };
}

/**
 * The approved risk and the latest persisted assessment of every phase, read from the log alone. Absent for a Goal
 * that has neither, so legacy reports are unchanged. A phase without a recorded assessment stays unassessed: the
 * close-stage floor the table plans ahead is not a risk plan.
 */
export function riskEvidence(state: GoalState): RiskEvidenceSummary | undefined {
  const multi = state.proposal?.mode === 'multi-wp';
  const integrate = multi && state.gate?.riskAssessment?.phase === 'integrate' ? state.gate : undefined;
  const gates = [
    ...Object.values(state.packages ?? {}).map(item => item.gate),
    integrate,
    state.closeGate,
    state.postMergeGate,
  ];
  if (!state.risk && !gates.some(gate => gate?.riskAssessment)) return undefined;
  const assessments: RiskAssessmentRow[] = Object.entries(state.packages ?? {}).map(([id, item]) =>
    rowOf('submit', id, item.gate),
  );
  if (multi) assessments.push(rowOf('integrate', state.spec.id, integrate));
  assessments.push(rowOf('close', state.spec.id, state.closeGate));
  if (state.merge || state.postMergeGate) assessments.push(rowOf('post-merge', state.spec.id, state.postMergeGate));
  return {
    ...(state.risk
      ? {
          approval: {
            ...state.risk,
            ...(state.setupVersion !== undefined ? { setupVersion: state.setupVersion } : {}),
          },
        }
      : {}),
    assessments,
  };
}

const PHASE_NAME: Record<RiskPhase, string> = {
  submit: 'submit',
  integrate: 'ghép',
  close: 'đóng',
  'post-merge': 'sau merge',
};
const list = (items: string[]) => (items.length ? items.join(', ') : 'không');

export function riskLines(summary: RiskEvidenceSummary, label: (text: string) => string): string[] {
  const lines: string[] = [];
  const approval = summary.approval;
  if (approval)
    lines.push(
      `${label('Rủi ro duyệt')}${approval.level} · ${approval.reason}${approval.tags?.length ? ` · tag ${approval.tags.join(', ')}` : ''}${approval.setupVersion !== undefined ? ` · setup v${approval.setupVersion}` : ''}`,
    );
  for (const row of summary.assessments) {
    const head = `${label(`Rủi ro ${PHASE_NAME[row.phase]}`)}${row.scope}: `;
    const a = row.assessed;
    if (!a) {
      lines.push(`${head}chưa đánh giá`);
      continue;
    }
    const outcome = a.problems.length ? `vấn đề: ${a.problems.join('; ')}` : `công cụ: ${list(a.tools)}`;
    if (!a.tier) {
      lines.push(`${head}đánh giá không hợp lệ trên ${a.commit.slice(0, 7)} (${a.result})`);
      continue;
    }
    lines.push(
      `${head}${a.tier} trên ${a.commit.slice(0, 7)} (${a.result}) · luật ${list(a.ruleHits)} · tag ${list(a.tags)} · ${outcome}`,
    );
  }
  return lines;
}
