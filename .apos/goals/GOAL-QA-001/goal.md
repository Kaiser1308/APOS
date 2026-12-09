# GOAL-QA-001 v2: Khi xem hoặc duyệt Goal, APOS hiển thị tình trạng báo cáo QA trước duyệt của đúng Goal hiện tại và cảnh báo nếu thiếu, không thay đổi điều kiện duyệt.

Status: verified

```json
{
  "id": "GOAL-QA-001",
  "version": 2,
  "outcome": "Khi xem hoặc duyệt Goal, APOS hiển thị tình trạng báo cáo QA trước duyệt của đúng Goal hiện tại và cảnh báo nếu thiếu, không thay đổi điều kiện duyệt.",
  "source": {
    "path": "/tmp/apos-qa-step4.g4Ai9h/brief.md",
    "sha256": "1fe797e2b1b3d70d5422bbb78d1c0e502689cab9c681b7d2eb074647dd5e4a50",
    "capturedAt": "2026-12-08T15:55:33.448Z",
    "origin": "Làm rõ phạm vi bước 4 theo QA độc lập, Orca item 103"
  },
  "requirements": [
    {
      "id": "REQ-1",
      "sourceSpan": "Tiêu chí 1 trong nguồn bước 4",
      "text": "Thiếu QA hiện hành thì cảnh báo khi duyệt và thông báo khi xem, giữ quyền duyệt hiện tại.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-2",
      "sourceSpan": "Tiêu chí 2 trong nguồn bước 4",
      "text": "Nhận ra báo cáo QA khớp định danh, phiên bản, contract, nguồn và kết luận hoàn tất, dưới dạng tự khai.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-3",
      "sourceSpan": "Tiêu chí 3 trong nguồn bước 4",
      "text": "Phân biệt báo cáo không hiện hành và giữ giao diện JSON ổn định.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-4",
      "sourceSpan": "Tiêu chí 4 trong nguồn bước 4",
      "text": "Giữ nguyên điều kiện setup, Human và toàn bộ tác dụng phụ của workflow QA.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-5",
      "sourceSpan": "Tiêu chí 5 trong nguồn bước 4",
      "text": "Đọc báo cáo trong phạm vi và giới hạn, chống file lạ làm hỏng CLI.",
      "disposition": "acceptance"
    }
  ],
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
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Thiếu QA hiện hành thì cảnh báo khi duyệt và thông báo khi xem, giữ quyền duyệt hiện tại.",
      "requirementIds": [
        "REQ-1"
      ],
      "examples": [],
      "boundaries": [
        "Hiện thông báo thiếu QA trên stderr trước khi yêu cầu xác nhận Human, sau các kiểm tra điều kiện duyệt thông thường. Giữ stdout và bước pin setup của approval."
      ],
      "prohibited": [],
      "checkIds": [
        "CHECK-QA"
      ],
      "given": "Goal có setup hợp lệ, chưa có báo cáo QA trước duyệt.",
      "when": "goal show rồi goal approve được xác nhận chạy theo đường CLI thật.",
      "then": "Sau kiểm tra eligibility, ghi cảnh báo tư vấn trước prompt Human, rồi thực hiện approval hiện hành nếu Human xác nhận."
    },
    {
      "id": "AC-2",
      "text": "Nhận ra báo cáo QA khớp định danh, phiên bản, contract, nguồn và kết luận hoàn tất, dưới dạng tự khai.",
      "requirementIds": [
        "REQ-2"
      ],
      "examples": [],
      "boundaries": [
        "Công bố contractDigest và sourceDigest đầy đủ trong goal show text và JSON ngay khi Goal còn draft. Cập nhật mẫu để reviewer dùng hai giá trị của CLI và thử quy trình draft → báo cáo khớp → approve. Hiện thông tin tự khai trước xác nhận, sau kiểm tra eligibility."
      ],
      "prohibited": [],
      "checkIds": [
        "CHECK-QA"
      ],
      "given": "Báo cáo trước duyệt khớp cả bốn định danh, có kết luận ready-to-present hoặc needs-clarification.",
      "when": "Xem Goal và duyệt hợp lệ.",
      "then": "Dùng hai digest từ CLI draft để tạo báo cáo trước duyệt. Hiện tự khai ở show và trước xác nhận thành công, với kết luận thực và bằng chứng trỏ đúng file."
    },
    {
      "id": "AC-3",
      "text": "Phân biệt báo cáo không hiện hành và giữ giao diện JSON ổn định.",
      "requirementIds": [
        "REQ-3"
      ],
      "examples": [],
      "boundaries": [
        "Dùng trạng thái ổn định current, missing, stale, incomplete, invalid. Kiểm cả ID Goal sai, chế độ sai, header sai, quá giới hạn kích thước, phiên bản/contract/source cũ và thiếu file. Chỉ status current có thể hiển thị như QA hiện hành."
      ],
      "prohibited": [],
      "checkIds": [
        "CHECK-QA"
      ],
      "given": "Có ca source/contract/version sai, mode sau build, header sai hoặc review chưa xong.",
      "when": "goal show text/JSON và đường duyệt được phép.",
      "then": "JSON ổn định có qa.status, contractDigest, sourceDigest, path, reportDigest, disposition; ba trường sau null khi không có bằng chứng hiện hành. Show giữ nguyên verdict và exit code."
    },
    {
      "id": "AC-4",
      "text": "Giữ nguyên điều kiện setup, Human và toàn bộ tác dụng phụ của workflow QA.",
      "requirementIds": [
        "REQ-4"
      ],
      "examples": [],
      "boundaries": [
        "Kiểm ca ambiguity còn chặn, setup không hợp lệ, chưa xác nhận Human, và opt-out hợp lệ có lý do. Không thay đổi bug approve hoặc maintenance approve kết hợp trong bước này."
      ],
      "prohibited": [],
      "checkIds": [
        "CHECK-QA"
      ],
      "given": "Có báo cáo QA khớp nhưng thiếu setup hoặc thiếu xác nhận Human. Có Goal đủ điều kiện nhưng file QA lỗi.",
      "when": "Gọi approve và show qua CLI thật.",
      "then": "Bằng chứng QA không ghi journal hoặc chạy tool. Không thay đổi lỗi, Human confirmation, setup pin, opt-out hợp lệ, findings hoặc verdict. Đường duyệt kết hợp giữ nguyên."
    },
    {
      "id": "AC-5",
      "text": "Đọc báo cáo trong phạm vi và giới hạn, chống file lạ làm hỏng CLI.",
      "requirementIds": [
        "REQ-5"
      ],
      "examples": [],
      "boundaries": [
        "Không theo symlink ở file hay thư mục trong cây .apos/goals/<id>/reviews. Chỉ đọc file thường theo tên do APOS suy ra và trong giới hạn. Dữ liệu phi cấu trúc hoặc file lỗi chỉ dẫn đến trạng thái tư vấn."
      ],
      "prohibited": [],
      "checkIds": [
        "CHECK-QA"
      ],
      "given": "Có symlink thoát thư mục, file không đọc được hoặc dữ liệu bất thường trong báo cáo.",
      "when": "Gọi show và đường approve hợp lệ với từng fixture.",
      "then": "Giảm thiểu lỗi unreadable và path traversal, kiểm symlink đích trong/ngoài cây khi nền tảng hỗ trợ, file quá cỡ và nội dung giống lệnh chỉ được đọc như dữ liệu."
    }
  ],
  "checks": [
    {
      "id": "CHECK-QA",
      "kind": "command",
      "command": "npx vitest run src/e2e/qa-approval-warning.test.ts",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 360000,
      "env": {}
    }
  ],
  "dependencies": [
    "GOAL-HIST-001"
  ],
  "priority": 1,
  "risk": {
    "level": "high",
    "reason": "Chạm CLI phê duyệt Human và đọc file do dự án cung cấp; bằng chứng sai có thể làm người duyệt hiểu nhầm, nên cần kiểm hồi quy quyền duyệt và biên dữ liệu.",
    "tags": [
      "human-approval"
    ]
  },
  "kind": "feature"
}
```
