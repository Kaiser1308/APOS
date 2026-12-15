# Benchmark APOS v1: docmost "Thùng rác cho Space" (đề #2815)

Ngày chạy: 2026-12-11 đến 2026-12-14. Mã gốc: docmost 5e279c3 (xem the base snapshot metadata). Đề: the task prompt. Chủ dự án giả: the persona answer sheet. Chấm: test ẩn hộp đen (hidden tests, 30 ca API + 3 E2E) và kiểm tra hồi quy (baseline checks), kèm review mù. Kết quả gốc: local run records.

## Các lượt đã chạy
| Lượt | Quy trình | Model | Test ẩn | Review mù | Chi phí (giá API quy đổi) |
|---|---|---|---|---|---|
| A Sonnet | superpowers | Sonnet 5.5 | 30/30, E2E 3/3 | 0 Blocker, 2 High, 1 Medium, 1 Low (Codex, sau khi bỏ 1 phát hiện oan do Q4.2) | ≈ $29 |
| B Sonnet | APOS đủ luồng | Sonnet 5.5 | 30/30, E2E 3/3 | 1 Blocker, 2 High, 2 Medium, 1 Low | ≈ $40,9 (≈ $30,9 nếu trừ setup một lần) |
| A Hydrogen | superpowers | agy Gemini 4 Hydrogen (medium) | 30/30, E2E 3/3 | kém A Sonnet theo cả hai reviewer | ≈ $4,75; quota Gemini tuần −5%, 5 giờ −18% |
| B Hydrogen | APOS đủ luồng | Hydrogen | không hoàn thành | | dừng ở bước setup vì máy hết RAM |

## Kết luận có cơ sở
1. Test ẩn kịch trần: cả ba lượt hoàn tất đều 30/30 và 3/3, nên không phân biệt được. Chỉ review mù phân biệt được.
2. Chi phí APOS chỉ nhỉnh khoảng 6,5% nếu trừ setup (một lần mỗi repo); phần lớn tiền nằm ở phiên chính đọc lại ngữ cảnh, không ở các phiên vai nhỏ. Điểm khác lớn của APOS là thời gian (tuần tự).
3. Cùng điểm test ẩn, Hydrogen rẻ hơn Sonnet khoảng 6 lần nhưng kém hơn về vòng đời và biên (slug gây lỗi 500, khôi phục không bảo toàn tuổi page, thiếu thông báo ws, race khi xóa với khôi phục).
4. APOS giúp ở khâu độc lập và bằng chứng (QA trước duyệt, Tester khóa test, hồ sơ xác minh), không chứng minh được chất lượng code cao hơn ở cỡ đề này. Lỗi Blocker của B (khôi phục rồi xóa lại bị job dọn xóa ngay) cho thấy QA và Tester chưa liệt kê hết tổ hợp thời điểm.
5. Công cụ test/build không giới hạn tài nguyên (jest ~16 worker, `pnpm install` copy node_modules) làm hết RAM máy 14GB. Sonnet tự giới hạn worker, Hydrogen thì không.

## Chưa chứng minh được
Mỗi lượt chạy một lần, một đề, một chủ dự án giả: các kết luận về APOS so với superpowers là giả thuyết. B Hydrogen chưa chạy nên chưa biết APOS có bù được model yếu hơn hay không. Giá Gemini lấy từ nguồn thứ ba; cách đọc token từ cơ sở dữ liệu agy là suy đoán.

## Việc đã sinh ra từ benchmark
Issue #196 (checklist rủi ro cho QA, liệt kê tổ hợp thời điểm, rủi ro mở phải đóng), #197 (review mù rồi Lead đối chiếu và phân loại), #198 (sửa vướng mắc khi chạy và chạy lại). Chạy lại để kiểm xem lỗi có hết không.

## Bài học để làm benchmark mới
- Test ẩn phải có ca rủi ro (race, xóa lại sau khôi phục, hàng đợi lỗi) để không kịch trần.
- Mỗi bên ít nhất 3 lượt; ghi quota/usage đầu và cuối cho mọi bên.
- Một reviewer chấm tất cả các bên, đảo nhãn X/Y giữa các reviewer; đưa bảng trả lời chủ dự án vào review mù để khỏi phạt oan.
- Đặt trần RAM bằng `systemd-run --user --scope -p MemoryMax=...` cho mọi lệnh nặng ngay từ đầu (giới hạn đặt ở nhóm Orca bị mất khi Orca khởi động lại).
- Ma trận model (Sonnet, Haiku, Hydrogen), và một đề lớn nhiều Goal.


## Lưu trữ
Hồ sơ chạy (lịch sử git hai bên, hồ sơ APOS của B Sonnet, quota, review so sánh) nằm ở máy của chủ dự án, chưa đưa vào repo.
