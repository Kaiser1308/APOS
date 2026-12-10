# EXEC-PERF-001 v1: solo-phased

Đo đường chạy hiện tại và khoá ca đỏ vì gọi trùng. Chia sẻ từng báo cáo công cụ chỉ trong một gate khi ngữ cảnh thực thi và mẫu kiểm tra tương đương. Giữ phán quyết độc lập, chạy đủ số lần kiểm tra ổn định và giữ mẫu độc lập cho lock khi cần. Đo ghép cặp và review trước khi nộp WP-MAIN.

```json
{
  "id": "EXEC-PERF-001",
  "version": 1,
  "goalId": "GOAL-PERF-001",
  "goalVersion": 1,
  "mode": "solo-phased",
  "approach": "Đo đường chạy hiện tại và khoá ca đỏ vì gọi trùng. Chia sẻ từng báo cáo công cụ chỉ trong một gate khi ngữ cảnh thực thi và mẫu kiểm tra tương đương. Giữ phán quyết độc lập, chạy đủ số lần kiểm tra ổn định và giữ mẫu độc lập cho lock khi cần. Đo ghép cặp và review trước khi nộp WP-MAIN.",
  "risks": [
    "Gộp mẫu độc lập có thể che kết quả chập chờn, test mất hoặc sai owner.",
    "Khác ngữ cảnh hoặc ngăn cách giữa hai gate cần chạy riêng.",
    "Dùng lại báo cáo không được làm mất provenance hoặc bỏ kiểm tra stale journal.",
    "Thời gian trace có overhead và không đại diện cho wall khi đo trực tiếp."
  ],
  "baseCommit": "0c7ed0a8a248181aba54c07ad2f267e08558a2ef",
  "sourceSha256": "d55e99e1636913a681f1d0dab3670112dc92d25da47fbf368e5d44665bb9f093",
  "rationale": "Khoá acceptance trước, rồi thực hiện một thay đổi xuyên suốt ToolRunner, inventory và layer gate. Một WP giữ chung dữ liệu về mẫu kiểm tra và cho phép xác minh trên một commit.",
  "sharedPaths": [],
  "paths": [
    "src/app/**",
    "src/domain/**",
    "src/store/gate-*.ts",
    "src/e2e/**",
    "benchmark/**"
  ],
  "stubPaths": [],
  "entries": [
    "src/app/package-service.ts",
    "src/app/gate-service.ts",
    "src/app/integration.ts",
    "src/app/layer-gate.ts",
    "src/app/layer-runner.ts",
    "src/app/assurance-service.ts"
  ],
  "acceptanceMapping": [
    {
      "acceptanceId": "AC-1",
      "verification": "Trace qua package submit và integration thật. Khẳng định số lần chạy và verdict độc lập, bao gồm nhiều tool."
    },
    {
      "acceptanceId": "AC-2",
      "verification": "Kiểm khác ref, môi trường, cấu hình, vùng thực thi và phase. Kiểm journal stale, close và post-merge mới."
    },
    {
      "acceptanceId": "AC-3",
      "verification": "Kiểm runs, maintenance, đổi kết quả giữa hai mẫu, báo cáo thiếu, skip, đỏ, lỗi load, timeout và bảo vệ test đã khoá."
    },
    {
      "acceptanceId": "AC-4",
      "verification": "Đối chiếu nguồn báo cáo, trace trước/sau và các cặp wall không instrument trên fixture và suite đại diện, giữ nguyên plan và verdict."
    }
  ],
  "verificationStrategy": "Tester khóa ca đỏ đúng lý do bằng L2 của setup đã pin. Nộp CHECK-DEDUPE đúng lệnh đã duyệt trên SHA cuối, dùng thêm test tập trung và kiểm các cửa CI. Đo xen kẽ trace và wall bằng cùng SHA fixture, input, tool, môi trường. Đọc lại chính sách chia sẻ và kiểm chống báo cáo stale ở review độc lập."
}
```
