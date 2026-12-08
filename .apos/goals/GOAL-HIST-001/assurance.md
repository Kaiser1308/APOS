# GOAL-HIST-001: mức bảo đảm

```
GOAL-HIST-001  setup v1
  Tiêu chí           10   máy chứng minh 9 · anh xác nhận tay 1
  Test đã khoá       không có
  Kiểm kê / phạm vi  bật
  Rủi ro duyệt       high · Assurance-critical: it changes what every gate accepts, adds journal events and a Human-only authorization; a false green silently loses an earlier Goal's oracle and a false red blocks every later Goal of a project. · tag journal-state, gate-rules, human-approval · setup v1
  Rủi ro submit      WP-MAIN: chưa đánh giá
  Rủi ro đóng        GOAL-HIST-001: chưa đánh giá
  Agent duyệt thay   0 chỗ
  Tắt / chưa kiểm    khoá test: tắt (setup không khai tests.paths, hoặc Goal không có tiêu chí cần test)
  Giới hạn           xác nhận Human chỉ chống duyệt nhầm, chưa phải ranh giới bảo mật; --by agent:<x> là tự khai; APOS chứng minh code đạt tiêu chí đã duyệt, không chứng minh tiêu chí hay bộ test là đủ (README.md, mục "What the evidence does not prove")
```
