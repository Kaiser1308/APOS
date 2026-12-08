# GOAL-PERF-001: mức bảo đảm

```
GOAL-PERF-001  setup v1
  Tiêu chí           4   máy chứng minh 4 · anh xác nhận tay 0
  Test đã khoá       L2 29      sửa sau khoá: 2 (máy tự khoá lại 2, duyệt bớt assert 0)
  Kiểm kê / phạm vi  bật
  Lớp khâu submit    WP-MAIN: L0 tsc (rủi ro) ✓ · L0 eslint ✓ · L0 prettier ✓ · L0 depcruise ✓ · L0 skills ✓ · L1 vitest ✓ · L2 acceptance ✓
  Lớp khâu đóng      L0 tsc ✓ · L0 eslint ✓ · L0 prettier ✓ · L0 depcruise ✓ · L0 skills ✓ · L1 vitest ✓ · L2 acceptance ✓ · L3 flows (rủi ro) ✓ · L3 demo ✓ · L3 package (rủi ro) ✓ · L3 bench ✓
  Rủi ro duyệt       normal · No risk proposal; normal is the default · setup v1
  Rủi ro submit      WP-MAIN: high trên 37fa4ae (green) · luật gate-rules, setup-schema · tag gate-rules, setup-schema · công cụ: apos.L0.tsc
  Rủi ro đóng        GOAL-PERF-001: high trên 37fa4ae (green) · luật gate-rules, setup-schema · tag gate-rules, setup-schema · công cụ: apos.L3.flows, apos.L3.package
  Agent duyệt thay   0 chỗ
  Chỉ có mã thoát    apos.L0.tsc, apos.L0.eslint, apos.L0.prettier, apos.L0.depcruise, apos.L0.skills, apos.L3.package
  Giới hạn           xác nhận Human chỉ chống duyệt nhầm, chưa phải ranh giới bảo mật; --by agent:<x> là tự khai; APOS chứng minh code đạt tiêu chí đã duyệt, không chứng minh tiêu chí hay bộ test là đủ (README.md, mục "What the evidence does not prove")
```
