# EXEC-RISK-001 v1: solo-phased

Đọc và kiểm schema v3 trước. Nối sự kiện opt-in, planner và gate theo từng chặng, rồi review độc lập trên một SHA tích hợp. Dùng fixture có setup version và lock thật để đo cả luồng.

```json
{
  "id": "EXEC-RISK-001",
  "version": 1,
  "goalId": "GOAL-RISK-001",
  "goalVersion": 1,
  "mode": "solo-phased",
  "approach": "Đọc và kiểm schema v3 trước. Nối sự kiện opt-in, planner và gate theo từng chặng, rồi review độc lập trên một SHA tích hợp. Dùng fixture có setup version và lock thật để đo cả luồng.",
  "risks": [
    "Approval thường trỏ vào setup v3 bị writer cũ bỏ qua làm thiếu nghĩa vụ.",
    "Gate cũ có thể mất tag đã nâng qua retry hoặc xuất xanh khi bằng chứng stale, skip hoặc thiếu.",
    "Rút floor có thể làm mất proof hoặc test đã khóa. Bắt riêng các lỗi này trong fixture và giữ độ tin cậy từ GOAL-BUG-001.",
    "Thời gian giảm riêng ở close có thể che thời gian tăng ở submit/integrate; dùng trace trên cả luồng."
  ],
  "baseCommit": "ba1ab6a4f4c492c8c7be1040580d5f413d3a4721",
  "sourceSha256": "962932d7f1d3f961083d46f0516b7da1b2479532a1e406475915340543fa4d6f",
  "rationale": "Schema, activation, planner và journal cùng giữ bất biến về policy đã pin. Một WP chạy chung CHECK-RISK trên SHA tích hợp, với review từng phần, tránh submit chức năng mới khi một nửa đường gate chưa nhận nghĩa vụ.",
  "sharedPaths": [
    "src/domain/project-setup.ts",
    "src/domain/transitions.ts",
    "src/domain/layer-plan.ts",
    "src/domain/gate.ts",
    "src/app/gate-service.ts",
    "src/store/journal.ts"
  ],
  "paths": [
    "src/domain/**",
    "src/app/**",
    "src/cli/**",
    "src/store/**",
    "src/ui/**",
    "skills/apos-pm/SKILL.md",
    "skills/apos-lead/SKILL.md",
    "skills/apos-tester/SKILL.md",
    "skills/apos-worker/SKILL.md",
    "docs/superpowers/plans/**"
  ],
  "acceptanceMapping": [
    {
      "acceptanceId": "AC-1",
      "verification": "Trace quyền, rename, delete, retry thu hẹp và ảnh hưởng gộp qua commit và stage thật."
    },
    {
      "acceptanceId": "AC-2",
      "verification": "Hai scanner L5; chọn theo diff, giữ hai khi cả hai match, chặn đỏ/thiếu/skip."
    },
    {
      "acceptanceId": "AC-3",
      "verification": "So legacy, pin opt-in, proof/lock/inventory và floor reduction với lý do đồng thời."
    },
    {
      "acceptanceId": "AC-4",
      "verification": "Replay v1/v2; binary cũ từ chối v3 opt-in; báo cáo stale bị từ chối dưới journal lock."
    },
    {
      "acceptanceId": "AC-5",
      "verification": "Đọc từ report thật và walkthrough vai trò với tier, rule, stage, tool."
    },
    {
      "acceptanceId": "AC-6",
      "verification": "So trace ghép cặp ít nhất hai lượt với số invocation, median wall, verdict và môi trường."
    }
  ],
  "verificationStrategy": "Red-to-green trên domain, service và entry CLI với setup opt-in; CHECK-RISK gốc trên SHA cuối; fixture đo cặp đồng nhất và CI đầy đủ theo repo. Review độc lập đọc replay, stale-gate, và các case fail closed. Không dùng lại bằng chứng qua lần chạy."
}
```
