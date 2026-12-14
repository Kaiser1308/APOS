# Thiết kế ghi nhận thời gian chờ của Goal

Trạng thái thiết kế: **Đã duyệt (2026-12-10)** — anh chọn “Duyệt, nâng bản đọc trước” tại item 108, event e2395. Đây là duyệt thiết kế và rollout reader-first, không phải Gate A, duyệt appetite hay chọn Goal APOS.
Baseline: `8460d88eb2a6d3a89d6d7994fd42dbd8763956b9`
Nguồn yêu cầu: [APOS #192](https://github.com/Kaiser1308/APOS/issues/192), lựa chọn của anh tại item 108, event e2379.

## 1. Vấn đề, mục tiêu đo được, không làm

Appetite là thời gian đồng hồ từ khi select, kể cả lúc chờ. #192 nêu Goal có appetite 480 phút, chờ duyệt sudo/account qua đêm và đạt 591 phút. Human cần thấy phần **đã được ghi nhận là chờ** để diễn giải con số, không coi phần còn lại là giờ làm việc.

MVP cho phép người vận hành ghi bắt đầu và kết thúc một lần chờ quyết định Human hoặc cấp quyền bên ngoài, ở phạm vi Goal hoặc một package. Đọc Goal cho thấy tổng thời gian đồng hồ của các khoảng chờ Goal đã ghi, từng khoảng chờ package, tình trạng đang mở và cảnh báo độ bao phủ; replay cho cùng kết quả với cùng lịch sử và cùng thời điểm đọc. Số ví dụ và phép kiểm cụ thể ở mục 5 và 9 là tiêu chí đo được, không giả định tần suất sử dụng chưa được đo.

Không dừng đồng hồ appetite, đổi `ask`/`stop`, đổi số lần thử, đo năng suất, suy đoán chờ từ im lặng, tự xác nhận Human, thay mapping package hay cảnh báo select thuộc #190. MVP không tự phát hiện mọi loại chờ hay sửa lịch sử. Không đưa thời gian sau select trừ chờ thành giờ làm việc.

## 2. Hiện trạng

Các đường dẫn và dòng dưới đây theo baseline; không coi các điểm thời gian khác nhau là cùng một đồng hồ.

| Hiện trạng có bằng chứng | Phải giữ | Muốn đổi | Chưa xác minh |
|---|---|---|---|
| Select ghi `goal-selected` (`src/app/registry.ts:71`); reducer lưu `selectedAt = event.at` (`src/domain/transitions.ts:411`). | Mốc và wall-clock appetite hiện tại. | Đọc thêm khoảng chờ có bằng chứng. | Đồng hồ máy vận hành có đồng bộ thực tế không. |
| `minutesOverBudget` làm tròn `(at - selectedAt)` theo phút và chỉ vượt khi `>` (`src/domain/transition-policy.ts:7`); submit cũng kiểm tra chính sách này (`src/domain/package-events.ts:125`). `ask` ghi `blocked`, `stop` từ chối không ghi blocker (`src/app/package-service.ts:63`). | Công thức, ranh giới, hành vi và side effect chính sách. | Không đưa khoảng chờ vào phép kiểm policy. | Không có số liệu thực tế về skew đồng hồ. |
| `blocker report` ghi `blocked` với loại technical/product/external; `resolve` ghi decision rồi `unblocked` (`src/cli/commands/checks.ts:133`); reducer yêu cầu executing rồi blocked tương ứng (`src/domain/transitions.ts:552`). | Luồng và quyền Human hiện có. | Ghi nhận chờ riêng có tương quan, không mặc định mọi blocker là chờ Human/external grant. | Nhiều blocker cũ không phân biệt rõ cấp quyền với loại external khác. |
| Finding intent gap, red gate quá giới hạn, và review quá giới hạn cũng có thể làm blocked (`src/domain/transitions.ts:682`, `src/domain/package-events.ts:212`, `src/domain/review-tests.ts:104`); `needs-human` của package không nhất thiết làm Goal blocked (`src/domain/package-events.ts:206`). | Những chuyển trạng thái này không đổi. | Không đoán mọi trạng thái blocked là chờ. | Không biết thời điểm thực tế Human hay bên ngoài đã được hỏi. |
| Inbox suy ra mục đang chờ từ blocker, package, revision và notification; quyết định có thể liên kết qua `answers` (`src/app/inbox.ts:34`, `src/app/inbox.ts:81`, `src/app/inbox.ts:110`, `src/app/inbox.ts:126`). | Inbox và quyền hiện tại. | Bổ sung số đo chỉ khi ghi biên rõ. | Mọi loại notice không có cùng một cặp biên hay ngữ nghĩa hết chờ. |
| UI dùng select đầu tiên đến now khi active, còn lại đến event cuối (`src/ui/read-model.ts:64`, `src/ui/page-detail.ts:26`); metrics dùng event `verified` đầu tiên nếu có (`src/app/metrics.ts:32`). `solo-execution-reopened` trở lại executing (`src/domain/transitions.ts:700`), `outcome-revised` reset state và `outcome-stopped` dừng (`src/domain/transitions.ts:736`). | Các số và hợp đồng hiện tại; không âm thầm đổi endpoint hay mốc kết thúc của chúng. | Đồng hồ báo cáo chờ có cửa sổ và reopen xác định riêng. | Chênh lệch hai read surface sau reopen cần test khi triển khai, không sửa trong MVP. |
| `goal show --json` phát cấu trúc hiện có (`src/cli/commands/goal.ts:114`), được kiểm schema (`src/cli/json-contract.test.ts:64`). `apos events` trả raw event với `schemaVersion: 1` (`src/cli/commands/events.ts:5`, `src/store/event-stream.ts:88`); schema v1 cho `event.type` là string, không enum, `data` tự do (`schemas/events-v1.schema.json:24`). UI `/api/goals/<id>` trả timeline gồm type và data đã clip (`src/ui/server.ts:43`, `src/ui/read-model.ts:226`, `src/ui/read-model.ts:280`). | Giữ cấu trúc và cursor stream v1, JSON snapshot và exit code hiện có. | Stream v1 và timeline sẽ có thêm giá trị type mới; consumer phải chịu được type lạ. | Consumer ngoài repo và khả năng chịu type lạ chưa được kiểm kê. |
| Event có UUID và `at` UTC mặc định (`src/app/events.ts:4`); log là nguồn thật, SQLite là index rebuild (`src/store/journal.ts:43`), append tuần tự dưới lock và bỏ qua event ID đã có (`src/store/journal.ts:116`, `src/store/journal.ts:183`). | Replay, lock, idempotency theo ID. | Kiểm tra correlation trong cùng lock. | Phân phối đồng hồ và retry từ caller ngoài repo. |
| `package-blocked`/`package-unblocked` là event legacy và Goal chứa event legacy là archive (`src/domain/legacy-events.ts:1`, `src/domain/legacy-events.ts:43`); bản cũ từ chối đọc/ghi Goal có event mới không biết (`src/store/journal-unknown-events.test.ts:14`). | Không viết lại hay suy diễn legacy; fail closed của bản cũ. | Hiển thị chưa rõ cho lịch sử cũ. | Không có corpus lịch sử thực để đánh giá đầy đủ. |

Nguồn đã đọc: đường đi CLI, app, domain, store, UI và các test liên quan trong repo; issue #192. Trường hợp DRAK là lời mô tả trong issue, chưa có journal gốc; không coi số ở đó là kết quả replay đã xác minh.

## 3. Ràng buộc đã chốt

- **Anh giao:** chỉ thiết kế, giữ appetite/overrun, bao gồm Human và external grant, không tính productive hours; không sửa ứng dụng hay test lock trong deliverable này.
- **Lựa chọn thiết kế:** chỉ ghi khi người vận hành xác nhận thực sự bắt đầu/kết thúc chờ. Scope `goal` là tuyên bố Goal không thể tiến tiếp vì quyết định/quyền đó; scope `package:<id>` chỉ tuyên bố package đó chờ. Không tự nâng package thành Goal dù mọi package đã ghi chờ, vì có thể còn việc khác.
- **Mặc định đề xuất:** bất kỳ caller có quyền ghi journal local và qua guard/validation hiện có đều có thể ghi quan sát wait; `by` là nhãn tự khai để audit, không xác thực danh tính hay áp role mới. `blocker report` hiện ghi trực tiếp, trong khi `blocker resolve` dùng `assertHuman` (`src/cli/commands/checks.ts:133`); `assertHuman` là xác nhận theo từng lệnh, không phải cơ chế role tổng quát (`src/cli/context.ts:27`). End wait không thay quyết định hay xác nhận Human, các lệnh quyết định thật giữ nguyên quyền hiện có. Ghi ngay khi quan sát, note ngắn bắt buộc, không ghi bí mật; không backdate. Thông tin này không chứng minh chính xác thời điểm bên ngoài thực sự ra quyết định. Không đề xuất role-enforcement mới trong MVP.
- Thời gian và quy mô chưa có số đo: MVP tính khi đọc trên một journal Goal; không thêm daemon, hệ thống cảnh báo hay lưu aggregate. Nếu log lớn, đo thời gian replay trước khi tối ưu.

## 4. Phương án và so sánh

| Tiêu chí | Suy ra từ event hiện có | Mở rộng transition hiện có bằng correlation | Event chờ tường minh (đề xuất) |
|---|---|---|---|
| Độ đúng, bao phủ | Rẻ cho cặp blocker rõ ràng; thiếu biên cho notice, package và lịch sử, không thể gọi là tổng chờ. | Chính xác tại transition đã sửa; phải sửa nhiều luồng, không bao phủ external grant ngoài transition. | Rõ scope, ID và chủ thể; chỉ bao phủ lúc được ghi, chấp nhận khoảng thiếu. |
| Tải/độ trễ | Replay một lần, không thêm ghi. | Replay một lần; thêm dữ liệu và phối hợp nhiều handler. | Hai event nhỏ/lần chờ, replay tuyến tính khi đọc; chưa có số đo tải, không có tiến trình nền. |
| Xây/vận hành | Ít code nhưng nhiều ngoại lệ và rủi ro diễn giải. | Ít thao tác người dùng ở luồng tích hợp, nhưng phức tạp và khó bảo đảm atomic giữa nhiều event. | Thao tác ghi thêm, dễ audit; cần hướng dẫn đóng wait và nâng version reader. |
| Đảo lại | Dễ bỏ cách đọc, không sửa dữ liệu. | Bản cũ có thể bỏ qua field, nhưng correlation không bao quát hết và đổi từng contract. | Không xóa event; rollback binary cũ không đọc được Goal mới, cần forward-fix hoặc reader tương thích. |

Chọn event tường minh là ngữ nghĩa nhỏ nhất bao phủ cả hai loại chờ và scope package mà không gán ý nghĩa sai cho các event cũ. Có thể hiện riêng cặp `blocked`/`unblocked` cũ như bằng chứng thô sau này, nhưng không cộng vào tổng MVP do loại, chồng lấn và kết thúc chưa đủ rõ. Tích hợp tự động các luồng hiện có là giai đoạn riêng sau khi có mapping và tính atomic được chứng minh, không thuộc MVP.

## 5. Quyết định: luồng, dữ liệu, interface, bất biến

### Ghi và replay

Đề xuất `wait-started` và `wait-ended`, ghi qua use case và CLI. Trước lần gọi đầu tiên caller tạo và lưu UUID `W`, rồi dùng lại chính lệnh khi mất phản hồi:

```text
apos wait start <goal> --wait-id <W> --scope goal|package:<id> --reason human-decision|external-grant --by <nhãn> --note <text>
apos wait end <goal> --wait-id <W> --resolution resolved|cancelled --by <nhãn> --note <text>
```

`--wait-id` bắt buộc ở cả hai lệnh: caller biết ID trước khi ghi, không phụ thuộc output có thể bị mất. `resolved` ghi đã nhận quyết định/grant; `cancelled` ghi không còn cần đợi, không tự tuyên bố có quyết định. Người quan sát ghi start/end; end chỉ ghi quan sát, không gọi hay thay `blocker resolve`, gate hoặc quyết định Human. Note không rỗng và `by` là nhãn tự khai, không phải chứng thực; tránh bí mật vì timeline và stream lộ event data.

Start lưu UUID W, `selectionEventId`, scope, reason, note và by; end lưu W, resolution, note và by. Parse qua zod. Start chỉ hợp lệ với kỳ select hiện tại, Goal đang ở `selected`, `planned`, `testing`, `executing`, `blocked` hoặc `verified`; không cho draft, approved trước select, legacy, closed hay stopped. `goal` hợp lệ trong các trạng thái đó; `package:<id>` chỉ hợp lệ khi ID có trong `state.packages` hiện tại, kể cả `WP-MAIN` Solo sau khi được tạo, không giả định package tồn tại từ select (`src/domain/transitions.ts:321`, `src/domain/package-events.ts:9`). Khi package bị xóa, wait vẫn tham chiếu ID lịch sử và có thể kết thúc trong cùng kỳ; nếu ID được tạo lại, báo rõ khoảng thuộc lúc bắt đầu, không chuyển nó sang bản package mới. Có thể mở nhiều W khác nhau trong cùng scope; W phải duy nhất toàn Goal qua mọi kỳ.

Idempotency là contract mới tại use case dưới journal lock: khóa logic `(goalId, W, boundary)` với boundary start/end; derive event ID ổn định khác nhau cho hai boundary từ namespace cố định, goalId và W, và kiểm tra payload nghiệp vụ trước nhánh dedupe. Gọi lại cùng boundary với cùng các tham số nghiệp vụ trả thành công, giữ event và `at` đầu tiên; nếu khác bất kỳ tham số nào thì báo conflict, không ghi. Một end hợp lệ cần start cùng W và chưa end, cùng kỳ còn hoạt động; retry end thành công dù kỳ đã kết thúc vì phải kiểm tra bản đã ghi trước kiểm tra trạng thái. End chưa từng ghi sau stop/close/revision bị từ chối; biên kỳ đã cắt wait và không tạo end giả. Kiểm tra/ghi dưới cùng lock, kể cả hai caller; không dựa vào `ProjectJournal.append` hiện tại vì nó bỏ qua event ID đã tồn tại mà không so payload (`src/store/journal.ts:183`). Event `at` được lấy lần ghi đầu, không đưa `at` do client tự tạo vào so sánh retry. Start retry sau khi trạng thái hoặc package đổi cũng trả kết quả đã ghi nếu payload khớp.

`at` là thời điểm APOS ghi nhận biên theo UTC, không phải thời điểm cấp quyền thực tế; không cho nhập ngày tùy ý ở MVP. Thứ tự journal là thứ tự replay có thẩm quyền; chỉ tính khi các timestamp hợp lệ và không lùi so với biên trước liên quan, kể cả clock lùi hoặc `now` trước start: từ chối ghi mới nếu phát hiện, báo **không xác định** cho khoảng lịch sử không hợp lệ, không clamp thành 0. Không hứa đồng hồ máy phản ánh sự thật khi máy bị lệch; báo hạn chế này. Đọc ổn định từ snapshot journal và một `asOf` UTC duy nhất.

Khoảng đóng là `[start, end)`; đang mở là `[start, asOf)` và nhãn **đang chờ**, tính đến asOf. Với `outcome-stopped` hoặc `outcome-accepted`, giới hạn khoảng còn mở tại timestamp event đó, nhãn **kết thúc do Goal dừng/đóng, chưa có kết quả wait**; không tạo event end giả. Nếu timestamp không hợp lệ thì unknown. `outcome-revised` kết thúc kỳ chọn cũ tại event revision; lần select mới mở kỳ mới, không mang wait đang mở sang kỳ mới. `solo-execution-reopened` giữ cùng kỳ select, không tự mở hoặc đóng wait; Goal tiếp tục có thể ghi wait mới. Kết quả từng kỳ tách theo ID của `goal-selected`, không nối nhầm khi Goal chọn lại. Wait được tạo sau lần select nào gắn `selectionEventId` trong start; end phải khớp kỳ đó. Đọc một kỳ lấy biên đóng/revision/stopped của kỳ đó hoặc `asOf` khi còn active; verified không ngầm đóng kỳ vì có thể reopen. Đây là định nghĩa cho **báo cáo chờ**, không thay đổi mốc của UI/metrics hiện hữu.

### Tổng hợp và báo cáo

Trong một kỳ select, tổng Goal là độ dài **hợp** các khoảng scope Goal hợp lệ, được cắt trong cửa sổ kỳ, tính chính xác milliseconds rồi làm tròn một lần đến phút gần nhất; không cộng hai lần phần giao nhau. Ghi riêng từng wait và tổng hợp theo từng package cũng dùng hợp khoảng của chính package đó. Không cộng tổng package vào tổng Goal hay cộng các package với nhau: chúng có thể đồng thời và công việc độc lập vẫn diễn ra. Một wait Goal có thể trùng package và vẫn chỉ tính vào tổng Goal một lần. Không lấy phần bù làm giờ làm việc.

Text `goal show` bổ sung: kỳ select, `asOf`, `Chờ Goal đã ghi: N phút` hoặc `không xác định`, danh sách package có wait và trạng thái mở/đóng, kèm câu cố định `Chỉ phản ánh khoảng chờ được ghi; các khoảng chờ khác không xác định; không đo thời gian làm việc.` Không có event wait không chứng minh không chờ: hiện `chưa có khoảng chờ được ghi; thời gian chờ thực tế không xác định`, không hiện tổng 0 như tổng thực tế. Nếu có khoảng hợp lệ và khoảng lỗi, hiện các khoảng hợp lệ riêng nhưng tổng scope là **không xác định**, kèm lý do; không giả vờ số một phần là tổng đầy đủ. Đối với Goal legacy hoặc kỳ trước khi triển khai: `lịch sử chờ không đầy đủ/không xác định`; không backfill. Ngay cả kỳ mới có đủ event hợp lệ vẫn chỉ là **đã ghi**, không có tuyên bố bao phủ toàn bộ thời gian chờ.

UI detail hiển thị cùng nội dung và scope, cạnh wall time sẵn có, lấy từ endpoint wait riêng; các trường response detail hiện có giữ nguyên nhưng timeline vốn lộ type và data sẽ chứa hai type mới. `goal show --json`, `goal list --json`, hình dạng schema v1, envelope/cursor stream và exit code giữ nguyên; stream v1 sẽ chứa `wait-started`/`wait-ended` và payload mới, không giữ nguyên tập giá trị type hay nội dung stream. Schema v1 hiện cho phép type string bất kỳ, nên vẫn validate về cấu trúc chứ không bảo đảm consumer enum đóng hiểu type mới; nếu cần máy đọc wait sau này, thiết kế endpoint/phiên bản riêng với `asOf`, kỳ, scope, intervals, `recordedMinutes: number|null` và `coverage: partial|unknown`, không đổi contract ngầm. Text/UI hiển thị không làm lộ note mật hơn quyền đọc Goal hiện tại. Không thiết kế export dữ liệu cá nhân ngoài phạm vi này.

### Ví dụ có số kỳ vọng

- Qua đêm: select 18:00, bắt đầu wait Goal external-grant 18:10, kết thúc 03:51 hôm sau, đọc 03:51. Wall = 591 phút, appetite = 480, wait Goal đã ghi = 581 phút; 10 phút còn lại **không xác định**, không phải 10 phút làm việc. Theo policy cũ đã vượt 111 phút; `ask`/`stop` hành xử như trước. Nếu mất end, lúc đọc 03:51 vẫn 581 phút **đang chờ**, chỉ đến asOf.
- Concurrent: select 09:00, đọc 10:00; package A chờ Human 09:10–09:40 (30 phút), package B chờ grant 09:20–09:50 (30 phút), B vẫn có thể làm phần độc lập theo thực tế. Wall = 60 phút; wait Goal = `chưa có khoảng chờ Goal được ghi; thực tế không xác định`; A = 30 và B = 30 phút, không cộng thành 60 phút chờ Goal. Nếu đồng thời có hai wait Goal 09:15–09:35 và 09:25–09:45 thì tổng Goal đã ghi là 30 phút, không phải 40; không cộng thêm wait package.

## 6. Failure modes và quan sát

| Tình huống | Bất biến / phát hiện | Xử lý và người chịu trách nhiệm |
|---|---|---|
| Mất phản hồi sau append, retry; hai caller đồng thời | Lock kiểm ID/payload và correlation; một start/end mỗi ID. | CLI dùng ID cũ, đọc lại Goal; người vận hành xử lý xung đột payload. |
| End đến trước start, end lặp khác payload, package không tồn tại lúc start | Không ghi event không hợp lệ; lỗi có ID và cách xem trạng thái. | Người vận hành sửa input; không tự tạo biên. |
| Timestamp lỗi/lùi, đồng hồ lệch, lịch sử hỏng | Từ chối ghi khi phát hiện; read báo unknown, không số âm/0 giả. | Người vận hành kiểm tra đồng hồ và journal; không tự sửa lịch sử. Skew mà máy không phát hiện được vẫn là giới hạn. |
| Process chết giữa ghi log và index | Log là nguồn; rebuild/replay, không nhân đôi ID; kiểm chứng bằng fault injection. | Người vận hành mở lại và kiểm trạng thái; nếu không đọc được thì nâng cấp/sửa công cụ. |
| Wait quên đóng hoặc Goal dừng/revision | Mở hiển thị asOf; khi kết thúc kỳ cắt tại boundary và ghi nhãn chưa giải quyết. | Người vận hành đóng đúng lúc; kiểm tra các wait mở trong Goal show. |
| Bản cũ đọc event mới | Bản cũ fail closed với Goal có event lạ, không xóa event để ép đọc. | Người vận hành nâng reader hoặc dùng forward-fix. |
| Bên ngoài không phản hồi | Wait tiếp tục mở; không tự timeout hoặc coi grant đã xong. | Lead theo dõi trên Goal show, tự liên hệ bên ngoài theo quy trình hiện có. |
| Quyền hoặc nội dung nhạy cảm | Quyền ghi local/guard hiện có áp dụng; không có role mới hay chứng thực `by`. Ghi nhận không thay quyền Human; note xuất hiện trong stream/timeline. | Người vận hành tránh bí mật, dùng kênh bảo mật; lỗi filesystem/guard từ chối ghi. |

Quan sát MVP: số wait đang mở, timestamp asOf và lỗi correlation/timestamp hiển thị trực tiếp trên Goal show/UI; không có service trực hay SLA được xác lập nên không đặt metric/alert nền giả. Nếu sau này cần cảnh báo quá hạn phải định nghĩa ngưỡng, nơi báo, người nhận và cách xử lý khi không trực trước khi triển khai.

## 7. Chuyển đổi: migration, rollout, rollback

Không migration hoặc backfill. **Một đường v1 đề xuất:** (1) kiểm kê và nâng toàn bộ binary đọc journal để nhận hai type, kiểm kê consumer stream v1/UI timeline và cập nhật mọi consumer dùng enum đóng để chấp nhận type mới; sao lưu journal và stream index/cursor nhất quán; (2) phát hành cùng phiên bản reader và writer nhưng mặc định writer tắt theo project, xác minh đọc lịch sử cũ, schema v1, cursor và policy; (3) chỉ sau khi mọi consumer sẵn sàng theo Q2 đã duyệt, bật writer opt-in cho project thử, ghi và đọc một wait, đối chiếu timeline và stream, rồi mới mở rộng. Không filter event khỏi stream vì sẽ làm sai semantics cursor/index. Cấu trúc `schemas/events-v1.schema.json` giữ nguyên do `type` là string, song catalog/documentation event và consumer phải thêm hai type; `schemaVersion` tiếp tục là 1, không quảng cáo tương thích ngữ nghĩa cho consumer enum đóng. Dừng trước bật writer nếu bất kỳ reader cũ hoặc consumer không tương thích còn cần phục vụ project; sau khi bật, dừng writer khi replay, cursor hoặc preserve-policy không đạt.

Rollback trước event mới: tắt writer và quay binary cũ nếu cần. Sau event đầu: tắt writer, **giữ bản reader mới** (hoặc phát hành forward-fix dựa trên nó), giữ nguyên journal, stream index và cursor; không chạy binary cũ trên Goal đã chứa event mới vì nó fail closed, không xóa/sửa event hay reset stream để ép tương thích. Reader mới vẫn phục vụ lịch sử và open wait; không cho ghi end khi writer đã tắt, phải bật lại sau sửa để đóng bằng đúng W. Bản cũ cho project chưa có event mới có thể tiếp tục nếu kiểm chứng. Muốn hỗ trợ reader cũ sau event đầu cần phương án lưu/di trú riêng, không thuộc rollback v1 này.

## 8. Điều chưa chắc

| ID | Điều cần xác minh / quyết định | Người quyết | Chặn duyệt? |
|---|---|---|---|
| Q2 | Đã quyết: anh chọn “Duyệt, nâng bản đọc trước” tại item 108, event e2395 ngày 2026-12-10; nâng reader và consumer enum đóng trước khi bật writer, chấp nhận giới hạn bản cũ theo mục 7. | Anh | Đã quyết. |
| Q4 | Lấy journal DRAK thực và inventory consumer event stream/UI timeline; issue chỉ mô tả tổng số. | Lead | Không chặn duyệt thiết kế, chặn bật writer thực tế. |
| Q5 | Đo kích thước journal, thời gian replay và sai lệch đồng hồ thực tế; chưa có SLO hay dự báo quy mô. | Lead | Không chặn duyệt; ngưỡng vận hành phải chốt trước rollout rộng. |

## 9. Bàn giao: nguồn cho spec-to-dev-tasks, việc cần kiểm chứng

Sau khi anh duyệt, dùng tài liệu này và #192 làm nguồn cho đặc tả triển khai; chưa giao task hay sửa code tại đây. Bằng chứng bắt buộc qua public entry CLI/UI và journal replay, không chạy APOS Human command tự động, không sửa test lock:

1. Timeline qua đêm và hai package ở mục 5 cho số chính xác; thay đổi `asOf`, khởi động lại, rebuild index và replay vẫn cùng số. Kiểm thử 2 Goal wait giao nhau và Goal/package giao nhau không tính trùng; đảo thứ tự journal sai hoặc timestamp lùi phải từ chối/unknown.
2. Wait đang mở, chưa có wait, start thiếu end, end thiếu start, Goal stopped/closed, revision rồi select lại, solo verified rồi reopen và wait mới: nhãn, kỳ, tổng và asOf đúng; không có phép trừ gọi là giờ làm việc. Kiểm thử legacy archive và lịch sử trước rollout luôn báo unknown/partial.
3. Hai caller start/end đồng thời, retry mỗi boundary bằng W đã biết trước sau mất phản hồi, payload giống và payload khác, ID event suy ra ổn định, chết giữa log và index: chỉ một bản ghi hợp lệ, không đóng sai wait; lỗi không làm journal hỏng. Kiểm thử quyền ghi local và guard; `by` tự khai không cấp quyền, note hiển thị ở stream/timeline và end không làm thay đổi quyền Human.
4. **Giữ policy chính xác:** với cùng event select, appetite và thời điểm submit, so trước/sau: bằng đúng giới hạn được phép theo quy tắc `>` và `Math.round`; vượt một phút cho `ask` ghi blocker và từ chối, `stop` từ chối không ghi blocker; kết quả không đổi dù có wait đang mở, đã đóng, chồng lấn hay không có wait. Kiểm cả red attempts, state, event side effects, exit code và JSON snapshot/schema hiện hành.
5. Kiểm reader mới đọc journal cũ, schema event v1 chấp nhận hai type mới, consumer enum đóng đã nâng và cursor không mất sự kiện; reader cũ fail closed có thông báo nâng cấp sau event mới; rollback writer và forward-fix bảo toàn dữ liệu. So CLI text/UI cùng một snapshot và `asOf`, và xác nhận metrics/UI cũ không bị đổi ngầm.
