# GOAL-RISK-001 v1: Chọn đúng kiểm thử theo rủi ro và diff của Goal, giảm lượt chạy ngoài phạm vi ảnh hưởng mà giữ bằng chứng bắt buộc

Status: executing

```json
{
  "id": "GOAL-RISK-001",
  "version": 1,
  "outcome": "Chọn đúng kiểm thử theo rủi ro và diff của Goal, giảm lượt chạy ngoài phạm vi ảnh hưởng mà giữ bằng chứng bắt buộc",
  "source": {
    "path": "/home/kaiser/.config/orca/agent-session-attachments/d0f7365e-fd67-43a2-bc41-a24c0987ef8b/risk-based-testing.md",
    "sha256": "962932d7f1d3f961083d46f0516b7da1b2479532a1e406475915340543fa4d6f",
    "capturedAt": "2026-12-07T10:14:35.194Z",
    "origin": "Thiết kế đã duyệt trên item 90 e1931"
  },
  "requirements": [
    {
      "id": "REQ-1",
      "sourceSpan": "§3, §5.2–5.3: phân loại mức và diff",
      "text": "Đánh giá mức rủi ro độc lập với appetite. APOS tự nâng theo diff và giữ yêu cầu đã ghi có hiệu lực qua retry và tích hợp.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-2",
      "sourceSpan": "§4.B, §5.1–5.2: chọn công cụ theo tag",
      "text": "Các rule đã duyệt chọn đúng công cụ theo tác động và khâu. Công cụ bắt buộc thiếu bằng chứng hoặc có verdict không đạt phải chặn.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-3",
      "sourceSpan": "§5.5, §8: các nghĩa vụ và quyết định đã duyệt",
      "text": "Chính sách mức độ bổ sung kiểm tra theo rủi ro, áp dụng sàn mới chỉ do người dùng chọn cho Goal mới. Giữ proof, test lock và kiểm tra bắt buộc tại các gate.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-4",
      "sourceSpan": "§5.4, §7: pin, replay và rollback",
      "text": "Phiên bản setup, commit và kết quả phân loại gắn nhất quán với gate. Goal cũ giữ contract cũ. Writer không hỗ trợ phải từ chối đường policy mới.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-5",
      "sourceSpan": "§5.4 và §9: đọc kết quả và bàn giao",
      "text": "PM/Lead đọc được vì sao công cụ được chọn và cách đề xuất mức qua skill. Báo cáo phân biệt kế hoạch và lệnh đã chạy.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-6",
      "sourceSpan": "§1, §4 và §7: mục tiêu đo được và thử nghiệm",
      "text": "Đo trước/sau trên cùng fixture và suite đại diện. Giảm lượt chạy công cụ không liên quan ở ca có nhiều tool trong cùng lớp, giữ các ca đối chứng đỏ bị chặn.",
      "disposition": "acceptance"
    }
  ],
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
  "acceptance": [
    {
      "id": "AC-1",
      "text": "Với Goal dự kiến nhẹ, diff quyền, rename rời vùng quyền hoặc xóa file quyền nâng mức và thêm tool quyền. Retry thu hẹp không bỏ nghĩa vụ đã ghi trong cùng phiên bản và scope; integrate/close xét ảnh hưởng gộp.",
      "requirementIds": [
        "REQ-1"
      ],
      "examples": [
        {
          "input": "Goal S nộp diff auth đỏ rồi nộp lại diff hẹp trong cùng scope",
          "expected": "Risk không xuống và rule auth vẫn yêu cầu kiểm tra; appetite giữ theo Goal."
        }
      ],
      "boundaries": [
        "Xét path cũ/mới, delete, nhiều part, diff không đọc được và ảnh hưởng chưa phân loại"
      ],
      "prohibited": [],
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-2",
      "text": "Trong setup có auth-scan và data-scan cùng một lớp, diff auth chỉ gọi scanner auth, diff migration chỉ gọi scanner dữ liệu, diff cả hai gọi đủ. Bằng chứng đỏ, thiếu hoặc bị bỏ qua của tool bắt buộc ngăn xác minh và đóng.",
      "requirementIds": [
        "REQ-2"
      ],
      "examples": [
        {
          "input": "Chỉ chạm migration; scanner auth báo lỗi nếu bị chạy, scanner dữ liệu xanh",
          "expected": "Chỉ chạy scanner dữ liệu khi không có nghĩa vụ khác; gate có thể xanh. Đổi scanner dữ liệu sang đỏ hoặc thiếu báo cáo thì gate phải chặn."
        }
      ],
      "boundaries": [],
      "prohibited": [
        "Tool phải chạy được coi là xanh do thiếu cờ hoặc thiếu report"
      ],
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-3",
      "text": "Goal chưa chọn setup mới chạy theo floor đã pin. Với setup mới, proof, test lock, inventory, kind-specific và test chống sửa bằng chứng vẫn có hiệu lực. `floor-reduced` không xóa tool do risk rule hay proof yêu cầu.",
      "requirementIds": [
        "REQ-3"
      ],
      "examples": [],
      "boundaries": [],
      "prohibited": [],
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-4",
      "text": "Setup/Goal cũ đọc và replay được. Writer cũ từ chối đường kích hoạt policy mới. Gate dùng policy từ commit đã pin và kết quả cũ không được ghi đè khi giữa chừng diff, setup hoặc lịch sử làm thay đổi kế hoạch.",
      "requirementIds": [
        "REQ-4"
      ],
      "examples": [],
      "boundaries": [],
      "prohibited": [],
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-5",
      "text": "Bảng bảo đảm giải thích tier, rule, stage và công cụ liên quan. Skill PM/Lead hướng dẫn đề xuất mức, xem lý do và xử lý khi thiếu bằng chứng bắt buộc.",
      "requirementIds": [
        "REQ-5"
      ],
      "examples": [],
      "boundaries": [],
      "prohibited": [],
      "checkIds": [
        "CHECK-RISK"
      ]
    },
    {
      "id": "AC-6",
      "text": "So ít nhất hai lượt ghép cặp trên cùng input. Đối chứng trigger cũ chạy cả hai tool, policy mới chọn đúng tool. Ghi số tool, invocation, median thời gian và kết quả fail/pass; không lấy số đo fixture nhỏ làm ước tính cho mọi repo.",
      "requirementIds": [
        "REQ-6"
      ],
      "examples": [],
      "boundaries": [],
      "prohibited": [],
      "checkIds": [
        "CHECK-RISK"
      ]
    }
  ],
  "checks": [
    {
      "id": "CHECK-RISK",
      "kind": "command",
      "command": "npm test -- src/cli/risk-policy.test.ts src/domain/layer-plan.test.ts src/cli/close-layers.test.ts",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 600000,
      "env": {}
    }
  ],
  "dependencies": [
    "GOAL-BUG-001"
  ],
  "priority": 1,
  "kind": "feature"
}
```
