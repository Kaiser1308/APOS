# WP-MAIN v1: Chọn đúng kiểm thử theo rủi ro và diff của Goal, giảm lượt chạy ngoài phạm vi ảnh hưởng mà giữ bằng chứng bắt buộc

```json
{
  "id": "WP-MAIN",
  "goalId": "GOAL-RISK-001",
  "goalVersion": 1,
  "version": 1,
  "owner": "lead",
  "outcome": "Chọn đúng kiểm thử theo rủi ro và diff của Goal, giảm lượt chạy ngoài phạm vi ảnh hưởng mà giữ bằng chứng bắt buộc",
  "scope": [
    "Mức Nhẹ, Thông thường và Cao theo setup được duyệt",
    "Chọn đúng công cụ đã cấu hình ở từng khâu",
    "Lưu lý do nâng mức và nghĩa vụ còn hiệu lực",
    "Hướng dẫn PM và Lead dùng chính sách mới"
  ],
  "exclusions": [
    "Dùng chung kết quả thực thi thuộc việc giảm chạy trùng riêng",
    "Không đổi CI của repo, cơ chế merge hoặc hệ thống điều phối agent"
  ],
  "dependencies": [],
  "interfaces": [
    "EXEC-RISK-001@v1"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Với Goal dự kiến nhẹ, diff quyền, rename rời vùng quyền hoặc xóa file quyền nâng mức và thêm tool quyền. Retry thu hẹp không bỏ nghĩa vụ đã ghi trong cùng phiên bản và scope; integrate/close xét ảnh hưởng gộp.",
      "goalAcceptanceId": "AC-1",
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-2",
      "text": "Trong setup có auth-scan và data-scan cùng một lớp, diff auth chỉ gọi scanner auth, diff migration chỉ gọi scanner dữ liệu, diff cả hai gọi đủ. Bằng chứng đỏ, thiếu hoặc bị bỏ qua của tool bắt buộc ngăn xác minh và đóng.",
      "goalAcceptanceId": "AC-2",
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-3",
      "text": "Goal chưa chọn setup mới chạy theo floor đã pin. Với setup mới, proof, test lock, inventory, kind-specific và test chống sửa bằng chứng vẫn có hiệu lực. `floor-reduced` không xóa tool do risk rule hay proof yêu cầu.",
      "goalAcceptanceId": "AC-3",
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-4",
      "text": "Setup/Goal cũ đọc và replay được. Writer cũ từ chối đường kích hoạt policy mới. Gate dùng policy từ commit đã pin và kết quả cũ không được ghi đè khi giữa chừng diff, setup hoặc lịch sử làm thay đổi kế hoạch.",
      "goalAcceptanceId": "AC-4",
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-5",
      "text": "Bảng bảo đảm giải thích tier, rule, stage và công cụ liên quan. Skill PM/Lead hướng dẫn đề xuất mức, xem lý do và xử lý khi thiếu bằng chứng bắt buộc.",
      "goalAcceptanceId": "AC-5",
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-6",
      "text": "So ít nhất hai lượt ghép cặp trên cùng input. Đối chứng trigger cũ chạy cả hai tool, policy mới chọn đúng tool. Ghi số tool, invocation, median thời gian và kết quả fail/pass; không lấy số đo fixture nhỏ làm ước tính cho mọi repo.",
      "goalAcceptanceId": "AC-6",
      "checkIds": [
        "CHECK-RISK"
      ]
    }
  ],
  "integration": "Solo: the package is the whole Goal",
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
  ]
}
```
