# Handoff Tester độc lập — GOAL-192 v2 dự thảo

Thiết kế được duyệt item 108 e2395; Goal, appetite và select chưa được duyệt. Sau QA lại và Gate A, Lead công bố execution plan, public CLI/HTTP entries, stubPaths, setup v1 và base; chỉ viết test theo Goal/plan đã duyệt, không dùng handoff làm thay thế. Base đề xuất `6438fffab118f5802f4407b15612095a383e2a52`; chưa chạy fixture hay chứng minh test đỏ/xanh.

| AC | Proof | Case phân biệt qua public entry; bằng chứng cần thu |
|---|---|---|
| AC-1 | red-green | Start/end ở hai scope, cả hai reason và resolution; reject từng state/input/guard; base thiếu public wait entry phải đỏ đúng vì hành vi chưa có, không do import/load lỗi. |
| AC-2 | red-green | UUID biết trước; retry cả hai biên sau mất phản hồi/state đổi; race same/different payload, restart log/index; một event, conflict và at đầu. |
| AC-3 | red-green | Hai package, Goal overlap, union/round, open/stop/close/revision/reopen/reselect, package xóa/tạo lại; quan sát số và occurrence qua CLI/HTTP. |
| AC-4 | red-green | Clock lùi từ chối ghi, lịch sử scope lỗi và asOf trước start unknown, valid+invalid, thiếu end, legacy/pre-upgrade, journal thật không đọc được giữ fail-closed. |
| AC-5 | red-green | CLI text và UI panel chung asOf, 591/581, package/open, unavailable giữ detail cũ; public HTTP và browser accessibility theo plan. |
| AC-6 | red-green | Với wait mở/đóng/overlap so policy với fixture không wait: biên nửa phút, bằng/vượt giới hạn, ask/stop, attempts/state/event/exit/JSON. |
| AC-7 | red-green | Writer mặc định off, reader mới, opt-in, cursor resume, type mới, reader cũ, rollback trước/sau event đầu và end disabled; test bằng binary/stream thật trong fixture cô lập. |
| AC-8 | stays-green | Không wait: comparator, nửa phút, bằng/vượt, ask/stop, attempts/state/event/exit/JSON đều xanh trên base và delivery; không dựng assertion giả để đỏ. |
| AC-9 | stays-green | Không wait: show/list JSON, exit, detail/metrics, timeline/cursor đã có đều xanh trên base và delivery; không kiểm type mới trong case này. |
| AC-10 | manual | Operator checklist theo từng project/journal, inventory binary và closed-enum consumers; giữ off khi thiếu tương thích, lưu bằng chứng; không viết auto-discovery. |

CHK-NEW và CHK-KEEP là hai file acceptance riêng dưới `src/e2e/` trong Goal; không sửa lock có sẵn. Chỉ triển khai tests/stubs được plan khai báo, map từng AC/test ID vào tests.json theo report; tách hẳn case red-green và stays-green, test mới phải load được và đỏ đúng assertion/chức năng chưa có, preserved phải xanh base và delivery. AC-5 có bằng chứng UI riêng ở L4 theo trigger `src/ui/**` của setup v1, public HTTP và browser accessible journey; Lead/Tester xác nhận Chrome và layer runner thực tế, không hứa fixture đã chạy hay đã pass. CHK-NEW/KEEP là check command, không thay thế mapping tests.json hoặc báo cáo setup L2/L4.

Dùng project/controller và binary cũ/mới cô lập, không chạm journal thật, không thực thi Human commands tự động; Lead xác định cách seed history hợp lệ qua cửa được phép, time/fault hooks và khả năng cạnh tranh trước khi khóa tests. Báo blocker cho Lead nếu plan không cho public entry hoặc fixture chứng minh đúng, thay vì mock reducer nội bộ. Rollout inventory là manual, còn default-off, reader, stream/cursor và rollback phải có bằng chứng test phân biệt được khóa.
