# Goal source brief: APOS #192 — ghi nhận thời gian chờ

Nguồn: thiết kế được duyệt ngày 2026-12-10, lựa chọn “Duyệt, nâng bản đọc trước”, item 108 event e2395; xem docs/design/appetite-wait-accounting.md và https://github.com/Kaiser1308/APOS/issues/192.
Việc duyệt thiết kế không phải Goal approval, appetite approval hay select; Goal cần QA và Gate A riêng.
Base code đề xuất: 6438fffab118f5802f4407b15612095a383e2a52. Không chỉnh journal hiện có hoặc test lock; không tự suy productive hours.

## R-1 — Ghi nhận chờ tường minh
Chỉ ghi start và end do người vận hành xác nhận đối với human-decision hoặc external-grant; scope goal hoặc package tồn tại tại start, không suy từ im lặng, không backdate, ghi by tự khai và note không rỗng; end resolved hoặc cancelled không thay quyết định Human.

## R-2 — Retry và đồng thời
Caller cung cấp UUID wait trước start; retry cùng boundary và payload thành công idempotent giữ timestamp đầu, payload khác xung đột; start và end có identity riêng, ghi và kiểm tra correlation atomically dưới lock, kể cả hai caller cạnh tranh hoặc mất phản hồi.

## R-3 — Khoảng, kỳ và lịch sử
Replay theo journal, tính hợp khoảng Goal hoặc từng package, không cộng package vào Goal; wait mở tính đến asOf, stop/close/revision cắt kỳ, reopen giữ kỳ, select lại kỳ mới; timestamp sai báo unknown, legacy và lịch sử thiếu chỉ báo partial hoặc unknown, không backfill.

## R-4 — Báo cáo CLI và UI
Goal show text và UI detail cho thấy số phút chờ Goal đã ghi, từng package và trạng thái mở, mốc asOf, lời cảnh báo bao phủ thiếu; không wait hiện unknown, không suy thời gian làm việc, giữ hợp đồng JSON snapshot và exit code hiện tại.

## R-5 — Policy appetite
Giữ wall-clock select và phép làm tròn, ngưỡng lớn hơn cùng hành vi ask và stop của appetite, kể cả khi wait mở, đã đóng hay chồng lấn; không đổi attempts, Human commands hoặc test locks.

## R-6 — Nâng cấp và rollback
Phát hành reader hiểu event mới trước, writer mặc định tắt và chỉ bật opt-in sau khi reader và consumer sẵn sàng; events stream v1 giữ envelope, schema và cursor nhưng phơi type mới và UI timeline cũng vậy; binary cũ fail closed, rollback sau ghi giữ reader mới, journal và cursor, không sửa lịch sử.

## Chi tiết chấp nhận sau QA — làm rõ thiết kế đã duyệt

R-1: Start trong kỳ đã select với trạng thái selected, planned, testing, executing, blocked hoặc verified; Goal legacy, draft, approved chưa select, closed, stopped, UUID/reason sai, by hoặc note trống, package không tồn tại, backdate và local guard/filesystem từ chối đều không append. Start goal/package cho cả hai reason hợp lệ; end resolved/cancelled chỉ ghi quan sát. Quyền ghi local hiện hữu, by tự khai không xác thực và không thêm cơ chế role.

R-2: W duy nhất toàn Goal, start/end có ID khác nhau. Dưới lock so payload trước kiểm trạng thái; retry start hoặc end đã ghi cùng payload thành công sau stop hoặc xóa package, giữ at đầu; payload khác conflict. End mới sau stop/close/revision hoặc không có start bị từ chối. Hai caller đồng thời với cùng hoặc khác payload, mất phản hồi và gián đoạn log/index không sinh event trùng; mở lại replay một lần.

R-3: Tính các khoảng [start,end), union milliseconds trong từng kỳ và từng scope rồi làm tròn một lần; lấy một snapshot và một asOf UTC. Package xóa rồi tạo lại cùng ID giữ wait của occurrence gốc, không gán sang occurrence mới. Wait mở 09:10 tới asOf 09:20 là 10 phút; stop lúc 09:15 cắt còn 5 phút, không tạo end giả; close/revision tương tự, verified/reopen giữ kỳ, select lại tạo kỳ mới. Nếu phát hiện đồng hồ lùi thì từ chối ghi mới; khi đọc khoảng lịch sử sai hoặc asOf trước start, tổng scope liên quan unknown, vẫn hiện riêng khoảng hợp lệ và lý do, không clamp. Thiếu end được tính mở chỉ khi lịch sử hợp lệ cho phép; không có wait, legacy hoặc pre-upgrade không suy ra không chờ; không backfill. Xử lý unknown event và journal hỏng vẫn theo fail-closed hiện tại, không vượt qua journal không đọc được.

R-4: CLI text và UI panel cùng kỳ, asOf và số liệu, scope, trạng thái open/closed và cảnh báo partial; nếu endpoint wait không khả dụng thì panel báo unavailable, giữ các phần detail cũ khi chúng còn đọc được, không hiện 0 hoặc số cũ như hiện tại. Nếu chính journal không đọc được, giữ hành vi fail-closed sẵn có. Goal show/list JSON, exit code và detail/metrics hiện có được giữ, trừ timeline lộ event type mới; không suy phần bù là giờ làm việc.

R-5: Tách bằng chứng baseline stays-green của comparator và policy cũ khỏi bằng chứng mới có wait. Với không/có wait mở, đóng, overlap, so cùng input tại ranh giới làm tròn nửa phút và tại/vượt ngưỡng: Math.round và >, ask ghi blocker rồi từ chối, stop từ chối không ghi blocker; so attempts, state, event side effects, exit và JSON.

R-6: Checklist operator cho từng project/journal dùng chung: kiểm toàn bộ binary reader và consumer enum đóng cần thiết trước opt-in; còn reader không tương thích thì giữ writer tắt, không thêm global auto-discovery hay cơ chế trust mới. Kiểm riêng default-off không ghi wait, reader mới đọc journal cũ và mới, stream v1 giữ envelope/schema/cursor và resume không mất event dù lộ type mới; UI timeline cũng lộ type mới. Trước event đầu rollback có thể dùng bản cũ đã kiểm; sau event đầu tắt writer, giữ reader mới, journal và cursor; reader mới hiển thị wait mở, end bị từ chối tới khi bật lại; binary cũ fail closed, không xóa hay sửa journal/test lock.
