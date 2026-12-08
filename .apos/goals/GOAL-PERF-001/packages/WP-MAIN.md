# WP-MAIN v1: Giảm lượt thực thi test trùng trong một gate APOS, giữ kết luận và số lần kiểm tra độc lập cần thiết

```json
{
  "id": "WP-MAIN",
  "goalId": "GOAL-PERF-001",
  "goalVersion": 1,
  "version": 1,
  "owner": "lead",
  "outcome": "Giảm lượt thực thi test trùng trong một gate APOS, giữ kết luận và số lần kiểm tra độc lập cần thiết",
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
  "dependencies": [],
  "interfaces": [
    "EXEC-PERF-001@v1"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Trên đường package submit và integration thật, một tool đủ điều kiện có cùng full commit và đầu vào ở inventory và layer gate được chạy một lần cho một mẫu kiểm tra. Cả hai phép kiểm tra xuất verdict riêng từ đúng báo cáo. Nhiều tool trong cùng lớp giữ được provenance theo tool.",
      "goalAcceptanceId": "AC-1",
      "checkIds": [
        "CHECK-DEDUPE"
      ]
    },
    {
      "id": "AC-2",
      "text": "Tạo khác biệt về shell, runtime, cwd, selector, report định dạng, timeout, env, setup hoặc full commit thì không dùng chung. Đầu vào môi trường ngoài không đủ nhận diện dùng đường thực thi độc lập. Một gate mới hoặc phase cuối luôn có bằng chứng mới. Thay đổi log trong lúc chạy vẫn làm từ chối báo cáo cũ.",
      "goalAcceptanceId": "AC-2",
      "checkIds": [
        "CHECK-DEDUPE"
      ]
    },
    {
      "id": "AC-3",
      "text": "Fixture chạy lặp có các mẫu sản xuất độc lập đúng `runs`; maintenance có ít nhất hai kết quả mỗi phía; mẫu 1 xanh mẫu 2 đỏ vẫn `unverifiable`. Missing, skip, đỏ, lỗi load, timeout, mất test id và sửa lock vẫn bị đánh giá đúng ở từng phép; không dùng kết quả chia sẻ để biến thành xanh.",
      "goalAcceptanceId": "AC-3",
      "checkIds": [
        "CHECK-DEDUPE"
      ]
    },
    {
      "id": "AC-4",
      "text": "Ghi nguồn execution chung cho từng phép sử dụng, không xuất env nhạy cảm. Hai cấu hình trước/sau tương đương về plan và verdict trên các ca đã nêu; trace đo giảm ít nhất một lượt thực thi phù hợp, báo số đo wall/process và chuẩn bị trên fixture ghép cặp và suite đại diện.",
      "goalAcceptanceId": "AC-4",
      "checkIds": [
        "CHECK-DEDUPE"
      ]
    }
  ],
  "integration": "Solo: the package is the whole Goal",
  "paths": [
    "src/app/**",
    "src/domain/**",
    "src/store/gate-*.ts",
    "src/e2e/**",
    "benchmark/**"
  ],
  "stubPaths": []
}
```
