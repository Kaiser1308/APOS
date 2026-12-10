# GOAL-QA-001: mức bảo đảm

```
GOAL-QA-001  setup v1
  Tiêu chí           5   máy chứng minh 5 · anh xác nhận tay 0
  Test đã khoá       L2 48      sửa sau khoá: 1 (máy tự khoá lại 1, duyệt bớt assert 0)
  Kiểm kê / phạm vi  bật
  Lớp khâu submit    WP-MAIN: L0 tsc (rủi ro) ✓ · L0 eslint ✓ · L0 prettier ✓ · L0 depcruise ✓ · L0 skills ✓ · L1 vitest ✓ · L2 acceptance ✓
  Lớp khâu đóng      L0 tsc ✓ · L0 eslint ✓ · L0 prettier ✓ · L0 depcruise ✓ · L0 skills ✓ · L1 vitest ✓ · L2 acceptance ✓ · L3 flows (rủi ro) ✓ · L3 demo ✓ · L3 package (rủi ro) ✓ · L3 bench ✓
  Rủi ro duyệt       high · Chạm CLI phê duyệt Human và đọc file do dự án cung cấp; bằng chứng sai có thể làm người duyệt hiểu nhầm, nên cần kiểm hồi quy quyền duyệt và biên dữ liệu. · tag human-approval · setup v1
  Rủi ro submit      WP-MAIN: high trên b0632a6 (green) · luật human-approval · tag human-approval · công cụ: apos.L0.tsc
  Rủi ro đóng        GOAL-QA-001: high trên b0632a6 (green) · luật human-approval · tag human-approval · công cụ: apos.L3.flows, apos.L3.package
  Agent duyệt thay   0 chỗ
  Chỉ có mã thoát    apos.L0.tsc, apos.L0.eslint, apos.L0.prettier, apos.L0.depcruise, apos.L0.skills, apos.L3.package
  Giới hạn           xác nhận Human chỉ chống duyệt nhầm, chưa phải ranh giới bảo mật; --by agent:<x> là tự khai; APOS chứng minh code đạt tiêu chí đã duyệt, không chứng minh tiêu chí hay bộ test là đủ (README.md, mục "What the evidence does not prove")
```
