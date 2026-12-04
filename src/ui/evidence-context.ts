import { closeProblems, type GoalState } from '../domain/transitions.js';
import { closeLayerProblems } from '../domain/close-gate.js';

/** Existing journal records only. These identities say nothing about HEAD, agent activity or running checks. */
export function evidenceContext(state: GoalState) {
  const deliveries = Object.values(state.packages ?? {}).map(item => {
    const submission = item.submission;
    const gate = item.gate;
    const relation = !submission
      ? 'unrecorded-submission'
      : !gate
        ? 'no-check'
        : gate.deliveryCommit.toLowerCase() !== submission.commit.toLowerCase()
          ? 'different-commit'
          : item.status === 'submitted'
            ? 'awaiting-check'
            : 'same-commit';
    return {
      scope: item.spec.id,
      title: item.spec.outcome,
      status: item.status,
      submission,
      gate: gate && { id: gate.gateId, commit: gate.deliveryCommit, result: gate.result, at: gate.at },
      relation,
    };
  });
  const technicalIssues = state.status === 'verified' ? [...closeProblems(state), ...closeLayerProblems(state)] : [];
  const review =
    state.status === 'draft'
      ? {
          actor: 'Anh',
          title: 'Yêu cầu đang chờ xem và duyệt',
          reason: 'Chưa thể dùng kế hoạch hay lời báo để coi yêu cầu đã được kiểm tra.',
        }
      : state.status === 'approved'
        ? {
            actor: 'Anh',
            title: 'Đã duyệt, đang chờ chọn thực hiện',
            reason: 'Chưa có kết quả chỉ vì yêu cầu đã được duyệt.',
          }
        : state.status === 'verified'
          ? {
              actor: 'Anh',
              title: 'Bản ghi xác minh đã có; anh chưa kết luận kết quả',
              reason: technicalIssues.length
                ? 'Còn điều kiện kỹ thuật cần kiểm tra lại trước khi ghi nhận kết thúc.'
                : 'Anh cần xem bằng chứng và giới hạn trước khi quyết định; trạng thái xác minh chưa phải chấp nhận cuối cùng.',
            }
          : state.status === 'closed'
            ? {
                actor: 'Không có quyết định kết quả đang chờ',
                title: 'Đã ghi nhận chấp nhận kết quả',
                reason: 'Đây là trạng thái đã ghi trong APOS, không phải kết luận suy từ một kiểm tra đạt.',
              }
            : state.status === 'stopped' || state.status === 'legacy'
              ? {
                  actor: 'Chỉ đọc hồ sơ',
                  title: 'Hồ sơ đã dừng hoặc được lưu trữ',
                  reason: 'Không coi việc dừng hay lưu trữ là bằng chứng yêu cầu đạt.',
                }
              : state.status === 'blocked'
                ? {
                    actor: 'Anh và người phụ trách',
                    title: 'Có vướng mắc đã ghi nhận',
                    reason:
                      'Đọc lý do vướng mắc và bằng chứng liên quan; không tự suy ra bước xử lý từ việc thiếu dữ liệu.',
                  }
                : deliveries.some(item => item.status === 'needs-human')
                  ? {
                      actor: 'Anh hoặc người được anh cho phép',
                      title: 'Có phần việc cần người xem xét',
                      reason: 'Bản ghi gói đang cần Human; đọc kết quả và lý do trước khi xử lý qua CLI.',
                    }
                  : {
                      actor: 'Nhóm thực hiện',
                      title: 'Chưa có xác minh cuối cùng của Goal',
                      reason:
                        'Chỉ theo dõi bản nộp và kết quả đã ghi; APOS không cung cấp hoạt động trực tiếp của agent.',
                    };
  return {
    request: { scope: state.spec.scope, exclusions: state.spec.exclusions, version: state.spec.version },
    deliveries,
    verifiedCommit: state.verifiedCommit,
    integrationCommit: state.integration?.commitRef,
    review: { ...review, technicalIssues },
  };
}
