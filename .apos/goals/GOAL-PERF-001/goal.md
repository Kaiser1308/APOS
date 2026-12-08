# GOAL-PERF-001 v1: Giảm lượt thực thi test trùng trong một gate APOS, giữ kết luận và số lần kiểm tra độc lập cần thiết

Status: approved

```json
{
  "id": "GOAL-PERF-001",
  "version": 1,
  "outcome": "Giảm lượt thực thi test trùng trong một gate APOS, giữ kết luận và số lần kiểm tra độc lập cần thiết",
  "source": {
    "path": "/home/kaiser/.config/orca/agent-session-attachments/9a5f3ccb-f052-432d-9d1d-29ec9e3e5970/apos-overhead-audit-2026-12-07.md",
    "sha256": "d55e99e1636913a681f1d0dab3670112dc92d25da47fbf368e5d44665bb9f093",
    "capturedAt": "2026-12-07T10:15:54.588Z",
    "origin": "Rà soát overhead item 89 và số đo pilot item 91"
  },
  "requirements": [
    {
      "id": "REQ-1",
      "sourceSpan": "Bảng bằng chứng: Submit chạy Goal check, assurance inventory/lock, rồi layer gate riêng",
      "text": "Trong cùng một gate APOS, hai phép kiểm tra cần cùng báo cáo tool trên cùng ngữ cảnh có thể dùng một lần thực thi do controller chạy.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-2",
      "sourceSpan": "Điều kiện trước mọi cache kết quả; rõ full commit, tool, command, môi trường, parser, và scope",
      "text": "Chỉ dùng chung khi repo xác nhận tool phù hợp và controller thấy đầu vào tương đương; tách các lần gọi khác stage, base, delivery, command, tham số, môi trường, hoặc cấu hình report.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-3",
      "sourceSpan": "Các đối chứng: runs/maintenance và recheck khi có failure mới có mục đích",
      "text": "Giữ số lượt kiểm tra flake và lần recheck độc lập. Mỗi phép đánh giá giữ đúng quy tắc fail, skip, thiếu, unverifiable và bằng chứng test lock.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-4",
      "sourceSpan": "Đo gì trước khi quyết định: ghi thời gian và lý do rerun, có paired trước/sau",
      "text": "Đếm mỗi tiến trình một lần, có id nguồn và lý do dùng chung. Thử ghép cặp trên cùng đầu vào để chứng minh số lời gọi giảm và định lượng thời gian quan sát được.",
      "disposition": "acceptance"
    }
  ],
  "scope": [
    "Các tool test trùng giữa inventory, APOS-LOCKED và layer gate",
    "Dùng chung bằng chứng cấp từng tool với nguồn gốc quan sát được",
    "Đo ghép cặp trên fixture và một suite đại diện"
  ],
  "exclusions": [
    "Dùng lại kết quả qua lần submit, close hoặc merge khác",
    "Tái dùng artifact của agent, so command biến đổi hoặc điều phối lại mọi kiểm tra",
    "Nới sàn test, bỏ kiểm tra ổn định hoặc cache dependency trong thay đổi này"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Trên đường package submit và integration thật, một tool đủ điều kiện có cùng full commit và đầu vào ở inventory và layer gate được chạy một lần cho một mẫu kiểm tra. Cả hai phép kiểm tra xuất verdict riêng từ đúng báo cáo. Nhiều tool trong cùng lớp giữ được provenance theo tool.",
      "requirementIds": [
        "REQ-1"
      ],
      "examples": [],
      "boundaries": [],
      "prohibited": [],
      "checkIds": [
        "CHECK-DEDUPE"
      ]
    },
    {
      "id": "AC-2",
      "text": "Tạo khác biệt về shell, runtime, cwd, selector, report định dạng, timeout, env, setup hoặc full commit thì không dùng chung. Đầu vào môi trường ngoài không đủ nhận diện dùng đường thực thi độc lập. Một gate mới hoặc phase cuối luôn có bằng chứng mới. Thay đổi log trong lúc chạy vẫn làm từ chối báo cáo cũ.",
      "requirementIds": [
        "REQ-2"
      ],
      "examples": [],
      "boundaries": [],
      "prohibited": [],
      "checkIds": [
        "CHECK-DEDUPE"
      ]
    },
    {
      "id": "AC-3",
      "text": "Fixture chạy lặp có các mẫu sản xuất độc lập đúng `runs`; maintenance có ít nhất hai kết quả mỗi phía; mẫu 1 xanh mẫu 2 đỏ vẫn `unverifiable`. Missing, skip, đỏ, lỗi load, timeout, mất test id và sửa lock vẫn bị đánh giá đúng ở từng phép; không dùng kết quả chia sẻ để biến thành xanh.",
      "requirementIds": [
        "REQ-3"
      ],
      "examples": [],
      "boundaries": [],
      "prohibited": [],
      "checkIds": [
        "CHECK-DEDUPE"
      ]
    },
    {
      "id": "AC-4",
      "text": "Ghi nguồn execution chung cho từng phép sử dụng, không xuất env nhạy cảm. Hai cấu hình trước/sau tương đương về plan và verdict trên các ca đã nêu; trace đo giảm ít nhất một lượt thực thi phù hợp, báo số đo wall/process và chuẩn bị trên fixture ghép cặp và suite đại diện.",
      "requirementIds": [
        "REQ-4"
      ],
      "examples": [],
      "boundaries": [],
      "prohibited": [],
      "checkIds": [
        "CHECK-DEDUPE"
      ]
    }
  ],
  "checks": [
    {
      "id": "CHECK-DEDUPE",
      "kind": "command",
      "command": "npm test -- src/app/gate-run-sharing.test.ts src/app/layer-gate.test.ts src/cli/close-layers.test.ts",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 600000,
      "env": {}
    }
  ],
  "dependencies": [
    "GOAL-BUG-001",
    "GOAL-RISK-001"
  ],
  "priority": 2,
  "kind": "feature"
}
```
