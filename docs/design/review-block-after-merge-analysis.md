# #98: review-block sau authorization/merge và rollout marker phiên bản

**Trạng thái: phân tích để review, chưa đổi hành vi, chưa commit.** Nền: main `1351bbf` (#133). Bằng chứng là đọc mã có dẫn dòng và hai probe nhẹ chạy trên cây này (không full check, không Human APOS thật). Probe lưu ngoài repo: `review-block-merge.probe.test.ts`, `review-block-auth.probe.test.ts` trong scratchpad của worker.

## 1. Hiện trạng đã kiểm chứng

`review-blocked` là đường đưa Goal `verified` về `executing` duy nhất đang có (`src/domain/review-tests.ts:62–113`): giữ test lock, tăng `attempts`, xoá `gate`, `verifiedCommit`, `closeGate`, `integration`, nhưng **giữ nguyên `mergeAuthorization` và `merge`**. Service (`src/app/review-block.ts:95–99`), transition và journal (`src/store/journal.ts` validateEvent) đều không kiểm authorization/merge.

| Trường hợp (probe thật) | Sau review-block | Sau sửa + nộp lại green | Kết cục |
| --- | --- | --- | --- |
| Chưa authorization | executing | verified commit mới, close bình thường | Đúng thiết kế |
| Authorization, chưa merge | executing, auth còn | `authorize` lại bị từ chối (đã có auth); `merge` commit mới bị từ chối (auth ghi commit cũ); `merge` commit cũ bị từ chối (không còn là commit đã gate); close không `--merge-to` bị từ chối (auth chưa dùng); `outcome revise` bị chặn vì lock | **Kẹt vĩnh viễn**, Git đích không đổi |
| Merge thất bại trước Git (sai nhánh) | như trên | như trên | Kẹt vĩnh viễn, Git đích không đổi |
| Merge thành công đã ghi | executing, merge + auth còn | close không `--merge-to` chạy post-merge trên **merge cũ**: `APOS-REVIEW` đỏ (merge cũ không chứa review test) | Không đóng nhầm, nhưng kẹt; fix không vào đích |
| Merge thành công + `review-overridden` | như trên | `APOS-REVIEW` pass do override, post-merge khác chạy trên code cũ đã qua gate | Đóng với merge cũ, nhất quán với quyết định override |
| Git đã merge nhưng append `merge-completed` lỗi (fixture `reopen-risk.scratch.test.ts`) | executing, auth còn, Git đích đã có commit cũ không được ghi | như hàng 2 | Kẹt, journal lệch Git; chưa probe chuỗi đầy đủ |

Kết luận: hiện tại **fail-closed nhưng có thể khoá Goal vĩnh viễn** sau authorization; chưa thấy đường đóng nhầm ngoài override (mà override là quyết định có thẩm quyền). Replay: mọi phương án dưới đây chỉ thêm kiểm tra lúc append hoặc event mới; event `review-blocked` cũ phải replay như cũ.

## 2. So sánh phương án

**A. Chặn review-block khi đã có authorization/merge** (guard append-time trong journal + precheck service).
- Lợi: hết kẹt do reopen; nhỏ, replay không đổi.
- Hại: finding **không được ghi thành reviewTests** → không vào `APOS-REVIEW` post-merge. Trường hợp chỉ có authorization: close `--merge-to` sẽ merge đúng commit reviewer vừa chứng minh lỗi, post-merge không biết review → **có thể đóng nhầm**. Chỉ ghi `review-submitted`/note là advisory, không chặn gì.
- Đánh giá: **không an toàn khi đứng một mình**. Loại.

**B. Ghi finding nhưng không reopen; chặn merge/close tới khi xử lý** (event mới, ví dụ `review-held`, hoặc cờ chỉ cho event mới).
- Hành vi: Goal giữ `verified`; finding vào `reviewTests` (vào `APOS-REVIEW`). Thêm guard dưới journal lock: `merge-completed`/`MergeService.merge` và `outcome-accepted` bị từ chối khi còn finding chưa được override trên commit sắp merge/đóng. Merge đã ghi: post-merge `APOS-REVIEW` đỏ như hiện nay.
- Lợi: không mất finding, không merge code đã biết lỗi, không đóng nhầm; thoát bằng `review-overridden` (đường có sẵn).
- Hại: vẫn **không có đường sửa code** khi Human không override → kẹt có chủ đích, cần reopen thật (C) mới thoát. Cần schema event mới → binary cũ bỏ qua event này (mục 3) và có thể merge/close.
- Không đổi nghĩa replay của `review-blocked` cũ.

**C. Reopen có merge mới.**
- Cần quyết định thẩm quyền (P5 chưa chốt): Human huỷ authorization chưa dùng (event `merge-authorization-withdrawn`), hoặc với merge đã ghi: chấp nhận commit cũ đã nằm ở đích và cho **authorization thứ hai** cho commit sửa.
- Schema: `merge` thành lịch sử; close yêu cầu post-merge xanh trên **merge mới nhất chứa verifiedCommit**; `APOS-REVIEW` chạy trên merge đó; quyền `once` gắn từng authorization.
- Hại: thay hợp đồng merge/close, nhiều đường recovery (Git đã merge nhưng journal chưa ghi, crash), cần marker phiên bản vì binary cũ hiểu sai `merge` đơn.
- Đây là lát lớn, phụ thuộc chính sách và rollout.

**Khuyến nghị:** không sửa đơn lẻ A. Nếu cần hành vi sớm, B là ranh giới an toàn nhất (giữ finding, không đóng nhầm) nhưng chỉ đúng khi mọi writer cùng phiên bản (mục 3). C chỉ sau khi Human/Lead chốt thẩm quyền huỷ/tái cấp authorization.

Kiểm tra cần có cho B/C: trước/sau authorization; merge thành công; merge thất bại trước Git; Git merge xong nhưng append lỗi; override trước/sau merge; close/recovery mọi tổ hợp cờ (`--merge-to` đúng/sai nhánh, `--json`); replay log cũ chứa `review-blocked` sau authorization; hai writer (review-block và close song song, cả hai thứ tự).

## 3. Marker/version rollout và binary cũ thực tế

Sự thật từ repo:
- Không có bản phát hành đóng gói: `package.json` là `0.1.0`, không có tag release APOS; README cài bằng `npm run build && npm link` từ source. "Binary cũ" là **bản build từ bất kỳ commit nào** đang được link trên máy.
- Build trước `84654da` (2026-11-14): event type lạ làm `applyEvent` trả `undefined`, rebuild index của project lỗi → build đó **ngừng chạy** trên project (dừng do lỗi, không phải guard có chủ đích).
- Build từ `84654da` trở đi: event lạ **bị bỏ qua khi replay** (`src/domain/transitions.ts:921–924`). Validate lúc append của build cũ chạy trên state cũ của nó, nên có thể ghi `outcome-accepted`, `merge-*` theo trạng thái nó tưởng. Digest lịch sử (#116/#117/#133) không giúp: build cũ cũng tính digest trên mọi event id kể cả event lạ.

Hệ quả: **không thể buộc build đã phát hành tôn trọng một marker trong log** (event mới hay trường mới) vì chúng không có mã đọc marker. Mọi guard in-band chỉ bảo vệ build từ phiên bản có guard trở đi.

Cơ chế duy nhất đã có trong mã ngăn được build cũ: **đổi thư mục controller home**. `controllerHome` dùng tên `v2-…` và từ chối khi thấy thư mục kiểu cũ (`src/store/event-log.ts:21–48`). Nếu chuyển state sang `v3-…`, build cũ tính đường `v2-…`, không thấy Goal nào nên `outcome close`/`merge` thất bại (Goal not found); nếu nó tạo lại thư mục `v2-…`, build mới có thể phát hiện và từ chối như hiện làm với thư mục cũ. Giá: bước migration thủ công cho cả project, build cũ vẫn có thể thao tác Git trực tiếp.

Đề xuất ranh giới hỗ trợ:
1. Phiên bản N (bản đầu có reopen/B/C) tự mang **kiểm tra năng lực bắt buộc**: một bản ghi project-level liệt kê capability; mọi lệnh ghi của build ≥ N từ chối nếu thấy capability mình không biết. Bảo vệ rollback về build ≥ N và build tương lai, **không** bảo vệ build < N.
2. Với build < N: bắt buộc quy trình vận hành (dừng mọi process APOS, build lại, `npm link`) và, nếu cần bảo đảm kỹ thuật, kèm bump controller home `v3-…` có phát hiện thư mục `v2-…` được tạo lại.
3. Ngoài phạm vi, ghi rõ: Git thao tác ngoài APOS, ghi thẳng store/log, crash giữa Git merge và append, Goal khác, setup project.

Kiểm chứng đề xuất (nặng, chưa chạy): build `dist` từ một commit cũ ≥ `84654da` trong worktree tách, chạy CLI đó trên log có event mới để ghi lại hành vi thực (bỏ qua và vẫn ghi được); sau bump home, chứng minh build cũ không thấy Goal; test hai process khác PID cho review-block/close; crash giữa Git merge và append.

## 4. Lát an toàn độc lập

Không có lát **đổi hành vi** nào an toàn độc lập: A làm mất finding; B và C cần schema mới và chỉ đúng khi có ranh giới phiên bản. Lát không đổi hành vi có thể làm ngay: biến hai probe thành **test đặc tả** ghim hiện trạng (reopen sau merge không đóng được nếu không override; reopen sau authorization khoá merge và Git đích không đổi), để mọi thay đổi sau phải cố ý cập nhật chúng. Test này xanh trên main, không có pha đỏ vì không sửa mã; cần full check theo AGENTS trước khi commit.

## 5. Phương án B chi tiết: giữ finding sau authorization/merge (containment)

**Phạm vi:** chỉ ngăn mất finding và ngăn merge/đóng commit đã biết lỗi khi review đến sau authorization/merge. Không giải quyết reopen/C, không đổi quyền Human (outcome, authorization, override giữ nguyên). Goal có thể vẫn kẹt cho đến khi Human override hoặc có C.

### 5.1 Có dùng event hiện hữu được không? Không.

- Chỉ `review-blocked` đưa finding vào `state.reviewTests` (nơi duy nhất `APOS-REVIEW` và exception `review-overridden` đọc: `src/app/post-merge-review.ts:25`, `src/app/exceptions.ts:58–64`), và reducer của nó luôn reopen. Đổi reducer theo điều kiện (khi có authorization/merge thì không reopen) **đổi nghĩa replay** của log cũ đã có `review-blocked` sau authorization (hiện được phép), nên loại.
- `review-submitted` (advisory), `finding-recorded`, `decision-logged` không vào `reviewTests`. Muốn chúng chặn merge/close phải cho guard mới diễn giải event cũ theo nghĩa mới: áp lên mọi event lịch sử cùng loại (ví dụ `finding-recorded` kind `defer` có sẵn trên Goal verified) và chặn flow hợp lệ hiện nay. Về tương thích, binary cũ cũng bỏ qua tác dụng đó giống như với event mới. Không có lợi, chỉ thêm mơ hồ.
- Kết luận: cần **event mới** (tạm gọi `review-held`) cùng schema `ReviewTestLock` của `review-blocked`, reducer chỉ append vào `reviewTests` và không đổi status, attempts, gate hay authorization/merge.

### 5.2 Hợp đồng đề xuất (writer mới)

1. **Ghi finding:** `ReviewBlockService.block` khi Goal `verified` và có `mergeAuthorization` hoặc `merge` thì ghi `review-held` thay cho `review-blocked`. Event mang `expectedGoalEventsDigest` chụp trước khi chạy review test (cùng pattern #116/#117/#133). Journal validate dưới lock: digest khớp; Goal vẫn verified; vẫn có authorization hoặc merge; `deliveryCommit` bằng `verifiedCommit` (gói Solo) hoặc commit integration. Nếu authorization/merge biến mất hoặc Goal reopen trong lúc chạy thì digest lệch: từ chối, chạy lại. Khi không có authorization/merge, giữ nguyên `review-blocked` như hôm nay.
2. **Trước merge (best effort):** `MergeService.merge` từ chối *bắt đầu* merge Git khi có `review-held` chưa override trên commit nguồn. **Ngoại lệ bắt buộc:** nếu commit nguồn đã là ancestor của nhánh đích (Git đã merge nhưng journal chưa ghi) thì vẫn ghi `merge-completed`. Không bao giờ từ chối ghi một sự thật Git đã xảy ra. Journal **không** từ chối `merge-completed` vì held review: merge Git xảy ra trước append (`src/app/merge.ts:65–90`), từ chối lúc append chỉ làm journal lệch Git. Lock journal không reentrant (`src/store/project-history.ts:53`), nên muốn gộp Git merge và append trong một lock thì cần API mới, ngoài phạm vi B.
3. **Close:** không cần guard mới cho đóng. Khi có authorization chưa merge, `outcome-accepted` đã bị journal từ chối. Khi có merge, `outcome-accepted` cần post-merge xanh trên merge commit (`src/store/journal.ts` validateEvent), và post-merge `APOS-REVIEW` đọc mọi `reviewTests` chưa override. **Cần sửa:** `postMergeReviewChecks` hiện đọc nội dung review test tại `verified` và ném `InvariantError` nếu thiếu (`src/app/post-merge-review.ts:36–44`). Với held review, verified commit không chứa test review (không có reopen để merge vào), nên phải trả `fail` rõ ràng thay vì lỗi.
4. **Override:** giữ `review-overridden` hiện có. Ref `<package>:<review commit>` tìm trong `reviewTests` nên tự áp cho held review. Override là thẩm quyền đã có, không mới.
5. **Replay:** log cũ không có `review-held` nên state không đổi. Log mới replay bằng writer mới thì finding hiện diện.

### 5.3 Ma trận ca

| Ca | Kết quả với B |
| --- | --- |
| Review trước authorization | `review-blocked` như cũ: reopen, giữ lock |
| Review sau authorization, chưa merge | `review-held`; merge bị từ chối trước Git; close bị từ chối (auth chưa dùng). Kẹt có chủ đích; thoát bằng override (rồi merge commit cũ) hoặc chờ C |
| Held ghi trong lúc merge đang chạy (đua) | Precheck đã qua, Git merge, `merge-completed` được ghi; post-merge `APOS-REVIEW` đỏ nên không đóng |
| Git đã merge, append `merge-completed` lỗi, rồi held | Chạy lại merge: nguồn đã là ancestor nên ghi sự thật; post-merge đỏ nên không đóng |
| Merge đã ghi, rồi review | `review-held`; post-merge đỏ (test review không có ở verified hay merge) nên không đóng; override thì đóng với merge cũ |
| Hai writer: review chạy, writer khác reopen/merge/close | Digest lệch, `review-held` bị từ chối, không ghi gì, chạy lại theo state mới |

### 5.4 Điều kiện writer và rollout

- Chỉ an toàn khi **mọi** writer của project hỗ trợ `review-held`. Build ≥ `84654da` nhưng < N bỏ qua event này khi replay: state của chúng thiếu finding, post-merge của chúng không có `APOS-REVIEW` cho finding, nên **có thể merge rồi đóng**. Build < `84654da` lỗi khi rebuild index. Không thể ép build đã có tôn trọng marker in-band (mục 3).
- Rollout: (1) phát hành N gồm kiểm tra capability bắt buộc trước mọi lệnh ghi, cùng `review-held` và guard trên. (2) Dừng mọi process APOS, build lại, `npm link` trên mọi máy dùng project. (3) Chỉ sau đó ghi capability `review-held` cho project; từ đây build ≥ N thiếu capability sẽ từ chối ghi. (4) Nếu cần bảo đảm kỹ thuật với build < N: bump controller home `v3-…` và phát hiện `v2-…` được tạo lại. (5) Ngoài phạm vi: Git ngoài APOS, ghi thẳng store/log, crash giữa Git merge và append (B chỉ bảo đảm lần chạy lại ghi được sự thật Git).

### 5.5 Test đỏ–xanh cần có trước khi triển khai

- Đỏ trên main hiện nay (đã có probe chứng minh hành vi hiện tại): review sau authorization phải giữ Goal `verified` và ghi finding (hiện reopen); merge commit có held review phải bị từ chối trước Git (hiện không có held).
- Post-merge với held review trả `APOS-REVIEW fail`, không ném `InvariantError`. Override thì post-merge xanh và đóng được.
- Nguồn đã là ancestor của đích nhưng journal chưa ghi: rerun ghi `merge-completed` dù có held review.
- Hai `ProjectJournal` và một child process PID khác: review chạy, writer khác merge/close/reopen, kết quả `review-held` bị từ chối. Cả hai thứ tự held/merge: precheck và đua đều không dẫn tới đóng.
- Replay log cũ có `review-blocked` sau authorization cho cùng state như trước; log mới có `review-held` replay đúng; build cũ (worktree tách từ commit ≥ `84654da`) đọc log mới bỏ qua event (ghi lại làm bằng chứng giới hạn, không phải bảo đảm).
- JSON/exit của `lead review --block`, `outcome close --merge-to` theo hợp đồng hiện hữu.

### 5.6 Quyết định

Chưa triển khai: hợp đồng compat (capability bắt buộc, quy trình dừng/rebuild, tùy chọn bump home) chưa được chốt, và B thiếu nó thì build cũ có thể mất finding. Cần Lead/Human chốt (a) chấp nhận ranh giới "mọi writer ≥ N", (b) tên/schema event và capability, (c) B là containment: Goal có held review chỉ thoát bằng override cho tới khi có C.

## 6. Lát nền: writer mới từ chối ghi khi gặp event không biết (đã thử TDD, chưa commit)

- **Khảo sát đường ghi/đọc:** mọi append Goal đi qua `ProjectJournal.appendLocked` hoặc `appendWithSource` dưới journal lock, sau `rebuildIndex()` đọc lại log từ đĩa, nên event do process/build khác ghi luôn được thấy trước khi ghi. `publish` (documents-published) chỉ chạy bên trong `appendLocked`. `importLegacy` ghi thẳng log từ file v1 trong repo. Đường đọc (rebuild, `goal show`, UI readonly) không đổi.
- **Lịch sử:** quét mọi `newEvent`/`createEvent` trong toàn bộ lịch sử git (539 commit): 41 type đã từng được ghi đều nằm trong `GOAL_EVENT_TYPES` hoặc `LEGACY_EVENT_NAMES`. Các tên khác xuất hiện trong lịch sử là request kind hoặc format (`lead-wake`, `apos-json`…), không phải event. Vì vậy không có event lịch sử hợp lệ nào bị coi là "không biết" (dựa trên mã nguồn trong repo; client ngoài ghi thẳng log nằm ngoài bảo đảm).
- **Project log** đã fail-closed: `applyProjectEvent` ném lỗi với type lạ cả khi đọc lẫn ghi (`src/domain/setup-history.ts:72–74`). Một marker project-level sẽ chặn mọi build có project log ở các lệnh cần setup, nhưng cũng làm hỏng đọc setup. Đây chỉ là quan sát, không đề xuất dựa vào.
- **Thay đổi thử:** `refuseUnknownHistory(goalId)` trong `src/store/journal.ts`, gọi sau kiểm tra idempotent ở cả hai đường append. Event có type không phải v3 và không phải legacy thì `UserError` "a newer APOS wrote them. Upgrade APOS…". Không đổi replay hay reducer, không ghi gì khi từ chối. Phạm vi theo từng Goal: Goal khác vẫn ghi được.
- **Test** `src/store/journal-unknown-events.test.ts`:
  - event lạ do một `EventLog` khác ghi khi journal đang mở thì ghi bị từ chối, state và đọc giữ nguyên, mở lại vẫn từ chối (đỏ trước sửa, xanh sau);
  - retry event đã ghi vẫn idempotent;
  - log có type legacy thì vẫn theo luật legacy read-only, không nhận nhầm là lạ.
  - Focused 5 file, 54 pass.
- **Giới hạn:** chỉ bảo vệ build có thay đổi này trở đi. Build từ `84654da` đến trước vẫn âm thầm bỏ qua; build trước `84654da` lỗi rebuild. Không có cửa sổ crash mới (chỉ đọc dưới lock). Rollback về build này sau khi build mới hơn ghi event thì từ chối ghi, đọc được. Đa process: dựa vào lock và rebuild từ log, chưa có test child-process PID khác. Fixture nghiên cứu untracked `src/app/reopen-risk.scratch.test.ts` (ca "old replay … still accepts a known write") ghi lại hành vi cũ nên sẽ đỏ với thay đổi này. File đó được giữ nguyên.

## 7. Đọc Goal có event lạ: từ chối đọc theo Goal hay đánh dấu partial

**Bằng chứng (probe trên main 55ebe61, lưu ngoài repo `unknown-read.probe.test.ts`):** Goal `verified`, rồi build mới ghi một event lạ (giả lập reopen):
- `ProjectJournal.getGoal` → `verified`; `ReadOnlyJournal` → `verified`, `failures` rỗng;
- `buildHumanInbox` → item `awaiting-outcome` (mời Human đóng một Goal có thể đã reopen);
- UI `buildSnapshot` → `verified`, không `integrityError`.

Khi build mới ghi thêm một event đã biết chỉ hợp lệ sau event của nó (`package-submitted`):
- `ProjectJournal.open` ném lỗi (cả project không mở được);
- `ReadOnlyJournal` cô lập đúng Goal đó vào `failures`, các Goal khác vẫn đọc được, UI hiện `integrityError` (thông điệp là lỗi transition, chưa nói rõ "APOS mới hơn").

Hiện trạng: Goal không terminal **đã** hiển thị trạng thái cũ như hiện tại từ `84654da`. Lát terminal-replay chưa commit sẽ mở rộng điều đó sang closed/stopped, nên không ship.

**Bề mặt đọc state:**
- CLI `goal show`/`list` (text và JSON);
- `jsonResult` (mọi JSON có `verdict`, `assuranceLimitations`; exit qua `exitFor`);
- inbox (text/`--json`/`--wait`, đọc qua `ReadOnlyJournal`);
- UI read model/server (`ReadOnlyJournal`, có sẵn `integrityError` và HTTP 409 cho Goal lỗi);
- assurance report và tài liệu milestone (chỉ ghi khi append, đã bị chặn);
- `apos events` (phát event thô, không suy trạng thái);
- lệnh ghi và Git merge (đã bị `refuseUnknownHistory`/`assertWritable` chặn).

**A. Từ chối đọc theo Goal (fail-closed, khuyến nghị).** Goal có event không phải v3/legacy được coi như Goal không tải được ở cả hai reader.
- `ReadOnlyJournal`: ghi vào `failures` với thông điệp "events from a newer APOS (types…): upgrade APOS to read this Goal"; UI, inbox và `--wait` dùng cơ chế sẵn có: Goal hiện `integrityError`, không vào inbox, Goal khác không ảnh hưởng.
- `ProjectJournal`: `rebuildIndex` cô lập theo Goal (Goal lỗi không vào index, ghi lý do); `getGoal`/`events` cho Goal đó ném `UserError` cùng thông điệp, thay vì trả `undefined` ("not found" sai); `listGoals` bỏ Goal đó, và `goal list` in thêm dòng "unreadable: …".
- Cô lập theo Goal cũng gỡ việc **một Goal hỏng làm sập cả project** trong CLI, như `ReadOnlyJournal` đã làm.
- Lệnh `--json` cho Goal đó ném `UserError` như các lỗi đầu vào khác (hợp đồng hiện có, exit 1). Nếu muốn JSON có cấu trúc thì cần quyết định riêng.
- Ưu: một điểm kiểm, không khẳng định trạng thái hay gate nào từ log thiếu nghĩa, không đổi schema JSON, legacy không đổi (type legacy là đã biết), log hợp lệ không đổi (mọi type lịch sử đều đã biết).
- Nhược: build cũ không thấy gì của Goal đó cho tới khi nâng cấp. Ranh giới vẫn chỉ ở build có thay đổi này.

**B. Partial marker propagate mọi nơi.** Reducer ghi `unknownEvents` vào state; mọi bề mặt phải kiểm: text "partial", JSON `verdict: unverifiable` + `assuranceLimitations`, inbox loại item suy từ trạng thái, UI banner, assurance header.
- Ưu: vẫn xem được phần đã biết.
- Nhược: mỗi consumer quên kiểm là trình bày state cũ như hiện tại; trạng thái suy ra (inbox `awaiting-outcome`, verdict từ gate cũ) vẫn có thể gợi hành động sai; không giải quyết event đã biết phụ thuộc event lạ (vẫn ném); thêm field vào state/JSON phải giữ tương thích và test từng bề mặt.

**Khuyến nghị:** A, gồm cả cô lập lỗi replay theo Goal trong `ProjectJournal`; bỏ lát terminal-replay hiện tại (A làm nó thừa: Goal terminal có event lạ cũng thành "unreadable" một cách trung thực).

**Test cần có cho A** (fixture event lạ giả lập reopen, và event đã biết phụ thuộc):
- CLI `goal show`/`list` text và JSON;
- `ProjectJournal.open` không ném, Goal khác đọc và ghi được;
- `getGoal`/`events` ném thông điệp rõ;
- `ReadOnlyJournal`: `failures`, inbox không có item, UI `integrityError` và server 409;
- Goal terminal và không terminal; legacy không bị coi là lạ;
- `assertWritable`/ghi vẫn từ chối;
- replay log hợp lệ không đổi.

**Không giải quyết:** build trước thay đổi vẫn hiển thị trạng thái cũ (hoặc sập cả project), TOCTOU merge, client ghi thẳng log, reopen thật.

## 8. Reopen Solo hẹp sau #136/#137: điều đã có, điều còn thiếu

**Đã có trên main 70823ed (bằng test):**
- Mọi kết quả dài (package gate, close gate, test lock) so lịch sử Goal dưới journal lock: điều kiện "epoch" cho reopen.
- `outcome-accepted` kiểm lại close-stage.
- Build từ #137 coi Goal có event không biết là unreadable theo Goal (không hiển thị hay ghi state cũ, không làm sập Goal khác), đọc refresh dưới lock, import legacy fail-closed.
- `src/app/reopen-continuity.test.ts` (chưa commit) ghim đường reopen duy nhất hiện có (review chặn Goal verified):
  - giữ nguyên test lock, appetite, pending; attempts +1;
  - close-stage report tính trước reopen bị từ chối;
  - sau reopen, revision yếu hơn vẫn chờ exception;
  - sau authorization, reopen bằng review để Goal không merge được fix (fail-closed, đúng hiện trạng mục 1).

**Phân định quyền (theo quy tắc đã chốt, không đổi):**
- Reopen sau close-stage đỏ là quyết định outcome của Human (`assertHuman`/`--on-behalf` như `outcome close`).
- Sửa HOW trong WHAT là của Lead.
- Đổi WHAT (acceptance/criterion) cần Human duyệt candidate; P3–P4 chưa chốt nên chưa triển khai.
- Agent không được tự chạy lệnh Human; lock không bao giờ gỡ để vượt gate.

**Lát reopen B (đề xuất, chưa triển khai):**
- Event mới `execution-reopened`: Human, Solo, verified, có lock, close-stage trên verifiedCommit không green, không pending/authorization/merge; mang `expectedGoalEventsDigest`.
- Reducer: về `executing`, giữ lock/appetite/attempts/spec/proposal, xóa gate/verifiedCommit/closeGate.
- Journal: kiểm điều kiện và digest dưới lock.
- CLI: `apos outcome reopen <id> --reason` (Human).

**Còn thiếu để phát event mới an toàn:**
- Build từ #137: gặp `execution-reopened` thì coi Goal unreadable (fail-closed, đã có).
- Build từ `84654da` đến trước #136: vẫn bỏ qua event và có thể đóng Goal đã reopen.
- Build trước `84654da`: lỗi rebuild.
- Cần Lead/Human chốt ranh giới "mọi writer ≥ #137" kèm quy trình dừng/rebuild (README "Mixed APOS versions"), hoặc kênh fence kỹ thuật (bump controller home `v3-`).
- Chưa có quyết định này thì không phát event.

**Sau authorization/merge:** giữ kết luận mục 2–5 (B containment hoặc C cần chốt thẩm quyền P5); reopen B từ chối khi có authorization/merge.

## 9. Fence bằng controller home v3: bằng chứng đo (chưa triển khai)

**Phạm vi thật của build cũ (git):**
- Khóa dự án `withLock` có từ `34368ca` (2026-11-08).
- Home `v2-` có từ #103 `8491557` (2026-11-29). Build `84654da`..trước #103 dùng đường home cũ, không thấy home v2; build v2 đã từ chối khi thấy home cũ.
- Phơi nhiễm còn lại: build #103..trước #136 (đọc home v2, bỏ qua event lạ).

**Đo trên binary thật**: cũ `1351bbf`, mới `70823ed`, fixture cô lập trong scratchpad, Linux, không đụng dữ liệu thật; script `setup.sh`, `exp.sh`, `x4.mjs`.

| Ca | Kết quả đo |
| --- | --- |
| X1: khóa v2 do process sống giữ | Binary cũ `goal list`/`goal show` chờ 15 s rồi lỗi "APOS lock is busy" (journal mở = rebuild dưới khóa); không đọc, không ghi |
| X2: process cũ đang chờ khóa, rename v2→v3, nhả khóa ở v3 | Process cũ lỗi `ENOENT mkdir …/.apos.lock` sau ~2 s; không tạo lại v2, không ghi |
| X3: binary cũ chạy sau migrate (chỉ có v3) | `goal list` báo "No Goals yet" và **tạo lại v2** (thư mục events rỗng + state.sqlite); `goal create` ghi GOAL-009 vào v2. Hai home phân kỳ, v3 không bị đụng |
| X4: process cũ đã mở journal trước rename | Sau rename vẫn **đọc state cũ** qua handle SQLite (inode đã chuyển); lần ghi lỗi `ENOENT scandir events` nhưng để lại thư mục v2 rỗng; log v3 nguyên vẹn; WAL/shm đi theo thư mục |
| X5: crash trước rename (khóa chết ở v2) | Binary cũ thu hồi khóa (chủ chết, quá 2 s) và chạy bình thường |
| X6: crash sau rename (khóa chết ở v3) | `withLock` mới thu hồi khóa ở v3 |

**Kết luận đo được:**
- Khóa chặn mọi đoạn có khóa của build cũ, gồm mở journal. Không chặn đọc qua handle đã mở (X4), và không chặn reader không khóa (`ReadOnlyJournal`: inbox `--json`/`--wait`, UI) đọc v2 trong lúc migrate.
- Build cũ chạy sau migrate luôn tạo lại v2, kể cả lệnh chỉ đọc hoặc lệnh ghi thất bại, nên fence phải là **phát hiện + từ chối**, không phải "dự án rỗng an toàn".
- Chưa đo: Windows (rename thư mục có file đang mở dự kiến lỗi, cần CI), home qua symlink hoặc mountpoint/cross-device (rename sẽ lỗi EXDEV/EBUSY, không di chuyển), filesystem mạng/nhiều máy dùng chung home.

**Đề xuất migration** (cần duyệt trước khi code):
1. Build mới dùng `v3-`. Khi thấy `v2-` mà chưa có `v3-`: từ chối mọi lệnh trừ migrate, in hướng dẫn: dừng mọi process APOS (kể cả UI, inbox `--wait`) trên mọi máy, sao lưu thư mục v2, chạy `apos home migrate`.
2. `apos home migrate` (operator):
   - kiểm v3 chưa tồn tại, v2 không phải symlink/mountpoint;
   - lấy khóa trong v2 (X1, X2);
   - rename v2→v3 trong cùng thư mục `projects` rồi fsync thư mục cha (trừ Windows);
   - nhả khóa ở v3 (không dùng `withLock` vì đường khóa đã đổi).
   - Lỗi thì không di chuyển gì. Crash trước hoặc sau rename hồi phục qua thu hồi khóa chết (X5, X6).
3. Sau migrate, build mới thấy v2 cùng v3 thì từ chối mọi lệnh, liệt kê nội dung v2 (rỗng-tạo-lại hay có log). **Không tự hợp nhất, không tự xóa**; operator tự kiểm và xử lý. Có thể thêm `apos home check` chỉ đọc.
4. Rollback về build cũ chỉ được hỗ trợ khi chưa có event mới hơn: operator đổi v3→v2 thủ công. Nếu đã có event mà build cũ không biết thì không hỗ trợ, vì build cũ sẽ bỏ qua nó.

**Tradeoff:**
- Mọi bản cài phải migrate một lần (breaking UX, cần phối hợp packaging).
- Process cũ đang mở journal vẫn có thể đọc state cũ cho tới khi thoát (X4), nên bước "dừng mọi process" vẫn là điều kiện vận hành.
- Bảo đảm chỉ trong một máy/filesystem cục bộ.
- Đổi lại: build cũ không thể ghi vào home mới, và mọi lần chúng tạo lại v2 đều bị phát hiện.
- Reopen event chỉ nên phát sau khi bước này được triển khai và duyệt.
