# GOAL-QA-001: mức bảo đảm

```
GOAL-QA-001  setup v1
  Tiêu chí           5   máy chứng minh 5 · anh xác nhận tay 0
  Test đã khoá       không có
  Kiểm kê / phạm vi  bật
  Rủi ro duyệt       high · Chạm CLI phê duyệt Human và đọc file do dự án cung cấp; bằng chứng sai có thể làm người duyệt hiểu nhầm, nên cần kiểm hồi quy quyền duyệt và biên dữ liệu. · tag human-approval · setup v1
  Rủi ro submit      WP-MAIN: chưa đánh giá
  Rủi ro đóng        GOAL-QA-001: chưa đánh giá
  Agent duyệt thay   0 chỗ
  Tắt / chưa kiểm    khoá test: tắt (setup không khai tests.paths, hoặc Goal không có tiêu chí cần test)
  Giới hạn           xác nhận Human chỉ chống duyệt nhầm, chưa phải ranh giới bảo mật; --by agent:<x> là tự khai; APOS chứng minh code đạt tiêu chí đã duyệt, không chứng minh tiêu chí hay bộ test là đủ (README.md, mục "What the evidence does not prove")
```
