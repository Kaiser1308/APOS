# WP-MAIN v2: Khi xem hoặc duyệt Goal, APOS hiển thị tình trạng báo cáo QA trước duyệt của đúng Goal hiện tại và cảnh báo nếu thiếu, không thay đổi điều kiện duyệt.

```json
{
  "id": "WP-MAIN",
  "goalId": "GOAL-QA-001",
  "goalVersion": 2,
  "version": 2,
  "owner": "lead",
  "outcome": "Khi xem hoặc duyệt Goal, APOS hiển thị tình trạng báo cáo QA trước duyệt của đúng Goal hiện tại và cảnh báo nếu thiếu, không thay đổi điều kiện duyệt.",
  "scope": [
    "apos goal approve và goal show (text/JSON)",
    "Dấu vân tay contract chuẩn hóa và nguồn cố định của Goal hiện tại",
    "Header có version của báo cáo QA trước duyệt, trình bày trạng thái tư vấn và cập nhật mẫu đang có"
  ],
  "exclusions": [
    "QA sau build, bước kế nhiệm hoặc đánh giá tính đầy đủ/độc lập của review",
    "Thêm quyền, phê chuẩn tự động, thay điều kiện duyệt, thay verdict gate hoặc thêm event journal QA",
    "Quét repo diện rộng, xử lý báo cáo cũ bằng lệnh chuyển đổi hoặc chạy thêm test trên từng lần duyệt"
  ],
  "dependencies": [],
  "interfaces": [
    "EXEC-QA-001@v2"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Thiếu QA hiện hành thì cảnh báo khi duyệt và thông báo khi xem, giữ quyền duyệt hiện tại.",
      "goalAcceptanceId": "AC-1",
      "checkIds": [
        "CHECK-QA"
      ]
    },
    {
      "id": "AC-2",
      "text": "Nhận ra báo cáo QA khớp định danh, phiên bản, contract, nguồn và kết luận hoàn tất, dưới dạng tự khai.",
      "goalAcceptanceId": "AC-2",
      "checkIds": [
        "CHECK-QA"
      ]
    },
    {
      "id": "AC-3",
      "text": "Phân biệt báo cáo không hiện hành và giữ giao diện JSON ổn định.",
      "goalAcceptanceId": "AC-3",
      "checkIds": [
        "CHECK-QA"
      ]
    },
    {
      "id": "AC-4",
      "text": "Giữ nguyên điều kiện setup, Human và toàn bộ tác dụng phụ của workflow QA.",
      "goalAcceptanceId": "AC-4",
      "checkIds": [
        "CHECK-QA"
      ]
    },
    {
      "id": "AC-5",
      "text": "Đọc báo cáo trong phạm vi và giới hạn, chống file lạ làm hỏng CLI.",
      "goalAcceptanceId": "AC-5",
      "checkIds": [
        "CHECK-QA"
      ]
    }
  ],
  "integration": "Solo: the package is the whole Goal",
  "paths": [
    "src/domain/qa-*",
    "src/app/qa-*",
    "src/cli/goal-qa*",
    "src/cli/commands/goal.ts",
    "src/e2e/qa-approval-warning*",
    "src/e2e/__snapshots__/layers-*.txt",
    "docs/templates/qa-review.md",
    "docs/guide.md",
    "skills/apos-reviewer/**",
    "skills/apos-pm/**",
    ".agents/skills/apos-reviewer/**",
    ".claude/skills/apos-reviewer/**",
    "src/cli/goal-setup-pin.test.ts",
    "src/e2e/historical-lock-stays.test.ts"
  ],
  "stubPaths": [
    "src/cli.ts"
  ]
}
```
