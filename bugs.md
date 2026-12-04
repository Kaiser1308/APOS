# APOS bugs log

Các mục còn mở sau khi đối chiếu origin/main `e85b9cc` (2026-12-04). Chỉ giữ lỗi chưa được chứng minh đã xử lý đầy đủ.

### BUG-7 · Ghi chú review mất ký tự Unicode (đ -> U+FFFD) · severity: minor · round: 2
- **Bước tái hiện:** chạy GOAL-001 (brief tiếng Việt, có `đ/Đ`); reviewer Codex tự gửi review; xem `/api/goals/GOAL-001/story` hoặc event `review-submitted`.
- **Kỳ vọng:** note giữ nguyên chữ Việt hoặc ít nhất ASCII đúng.
- **Thực tế:** `"...Vietnamese diacritic and �/� handling, empty inputs..."`. Trong file event, byte thực là `357 277 275` (EF BF BD = U+FFFD) nên dữ liệu đã hỏng TRƯỚC khi lưu (không phải lỗi hiển thị UI). Nhiều khả năng do reviewer truyền note qua dòng lệnh Windows (PowerShell/cmd code page); evidence `solo-a1.md` của owner thì không bị (0 ký tự U+FFFD). Không đọc src để xác nhận.
- **Bằng chứng:** `C:\Users\thien\.apos\projects\proj-2de8f2b3c662\events\GOAL-001.jsonl` (`od -c`: `a n d  357 277 275 / 357 277 275  h a n d l i n g`).
- **Phân loại:** bug APOS (hoặc tương tác Windows code page với review submit; chưa phân biệt được)
- **Rà soát 2026-12-04:** ghi chép điều tra cũ nói file reviewer commit đã chứa U+FFFD, nhưng chưa có bằng chứng độc lập ở máy này hay kiểm chứng lại trên Windows. Giữ mục này vì chưa chứng minh đã xử lý; Windows hiện được hoãn hỗ trợ trong README.

### BUG-9 · `outcome revise <id>` không nhận lý do/ghi chú, Goal quay về `draft` không kèm thông tin gì · severity: ux · round: 2
- **Bước tái hiện:** `apos outcome revise --help`; `apos outcome revise GOAL-002` (đang `verified`).
- **Kỳ vọng:** Human nói được vì sao cần sửa (README chỉ nói `revise`; `goal revise --file --source` cần JSON mới).
- **Thực tế:** `Usage: apos outcome revise [options] <id>` chỉ có `-h`; in `revise GOAL-002`; `goal list` -> `GOAL-002	draft`. Không có reason, không có hướng dẫn tiếp theo (phải `goal revise` rồi approve lại?). Ngoài ra `apos outcome stop GOAL-001` (đã closed) trả `Goal is terminal` (đúng).
- **Bằng chứng:** terminal output round 2
- **Phân loại:** bug APOS (UX) / doc thiếu
- **Rà soát 2026-12-04:** đã có `--on-behalf` để ghi nhận ủy quyền Human, nhưng `src/cli/commands/outcome.ts` vẫn không có `--reason` riêng cho `revise`, và chưa hướng dẫn bước tiếp sau khi revise. PR #107 bảo vệ test lock, PR #152 thêm `reopen`; hai thay đổi đó chưa giải quyết đầy đủ mục này.

## Ghi chú chưa xác minh

- Worktree owner/reviewer cũ còn tồn tại sau `outcome close`: chưa có bằng chứng đã dọn các worktree lịch sử. APOS v3 không tạo hay quản lý worktree agent nữa (PR #38); không coi đó là bằng chứng các worktree cũ đã được xóa.
