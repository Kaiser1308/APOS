# GOAL-HIST-001: mức bảo đảm

```
GOAL-HIST-001  setup v1
  Tiêu chí           10   máy chứng minh 9 · anh xác nhận tay 1
  Test đã khoá       L2 43      sửa sau khoá: 6 (máy tự khoá lại 6, duyệt bớt assert 0)
  Kiểm kê / phạm vi  bật
  Lớp khâu submit    WP-MAIN: L0 tsc (rủi ro) ✓ · L0 eslint ✓ · L0 prettier ✓ · L0 depcruise ✓ · L0 skills ✓ · L1 vitest ✓ · L2 acceptance ✓
  Lớp khâu đóng      L0 tsc ✓ · L0 eslint ✓ · L0 prettier ✓ · L0 depcruise ✓ · L0 skills ✓ · L1 vitest ✓ · L2 acceptance ✓ · L3 flows (rủi ro) ✓ · L3 demo ✓ · L3 package (rủi ro) ✓ · L3 bench ✓
  Rủi ro duyệt       high · Assurance-critical: it changes what every gate accepts, adds journal events and a Human-only authorization; a false green silently loses an earlier Goal's oracle and a false red blocks every later Goal of a project. · tag journal-state, gate-rules, human-approval · setup v1
  Rủi ro submit      WP-MAIN: high trên d58d90b (green) · luật gate-rules, human-approval, journal-state, setup-schema · tag gate-rules, human-approval, journal-state, setup-schema · công cụ: apos.L0.tsc
  Rủi ro đóng        GOAL-HIST-001: high trên d58d90b (green) · luật gate-rules, human-approval, journal-state, setup-schema · tag gate-rules, human-approval, journal-state, setup-schema · công cụ: apos.L3.flows, apos.L3.package
  Agent duyệt thay   0 chỗ
  Chỉ có mã thoát    apos.L0.tsc, apos.L0.eslint, apos.L0.prettier, apos.L0.depcruise, apos.L0.skills, apos.L3.package
  Giới hạn           xác nhận Human chỉ chống duyệt nhầm, chưa phải ranh giới bảo mật; --by agent:<x> là tự khai; APOS chứng minh code đạt tiêu chí đã duyệt, không chứng minh tiêu chí hay bộ test là đủ (README.md, mục "What the evidence does not prove")
```
