# GOAL-192 v2: Giải thích appetite wall-clock bằng các khoảng chờ được ghi rõ, không suy giờ làm việc.

Status: approved

```json
{
  "id": "GOAL-192",
  "version": 2,
  "outcome": "Giải thích appetite wall-clock bằng các khoảng chờ được ghi rõ, không suy giờ làm việc.",
  "source": {
    "path": "/home/kaiser/orca/workspaces/APOS/apos-issue-192/docs/drafts/issue-192/source-brief.md",
    "sha256": "569aae35daf378a9ee664bf83c1ab10aa41e409c6eb21db63a6bbc01bcb8490b",
    "capturedAt": "2026-12-10T05:17:30.716Z",
    "origin": "Independent QA and PM refinement for issue 192, item 108"
  },
  "requirements": [
    {
      "id": "R-1",
      "sourceSpan": "## R-1 — Ghi nhận chờ tường minh",
      "text": "Chỉ ghi start và end do người vận hành xác nhận đối với human-decision hoặc external-grant; scope goal hoặc package tồn tại tại start, không suy từ im lặng, không backdate, ghi by tự khai và note không rỗng; end resolved hoặc cancelled không thay quyết định Human.",
      "disposition": "acceptance"
    },
    {
      "id": "R-2",
      "sourceSpan": "## R-2 — Retry và đồng thời",
      "text": "Caller cung cấp UUID wait trước start; retry cùng boundary và payload thành công idempotent giữ timestamp đầu, payload khác xung đột; start và end có identity riêng, ghi và kiểm tra correlation atomically dưới lock, kể cả hai caller cạnh tranh hoặc mất phản hồi.",
      "disposition": "acceptance"
    },
    {
      "id": "R-3",
      "sourceSpan": "## R-3 — Khoảng, kỳ và lịch sử",
      "text": "Replay theo journal, tính hợp khoảng Goal hoặc từng package, không cộng package vào Goal; wait mở tính đến asOf, stop/close/revision cắt kỳ, reopen giữ kỳ, select lại kỳ mới; timestamp sai báo unknown, legacy và lịch sử thiếu chỉ báo partial hoặc unknown, không backfill.",
      "disposition": "acceptance"
    },
    {
      "id": "R-4",
      "sourceSpan": "## R-4 — Báo cáo CLI và UI",
      "text": "Goal show text và UI detail cho thấy số phút chờ Goal đã ghi, từng package và trạng thái mở, mốc asOf, lời cảnh báo bao phủ thiếu; không wait hiện unknown, không suy thời gian làm việc, giữ hợp đồng JSON snapshot và exit code hiện tại.",
      "disposition": "acceptance"
    },
    {
      "id": "R-5",
      "sourceSpan": "## R-5 — Policy appetite",
      "text": "Giữ wall-clock select và phép làm tròn, ngưỡng lớn hơn cùng hành vi ask và stop của appetite, kể cả khi wait mở, đã đóng hay chồng lấn; không đổi attempts, Human commands hoặc test locks.",
      "disposition": "acceptance"
    },
    {
      "id": "R-6",
      "sourceSpan": "## R-6 — Nâng cấp và rollback",
      "text": "Phát hành reader hiểu event mới trước, writer mặc định tắt và chỉ bật opt-in sau khi reader và consumer sẵn sàng; events stream v1 giữ envelope, schema và cursor nhưng phơi type mới và UI timeline cũng vậy; binary cũ fail closed, rollback sau ghi giữ reader mới, journal và cursor, không sửa lịch sử.",
      "disposition": "acceptance"
    }
  ],
  "scope": [
    "Ghi, replay và hiển thị khoảng chờ tường minh cho Goal và package; triển khai reader-first theo thiết kế đã duyệt."
  ],
  "exclusions": [
    "Pause appetite; đo productive hours; suy wait từ im lặng; sửa test lock hoặc journal cũ; tự động nhận diện mọi wait; thay mapping package hoặc select warning #190."
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Ghi biên chờ tường minh và kiểm đầu vào",
      "requirementIds": [
        "R-1"
      ],
      "examples": [
        {
          "input": "Goal đã select, UUID W caller biết trước và package hiện hữu; Start/end goal và package cho cả human-decision và external-grant, resolved và cancelled",
          "expected": "Các biên hợp lệ ghi đúng scope/by/note và không thực hiện quyết định Human."
        }
      ],
      "boundaries": [
        "Chỉ selected/planned/testing/executing/blocked/verified; draft/approved chưa select/legacy/closed/stopped bị từ chối.",
        "UUID, reason sai; by/note rỗng; package thiếu; backdate hoặc local guard/filesystem từ chối: không append."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-NEW"
      ],
      "proof": "red-green",
      "given": "Goal đã select, UUID W caller biết trước và package hiện hữu",
      "when": "Start/end goal và package cho cả human-decision và external-grant, resolved và cancelled",
      "then": "Các biên hợp lệ ghi đúng scope/by/note và không thực hiện quyết định Human."
    },
    {
      "id": "AC-2",
      "text": "Correlation, retry và cạnh tranh",
      "requirementIds": [
        "R-2"
      ],
      "examples": [
        {
          "input": "W đã start và phản hồi có thể thất lạc; Retry cùng hoặc khác payload, hai caller cạnh tranh start hoặc end, restart sau gián đoạn log/index",
          "expected": "Mỗi boundary tối đa một event với identity khác nhau; cùng payload trả thành công và giữ at đầu, khác payload conflict, restart không nhân đôi."
        }
      ],
      "boundaries": [
        "W duy nhất qua mọi kỳ; kiểm retry đã ghi trước kiểm state/package kể cả sau stop hoặc package xóa.",
        "End chưa có start hay end mới sau stop/close/revision bị từ chối; retry end đã ghi vẫn thành công."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-NEW"
      ],
      "proof": "red-green",
      "given": "W đã start và phản hồi có thể thất lạc",
      "when": "Retry cùng hoặc khác payload, hai caller cạnh tranh start hoặc end, restart sau gián đoạn log/index",
      "then": "Mỗi boundary tối đa một event với identity khác nhau; cùng payload trả thành công và giữ at đầu, khác payload conflict, restart không nhân đôi."
    },
    {
      "id": "AC-3",
      "text": "Union theo kỳ và occurrence",
      "requirementIds": [
        "R-3"
      ],
      "examples": [
        {
          "input": "A chờ 09:10–09:40, B chờ 09:20–09:50; hai wait Goal 09:15–09:35 và 09:25–09:45; Đọc snapshot lúc 10:00, replay sau restart",
          "expected": "A và B mỗi scope 30 phút; hợp Goal 30 phút, không cộng package vào Goal."
        }
      ],
      "boundaries": [
        "Khoảng nửa mở, union milliseconds rồi làm tròn một lần; cùng snapshot và asOf UTC.",
        "Package bị xóa rồi tạo lại cùng ID: wait cũ gắn occurrence cũ, không gán occurrence mới.",
        "Open từ 09:10 đọc 09:20 là 10 phút; stop lúc 09:15 cắt còn 5, close/revision tương tự không tạo end giả; verified/reopen giữ kỳ, select lại là kỳ khác."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-NEW"
      ],
      "proof": "red-green",
      "given": "A chờ 09:10–09:40, B chờ 09:20–09:50; hai wait Goal 09:15–09:35 và 09:25–09:45",
      "when": "Đọc snapshot lúc 10:00, replay sau restart",
      "then": "A và B mỗi scope 30 phút; hợp Goal 30 phút, không cộng package vào Goal."
    },
    {
      "id": "AC-4",
      "text": "Không chắc chắn và dữ liệu lịch sử",
      "requirementIds": [
        "R-3",
        "R-4"
      ],
      "examples": [
        {
          "input": "Một scope có khoảng hợp lệ và một khoảng lịch sử timestamp sai hoặc asOf trước start; Đọc sau khi thử ghi biên có clock lùi",
          "expected": "Biên mới lùi bị từ chối khi phát hiện; tổng scope ảnh hưởng unknown, khoảng hợp lệ hiện riêng cùng lý do, không clamp."
        }
      ],
      "boundaries": [
        "Thiếu end chỉ coi là mở khi journal hợp lệ cho phép; không có wait, legacy/pre-upgrade báo partial/unknown, không backfill.",
        "Unknown event hoặc journal hỏng giữ xử lý fail-closed hiện tại, không bypass."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-NEW"
      ],
      "proof": "red-green",
      "given": "Một scope có khoảng hợp lệ và một khoảng lịch sử timestamp sai hoặc asOf trước start",
      "when": "Đọc sau khi thử ghi biên có clock lùi",
      "then": "Biên mới lùi bị từ chối khi phát hiện; tổng scope ảnh hưởng unknown, khoảng hợp lệ hiện riêng cùng lý do, không clamp."
    },
    {
      "id": "AC-5",
      "text": "Báo cáo CLI và UI khi có wait",
      "requirementIds": [
        "R-4"
      ],
      "examples": [
        {
          "input": "Select 18:00, wait Goal 18:10–03:51 và appetite 480 phút; Đọc CLI text và UI detail ở cùng asOf 03:51",
          "expected": "Wall 591 phút, wait Goal đã ghi 581 phút, coverage partial; không gọi 10 phút còn lại là giờ làm việc."
        }
      ],
      "boundaries": [
        "Hiện từng package, trạng thái open/closed và kỳ/asOf.",
        "Endpoint wait unavailable: panel báo unavailable, detail cũ còn đọc được vẫn hiện, không giả 0/stale; journal fail-closed giữ nguyên."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-NEW"
      ],
      "proof": "red-green",
      "given": "Select 18:00, wait Goal 18:10–03:51 và appetite 480 phút",
      "when": "Đọc CLI text và UI detail ở cùng asOf 03:51",
      "then": "Wall 591 phút, wait Goal đã ghi 581 phút, coverage partial; không gọi 10 phút còn lại là giờ làm việc."
    },
    {
      "id": "AC-6",
      "text": "Wait không đổi chính sách appetite",
      "requirementIds": [
        "R-5"
      ],
      "examples": [
        {
          "input": "Cùng Goal và input submit với wait mở, đóng hoặc overlap; Submit tại và vượt ngưỡng đã làm tròn",
          "expected": "Kết quả, attempts, state, event side effects, exit và JSON giống trường hợp baseline không wait; ask ghi blocker và từ chối, stop từ chối không ghi blocker."
        }
      ],
      "boundaries": [
        "Gồm điểm nửa phút và tại/vượt giới hạn theo Math.round và >; không thay test locks hay Human commands."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-NEW"
      ],
      "proof": "red-green",
      "given": "Cùng Goal và input submit với wait mở, đóng hoặc overlap",
      "when": "Submit tại và vượt ngưỡng đã làm tròn",
      "then": "Kết quả, attempts, state, event side effects, exit và JSON giống trường hợp baseline không wait; ask ghi blocker và từ chối, stop từ chối không ghi blocker."
    },
    {
      "id": "AC-7",
      "text": "Reader-first, stream và rollback",
      "requirementIds": [
        "R-6"
      ],
      "examples": [
        {
          "input": "Project cô lập, reader mới và writer mặc định tắt; Kiểm off, opt-in ghi wait, resume cursor v1, tắt writer rollback",
          "expected": "Mặc định không ghi; reader mới đọc history và wait, stream/timeline lộ type mới nhưng schema/envelope/cursor v1 giữ và resume không mất event; reader cũ fail closed với Goal chứa event mới."
        }
      ],
      "boundaries": [
        "Trước event đầu rollback chạy được reader cũ đã kiểm; sau event đầu giữ reader mới, journal và cursor; wait mở vẫn hiện, end bị từ chối tới khi bật lại.",
        "Không xóa event, sửa journal cũ hoặc test lock."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-NEW"
      ],
      "proof": "red-green",
      "given": "Project cô lập, reader mới và writer mặc định tắt",
      "when": "Kiểm off, opt-in ghi wait, resume cursor v1, tắt writer rollback",
      "then": "Mặc định không ghi; reader mới đọc history và wait, stream/timeline lộ type mới nhưng schema/envelope/cursor v1 giữ và resume không mất event; reader cũ fail closed với Goal chứa event mới."
    },
    {
      "id": "AC-8",
      "text": "Giữ comparator và policy trên lịch sử không wait",
      "requirementIds": [
        "R-5"
      ],
      "examples": [
        {
          "input": "Baseline không wait và cùng select/appetite; Submit tại, trên ngưỡng và biên nửa phút",
          "expected": "Math.round và >, attempts, state, events, exit và JSON giữ như baseline; ask/stop giữ side effect cũ."
        }
      ],
      "boundaries": [
        "Không sửa contract hay test lock hiện có."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-KEEP"
      ],
      "proof": "stays-green",
      "given": "Baseline không wait và cùng select/appetite",
      "when": "Submit tại, trên ngưỡng và biên nửa phút",
      "then": "Math.round và >, attempts, state, events, exit và JSON giữ như baseline; ask/stop giữ side effect cũ."
    },
    {
      "id": "AC-9",
      "text": "Giữ show/list JSON và detail cũ trên lịch sử không wait",
      "requirementIds": [
        "R-4",
        "R-6"
      ],
      "examples": [
        {
          "input": "Goal đọc được với history cũ không có wait; Đọc goal show/list JSON, exit code và detail/metrics hiện có",
          "expected": "Output hiện hữu không đổi; timeline cũ và cursor v1 còn đọc được."
        }
      ],
      "boundaries": [
        "Wait event mới được phép xuất hiện trong timeline và stream, không hứa đóng enum."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-KEEP"
      ],
      "proof": "stays-green",
      "given": "Goal đọc được với history cũ không có wait",
      "when": "Đọc goal show/list JSON, exit code và detail/metrics hiện có",
      "then": "Output hiện hữu không đổi; timeline cũ và cursor v1 còn đọc được."
    },
    {
      "id": "AC-10",
      "text": "Checklist rollout operator",
      "requirementIds": [
        "R-6"
      ],
      "examples": [
        {
          "input": "Một project/journal chia sẻ có reader hoặc closed-enum consumer cần thiết chưa tương thích; Operator kiểm kê trước bật writer",
          "expected": "Checklist nêu binary reader và consumer cần thiết, giữ writer off tới khi tất cả sẵn sàng; ghi bằng chứng kiểm kê và rollback theo project."
        }
      ],
      "boundaries": [
        "Không thêm global auto-discovery hay trust boundary."
      ],
      "prohibited": [
        "Không suy dữ liệu thiếu hay thay quyền Human; tuân theo phạm vi và tương thích nêu trong source."
      ],
      "checkIds": [
        "CHK-MANUAL"
      ],
      "proof": "manual",
      "given": "Một project/journal chia sẻ có reader hoặc closed-enum consumer cần thiết chưa tương thích",
      "when": "Operator kiểm kê trước bật writer",
      "then": "Checklist nêu binary reader và consumer cần thiết, giữ writer off tới khi tất cả sẵn sàng; ghi bằng chứng kiểm kê và rollback theo project."
    }
  ],
  "checks": [
    {
      "id": "CHK-NEW",
      "kind": "command",
      "command": "npx vitest run src/e2e/issue-192-wait.acceptance.test.ts",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 600000,
      "env": {}
    },
    {
      "id": "CHK-KEEP",
      "kind": "command",
      "command": "npx vitest run src/e2e/issue-192-preserve.acceptance.test.ts",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 600000,
      "env": {}
    },
    {
      "id": "CHK-MANUAL",
      "kind": "manual",
      "procedure": "Theo checklist rollout cho project/journal cô lập: kiểm kê reader và closed-enum consumers cần thiết, ghi trạng thái tương thích và chứng cứ quyết định giữ writer off hoặc opt-in.",
      "expectedResult": "Còn reader/consumer cần thiết không tương thích thì writer vẫn tắt; chỉ opt-in sau khi tất cả sẵn sàng, có bằng chứng và rollback theo source."
    }
  ],
  "dependencies": [],
  "priority": 1,
  "risk": {
    "level": "high",
    "reason": "Thay đổi replay journal và loại event công khai; lỗi có thể làm Goal không đọc được hoặc ảnh hưởng dữ liệu và policy.",
    "tags": [
      "journal-state",
      "gate-rules"
    ]
  }
}
```
