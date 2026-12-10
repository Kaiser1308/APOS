# Bước 4 — Hiển thị bằng chứng QA trước duyệt Goal

Anh yêu cầu tiếp tục đến hết bước 4 của kế hoạch QA ở item 99. Người duyệt cần biết báo cáo QA trước duyệt có còn khớp Goal đang xem hay không. Cảnh báo chỉ để hỗ trợ quyết định. Các điều kiện duyệt, kiểm tra setup, xác nhận Human và gate vẫn quyết định như trước.

## Tiêu chí

1. Khi thiếu QA trước duyệt cho Goal hiện tại, apos goal approve đưa ra cảnh báo có hướng dẫn tìm hoặc lưu báo cáo. Mọi Goal vốn đủ điều kiện vẫn được duyệt. apos goal show hiện tình trạng tương ứng.
2. Báo cáo đúng mode, Goal ID, phiên bản, dấu vân tay contract và nguồn với kết luận QA hoàn tất được hiện là bằng chứng tự khai. Hiện kết luận thực của báo cáo, kể cả cần làm rõ. Không suy diễn độ độc lập, chất lượng review hay đủ test. Có địa chỉ tương đối và digest để người dùng đối chiếu. CLI công bố digest canonical ngay khi Goal còn draft để người viết báo cáo có thể tạo header khớp.
3. Báo cáo cho phiên bản, contract hoặc nguồn cũ, QA sau build, header sai hoặc review chưa hoàn tất đều không được hiện là hiện hành. Goal show JSON vẫn tạo một tài liệu JSON duy nhất, có trạng thái QA tương ứng với text và giữ nguyên ý nghĩa của exit code trước đây. Báo cáo cũ vẫn có thể đọc bằng tay.
4. QA không thay thế phê duyệt Human hoặc các điều kiện sẵn có. Dù báo cáo đúng, vẫn giữ việc từ chối setup không hợp lệ và các trường hợp vốn không được duyệt. Đọc trạng thái QA và lỗi báo cáo không ghi journal, không nhập findings thành verdict và không làm chạy thêm tool hoặc test.
5. Chỉ đọc dữ liệu báo cáo trong thư mục reviews của Goal. Từ chối symlink hoặc đường dẫn thoát phạm vi, xử lý file không đọc được và giới hạn khối lượng đọc. Không đọc nguồn bên ngoài hay thực thi nội dung báo cáo. Báo cáo không hợp lệ chỉ sinh trạng thái tư vấn, không làm goal show hoặc thao tác duyệt hợp lệ lỗi.

## Cách giao

Goal có pin setup đang được duyệt, Tester riêng và acceptance test khóa đỏ trước khi làm code. Chọn một định dạng header có version, tái sử dụng dữ liệu từ Goal đã parse, không thêm trạng thái vào journal hoặc thay đổi workflow QA sau build. Cập nhật mẫu và hướng dẫn đang có để reviewer tạo được báo cáo khớp. Bước 3b, 5, 6 và phát hành sau bước 4 theo kế hoạch riêng.

# Làm rõ hợp đồng sau QA độc lập

Phạm vi bước này là goal approve và goal show. Điểm báo QA nằm sau kiểm tra điều kiện duyệt đang có, trước yêu cầu xác nhận hoặc ghi kết quả duyệt. Thông tin trên stderr khi approve giữ đầu ra bình thường trên stdout. bug approve và maintenance approve kết hợp giữ cách hoạt động trước đó. Điều kiện cũ gồm cả bắt buộc setup khi áp dụng, opt-out có lý do, xử lý ambiguity và xác nhận Human.

CLI hiển thị đầy đủ contractDigest và sourceDigest trong goal show lúc Goal còn draft, ở cả text và JSON. contractDigest là SHA-256 của UTF-8 JSON của GoalSpec đã parse, bỏ trường source, sắp khóa object theo tên ở mọi cấp và giữ thứ tự mảng. sourceDigest lấy từ source.sha256 APOS đã lưu cho nguồn chuẩn hóa LF. Mẫu hướng dẫn reviewer lấy hai giá trị này từ CLI. Nội dung QA cũ vẫn đọc bằng tay.

Tên được suy ra là .apos/goals/<id>/reviews/qa-pre-<12 ký tự đầu contractDigest>.md. File phải mở đầu bằng comment Markdown một dòng chứa JSON có schemaVersion 1, mode pre-approval, goalId, goalVersion, contractDigest, sourceDigest, disposition. So cả chuỗi digest đầy đủ. ready-to-present và needs-clarification là QA đã hoàn tất nhận xét; trường hợp sau phải hiện đúng nghĩa còn việc cần làm rõ. review-incomplete không phải bằng chứng hiện hành. reportDigest của file hiện hành là SHA-256 của các byte file; path tương đối với root repo.

Status JSON ổn định gồm current, missing, stale, incomplete, invalid. File đúng tên với header hợp lệ và danh tính khác là stale; nếu file đúng tên thiếu nhưng còn file thường tên qa-pre-<12 hex>.md khác phạm vi hiện tại thì cũng stale. Nếu chỉ có báo cáo sau build thì missing. Header sai, sai mode ở tên trước duyệt, file hoặc directory bị lỗi, symlink hay vượt giới hạn trả invalid. File khớp nhưng disposition review-incomplete trả incomplete. Chỉ current trả path, reportDigest và disposition, thiếu thì null. Chọn file đúng tên ưu tiên, không đọc nội dung các báo cáo cũ để đoán file hiện hành.

Đọc file thường tối đa 128 KiB; kiểm thành phần cây .apos/goals/<id>/reviews và file, không theo symlink, không mở đường dẫn do nội dung report cung cấp. Tìm tên báo cáo cũ bằng việc đọc thư mục có giới hạn 256 mục và dừng sớm khi có bằng chứng đủ. Nếu không xác định do giới hạn hoặc lỗi hệ thống, hiện invalid dạng tư vấn. Kiểm trường hợp shell text, file quá cỡ, symlink và unreadable bằng fixture cục bộ, dùng failure có thể lặp lại trên nền hệ điều hành được hỗ trợ. Không chạy test/tool hay viết event QA ở đường đọc.
