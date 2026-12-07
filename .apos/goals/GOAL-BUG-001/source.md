# Lỗi

Không đóng Goal khi bằng chứng của test đã khóa ở gate cuối không đạt

- Cho trước: Một Goal đã verified có test L2 đã khóa, setup được pin không có L2 trong floor close và thực thi trên đúng commit cần đóng.
- Khi: Chạy outcome close với test khóa được báo đỏ, bị bỏ qua, mất ID hoặc không có báo cáo đọc được.
- Thì: APOS chạy và kiểm đủ test đã khóa dù lớp nằm ngoài floor, ghi đúng kết quả trên commit cần đóng, từ chối outcome closed khi bằng chứng thiếu hoặc không đạt; test khóa đạt thì đường đóng hợp lệ vẫn qua.
- Gợi ý tái hiện (nơi lỗi hiện ra): src/cli/close-layers.test.ts
