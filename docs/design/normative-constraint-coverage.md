# Độ phủ các ràng buộc được khai báo (#96)

Trạng thái: Chờ duyệt — bản đề xuất để Lead và Human review, chưa có quyết định về quyền hoặc policy mới.

> **Cập nhật sau kiểm chứng reader cũ:** không triển khai các đề xuất ghi `constraints` vào setup v2/v3 hay sidecar trong tài liệu này. Reader v2 loại trường lạ khi round-trip và `setup draft --force` của binary cũ có thể ghi đè cả file schema mới; probe cũ bỏ qua sidecar. Mục 10 thay thế lộ trình lưu trữ ở các mục 4, 5 và 7; những mục đó chỉ còn là bối cảnh thiết kế dài hạn, không phải quyết định triển khai.

## 1. Vấn đề, mục tiêu và phạm vi

Trong field test của [#96](https://github.com/Kaiser1308/APOS/issues/96), một quyết định D3 yêu cầu SQL nằm trong store nhưng setup không khai kiểm tra kiến trúc; gate functional xanh không chứng minh D3 được bảo vệ. APOS thực thi các check đã khai; hệ thống không biết mọi quyết định trong ADR, brief hay Goal. Danh mục chỉ bao phủ những constraint được con người hoặc dự án chủ động khai. Không giả định agent đã đọc tài liệu, không suy ra tính đầy đủ của danh mục, không đánh giá tool có diễn đạt đúng policy hay không.

Mục tiêu đo được: với từng constraint đã khai, các mặt hiển thị đều chỉ ra nguồn, mapping, kết quả probe và bằng chứng gate theo stage/commit; không có mapping hoặc không có kết quả gate hợp lệ thì không hiện verified. Setup không khai danh mục phải hiển thị «chưa khai danh mục; không biết độ phủ kiến trúc», không suy ra 0 vi phạm hay mọi ADR đã được kiểm. Một fixture do project tự định nghĩa minh họa vi phạm SQL gây gate đỏ.

Không làm: đọc hiểu ADR tự động; chứng minh agent đã đọc; mặc định chặn phê duyệt hay tự đặt nhãn rủi ro; xác thực danh tính Human; tự sinh hoặc hardcode rule SQL/store; bảo vệ rule khỏi nới hay so fingerprint trên mọi Goal (#56); xây danh mục edge case và quyết định risk của #57.

## 2. Hiện trạng và bằng chứng

Đã đọc issue #96, #56, #57, `AGENTS.md`, `docs/setup.md`, schema setup, probe/approval/history, layer plan/gate, pinned setup, đường CLI, read model và assurance report tại HEAD `8af8930b2ebb18dbdfb4b2317f06cbe9ee819ae2`.

| Hiện trạng | Phải giữ | Muốn đổi | Chưa xác minh |
|---|---|---|---|
| `src/domain/project-setup.ts:27`, `:98`: setup v2 có parts/layers; tool ID duy nhất trong từng layer, chưa có danh mục constraint. | Setup cũ đọc được; giữ ý nghĩa các trường cũ. | Bổ sung danh mục tùy chọn và tham chiếu có đủ scope. | Các client ngoài repo tiêu thụ YAML/JSON chưa được khảo sát. |
| `src/app/setup-probe.ts:55`, `:91`, `src/domain/setup-history.ts:47`: probe chạy tại commit; với exit, chạy được không đồng nghĩa rule đúng; lịch sử ràng buộc probe/approval. | Probe và duyệt cùng text hash, commit. | Báo mapping và probe tách biệt với gate. | Không thể suy ra chất lượng rule từ probe. |
| `src/app/pinned-setup.ts:11`: setup lấy từ commit approval, kiểm hash; `src/domain/gate.ts:52`, `:66` ghi plan và delivery commit. | Không đọc setup đang sửa để đánh giá Goal đã pin. | Gắn danh mục với setup đã pin và check tại commit thực tế. | Giữ được commit Git là điều kiện vận hành. |
| `src/domain/layer-plan.ts:63`, `:75`; `docs/setup.md:88`: floor, scope, flag, trigger và reduction quyết định tool có chạy; `src/app/layer-gate.ts:61` đánh giá ở worktree sạch. | Ngữ nghĩa và lịch chạy gate hiện tại. | Không biến mapping thành bằng chứng tool chạy. | Tính phù hợp của từng tool do project review. |
| `src/domain/assurance-report.ts:87`, `:120`, `:139`: report lấy các gate mới nhất; `src/cli/commands/goal.ts:106` truyền pinned setup, còn `src/ui/read-model.ts:250` và `src/store/journal.ts:281` chỉ truyền state. | CLI text/JSON, UI và artifact phản ánh cùng bằng chứng. | Cung cấp cùng snapshot có provenance cho cả ba. | Đường UI là read-only và không được import app, theo AGENTS. |
| `src/cli/human-confirm.ts:31`, `src/cli/commands/setup-flow.ts:103`, `src/cli/commands/goal.ts:194`, `src/cli/combined-approval.ts:31`: xác nhận hiện có, kể cả đường phê duyệt gộp. | Ranh giới Human hiện có, không xem xác nhận là security boundary. | Chỉ cảnh báo trong lát đề xuất. | Chưa có thẩm quyền chọn policy rủi ro/đòi quyết định mới. |

## 3. Ràng buộc và lựa chọn đề xuất

Đã giao: thiết kế trước, không sửa sản phẩm, không chạy Human APOS; Human/risk là quyết định để mở. Dữ liệu cũ phải replay; các phụ thuộc phải theo AGENTS (`domain <- ports <- store, app <- cli, ui`); dữ liệu ngoài vào qua parser zod. Các lựa chọn sau là đề xuất kỹ thuật có thể đổi khi review, không phải phê duyệt policy.

Quy mô, độ trễ, chi phí vận hành chưa có số đo; dữ liệu là metadata cục bộ theo Goal/setup nên không đề xuất dịch vụ mới. Đo kích thước log và thời gian dựng report trên repo thực tế trước khi chọn giới hạn. Không có yêu cầu migration dữ liệu kinh doanh hoặc dịch vụ bên ngoài.

## 4. Phương án

| Phương án | Độ đúng/ranh giới | Chi phí và vận hành | Đảo ngược |
|---|---|---|---|
| A. Khai danh mục, chỉ báo probe | Nhìn thấy thiếu mapping; không biết gate giao hàng đã chạy. Không đáp ứng toàn bộ #96. | Nhỏ nhất, ít thay đổi report. | Dễ bỏ phần hiển thị; không thay được bằng chứng gate. |
| B. Danh mục pin + báo cáo theo gate, chỉ cảnh báo **(đề xuất)** | Phân biệt khai báo, probe và check đã chạy; không tự cấp quyền Human. Không bảo vệ rule bị nới. | Cần provenance dùng chung CLI/UI/artifact, test replay và fixture; không thêm tiến trình. | Trường optional và snapshot có version; bản cũ cần được xem xét khi rollback. |
| C. Thêm gate chặn theo risk và quyết định Human | Có thể ràng buộc chấp nhận thiếu coverage, nhưng hiện chưa có policy hay thẩm quyền rõ. | Thêm state, event, UX và mọi đường approval; phụ thuộc quyết định Human/#57. | Quyết định đã ghi log không được xóa; rollback cần hiểu event. |

Tách lát đầu của B: (1) schema, probe và cảnh báo hiển thị rõ; (2) snapshot và report từ gate trên mọi mặt; (3) fixture SQL đỏ. Có thể review/giao từng lát, nhưng chỉ sau lát (3) mới đối chiếu đủ các acceptance khả thi của #96; manual **được Human chấp nhận** và policy high-risk vẫn cần quyết định riêng. Không dùng từ hoàn tất #96 cho riêng lát (1).

## 5. Thiết kế đề xuất: dữ liệu, luồng, bất biến

### Khai báo

Thêm `constraints` optional vào setup v2. Danh sách vắng mặt khác danh sách rỗng nhưng cả hai đều không chứng minh coverage toàn bộ: lần lượt hiển thị «chưa khai danh mục» và «danh mục khai rỗng; không biết coverage ngoài danh mục». Mỗi mục có `id` duy nhất, `description`, `source` là tham chiếu không rỗng (đường dẫn/section hoặc URL, có thể kèm revision do người khai cung cấp), `required` boolean, `part` là tên part hoặc `system`, và `enforcement` tùy chọn. `source` là dữ liệu tự khai: APOS không tự đọc, không xác nhận nội dung và không hứa path vẫn tồn tại. Setup pin là provenance của **khai báo**, không tự pin nội dung tài liệu nguồn tại một commit khác.

`enforcement` là một trong `tool: { part, layer, id }`, `manual: { instructions }`, hoặc `unverified: { reason }`; thiếu enforcement là thiếu mapping. Một tool mapping chỉ đến đúng một bộ `(part, layer, id)` trong pinned setup; part trùng constraint part, `system` là scope riêng. Sử dụng object thay vì chuỗi tách dấu chấm vì ID hiện có thể chứa dấu chấm. Trùng ID constraint, trường rỗng hoặc kiểu sai bị parser từ chối; tham chiếu part/tool không tồn tại được biểu diễn là mapping lỗi để probe/approve cảnh báo có tên constraint, không silently drop hoặc cho pass. Một tool có thể được nhiều constraint tham chiếu; điều đó không chứng minh tool đủ bao phủ tất cả. `manual` là khai ý định review, không phải bằng chứng đã review. Constraint `required: false` vẫn được liệt kê và trạng thái tính giống nhau; `required: true` được đánh dấu thiếu mapping trong cảnh báo. Chưa đặt bất kỳ điều kiện duyệt mới.

### Probe và cảnh báo trước duyệt

Probe dùng setup ở commit được yêu cầu; báo từng constraint với ID/source/required, mapping hợp lệ hay thiếu/hỏng, và kết quả probe tool tương ứng nếu có. Kết quả probe phải dựa trên probe mới nhất đúng cả hash và commit; trạng thái `probe-passed` chỉ nghĩa là check theo quy tắc probe đã qua, không là gate pass hay proof constraint. Manual và unverified không có probe tool. Thiếu mapping là warning, không đổi verdict probe hiện hành trong lát này; tool thực sự không chạy vẫn theo quy tắc probe hiện hành.

Trước `setup approve` hiện cảnh báo từ chính setup/probe chuẩn bị duyệt, trước confirmation; trước `goal approve` hiện constraint từ setup dự định pin, và cần cùng hành vi trên approval gộp nếu các đường đó pin setup. Không ghi Human decision mới, không coi confirmation chung như chấp nhận từng constraint. Các lệnh không có setup hiện rõ «chưa có setup/danh mục». Hành vi này cảnh báo, không hứa đáp ứng phần high-risk decision của issue.

### Evidence và report

Chọn snapshot constraint đã chuẩn hóa từ setup hash/commit đã duyệt tại thời điểm Goal pin, lưu cùng Goal event phê duyệt hoặc event versioned kèm version/hash/commit; không snapshot kết quả động. Đây là đề xuất vì UI và journal không được import `app/pinned-setup`: CLI/app resolve setup, xác thực hash rồi đưa snapshot qua dữ liệu event, domain dựng report thuần từ snapshot và gate đã replay. Mọi đường phê duyệt Goal, gồm combined/hotfix nếu có pin, phải tạo snapshot cùng cách, hoặc ghi rõ `snapshot unavailable` và không claim verified. Snapshot chỉ là bản sao tuyên bố đã pin; không được ghi đè bởi setup hiện tại. Việc mở rộng event phải đọc được event cũ và phải được kiểm chứng trước khi chọn format cuối.

Mỗi report trả cùng cấu trúc JSON và text ở CLI, UI và `assurance.md`: provenance setup version/hash/commit; danh mục/source; khai báo mapping; probe là evidence riêng nếu có thể truy xuất chính xác probe approval, nếu không ghi `probe unavailable`; và **mỗi gate** có stage, scope, delivery commit, exact tool, kết quả và lý do. Không gộp package pass ở commit A với close ở commit B thành một kết luận tổng quát. Report tại mỗi gate dùng bản ghi plan và checks của chính gate, không dùng floor hiện tại để giả lập lịch sử. Nếu không thể lấy probe từ log project trong UI/artifact, snapshot rõ probe summary cùng provenance khi phê duyệt hoặc báo unavailable; không suy diễn. Không hiển thị danh mục cũ bị thiếu snapshot thành danh mục rỗng.

Trạng thái evidence của từng gate:

| Điều kiện | Hiển thị |
|---|---|
| Không danh mục hoặc không có snapshot tin cậy | `coverage unknown`, không có verified. |
| Không mapping, mapping hỏng, manual chỉ khai, unverified | `unverified` kèm lý do; manual ghi «chưa có xác nhận review». |
| Tool không nằm trong plan, bị reduced, thiếu check, flag/scope bỏ qua, gate chưa chạy, provenance/commit thiếu | `unverified` và lý do cụ thể; không dùng kết quả probe thay. |
| Tool có check `fail` hoặc `unverifiable`, hoặc nhiều check mà không phải tất cả pass | `unverified` kèm trạng thái thực tế; gate giữ verdict riêng. |
| Đúng bộ tool trong pinned setup, plan không reduced và tất cả check tương ứng pass tại gate/commit được báo | `tool-check-passed` tại stage/commit đó; nếu UI dùng từ `verified`, phải ghi rõ «theo check được khai», không nói kiến trúc/ADR đã đúng. |

Lưu ý một số format so với base hoặc chỉ đọc exit; `pass` mang đúng ý nghĩa gate hiện hành, không chứng minh không có mọi vi phạm. Check metric có nhiều check con phải khớp định danh có cấu trúc, tránh prefix nhầm ID. Không tạo testId mapping trong lát đầu: chưa có hợp đồng test-to-constraint và cần quyết định ở #57; hiển thị mapping không được hỗ trợ là unverified, không đoán.

Manual được Human chấp nhận trong tương lai cần event riêng ghi constraint ID, setup version/hash, phạm vi/commit, nội dung review, lý do, confirmation và thời điểm; report chỉ nêu «Human xác nhận review», không gọi machine verified. Ai được xác nhận, chấp nhận gì và có chặn không phải chờ quyết định ở mục 8. `--on-behalf` hiện là xác nhận tự khai theo quy ước, không xác minh danh tính và không là bằng chứng agent đọc tài liệu.

### Ví dụ project tự định nghĩa

Project có thể khai constraint `D3` nguồn `docs/DECISIONS.md#D3`, part `app`, mapping đến `app/L0/no-direct-sql`; tool exit chạy script do chính project sở hữu, quét nguồn ngoài `src/store/` và allow-list rõ `src/db.ts` cho migration. Setup phải đặt tool ở layer/stage sẽ thực sự chạy; ví dụ L0 ở floor submit cho part chứa `src/app.ts`. Tác giả project review rule và false positives; APOS chỉ chạy tool, không hardcode D3. Fixture kiểm chứng script đưa path/rule vào output để finding cụ thể xem được; exit-only report có giới hạn, không hứa APOS tự biến output thành SARIF finding. Nếu cần finding cấu trúc, project xuất SARIF hợp lệ và kiểm tra nội dung artifact/check theo khả năng hiện tại.

## 6. Failure modes, quan sát và người xử lý

| Tình huống | Bất biến / phát hiện | Xử lý |
|---|---|---|
| Source sai hoặc ADR đổi mà setup không đổi | Source chỉ là tham chiếu tự khai, không claim đã đọc hay pin nội dung nguồn. | Chủ project xác minh; muốn cam kết revision thì tự ghi vào source và duyệt setup mới. |
| Setup pin không tìm được commit/hash sai, snapshot thiếu hoặc sai provenance | Không fallback sang working tree/latest; report `unverified` hoặc lỗi integrity rõ ràng. | Người vận hành phục hồi Git/log; không cho trạng thái xanh giả. |
| Tool thiếu, không chạy, timeout, report hỏng, reduced hoặc flag không bật | Không có gate pass hợp lệ thì unverified; hiển thị stage/commit/reason. | Lead sửa setup/rule/flag hoặc ghi nhận giới hạn; không tự phê duyệt ngoại lệ. |
| Gate cũ trên commit khác hoặc các check con không đủ | Không trộn commit và không nâng probe thành gate. | Chạy gate hợp lệ qua workflow hiện có. |
| Tool chạy nhưng rule sai/đã bị nới, hoặc exit 0 giả | Pass chỉ nói tool-check pass theo cấu hình; không chứng minh policy đúng; #56 chưa có. | Tác giả project review rule, theo dõi #56. |
| Log cũ / binary cũ và mới cùng tồn tại | Event cũ replay; snapshot vắng mặt = unknown. Binary cũ có thể không hiểu event mới. | Kiểm tra tương thích parser cũ trước rollout; dừng ghi event mới nếu cần rollback an toàn. |
| Report bị gián đoạn sau event hoặc UI không đọc được snapshot | Event là nguồn sự thật, artifact có thể tái tạo; thiếu dữ liệu không được hiện verified. | Người vận hành mở CLI/log và tái dựng artifact. |

Không thêm monitoring service: tín hiệu vận hành là cảnh báo probe/approval trên CLI và trạng thái trong report UI/artifact. Người vận hành/Lead đang thực hiện lệnh nhận cảnh báo và sửa mapping hoặc tiếp tục theo quy trình hiện có; nếu không có người trực, cảnh báo vẫn nằm trong report/log, không có paging tự động. Không có dữ liệu network, hàng đợi hay đồng hồ mới; không suy ra bảo đảm exactly-once ngoài atomicity hiện có của journal.

## 7. Chuyển đổi, rollout và rollback

Không backfill constraint hay quyết định Human cho Goal cũ. Replay event cũ nguyên trạng, report `coverage unknown (legacy/no snapshot)`; setup v1/v2 không có trường mới vẫn đọc. Đầu tiên triển khai parser/report tương thích, sau đó cho phép setup mới khai và ghi snapshot có version; giữ nguyên pinned setup cho Goal đang chạy. Validate thử mở log mới bằng binary cũ trước khi cho ghi format mới; nếu binary cũ không hiểu, rollout là một chiều đối với event đó cho đến khi có reader tương thích. Rollback code trước khi có event mới đơn giản; sau đó không xóa/sửa hash-chain, cần bản reader biết event hoặc roll-forward, không giả vờ rollback lossless. Regenerate artifact từ event khi cần. Không thay schemaVersion chỉ vì trường optional nếu kiểm thử chứng minh reader cũ không gây mất dữ liệu khi đọc/ghi; nếu không, chọn version mới qua review.

## 8. Điều chưa chắc và kiểm chứng

| ID | Câu hỏi và cách xác minh | Ai quyết | Chặn |
|---|---|---|---|
| Q1 | Required thiếu mapping chỉ cảnh báo hay chặn ở setup/goal; high-risk là gì và ai quyết từng constraint? So #57 và vận hành. | Human/Lead | Chặn policy mới, không chặn lát cảnh báo. |
| Q2 | Có cho xác nhận manual từng constraint, ở commit nào, thời hạn nào, và chấp nhận unverified thế nào? Chốt hợp đồng event và UX. | Human/Lead | Chặn claim manual đã được chấp nhận. |
| Q3 | Mức `verified` có dùng nhãn này không, và stage nào cần cho kết luận Goal? Review nội hàm từng format/base. | Lead/Human | Chặn kết luận tổng quát; `tool-check-passed` theo gate vẫn có thể báo. |
| Q4 | Tương thích client YAML/JSON và binary cũ với optional field/event mới? Thử reader phiên bản cũ trên fixture, kiểm tra ghi lại. | Lead | Chặn rollout ghi event/format mới. |
| Q5 | Bảo vệ file rule và SARIF fingerprint theo #56, liên kết test/coverage/risk theo #57 là dependency hay follow-up? | Lead | Chặn các claim tương ứng, không chặn cảnh báo. |
| Q6 | Probe summary có cần snapshot hay hiển thị unavailable khi read-only? Kiểm tra size, provenance và khả năng truy cập project history trong các mặt. | Lead | Chặn chốt interface report; không chặn hiển thị unavailable. |

## 9. Kiểm chứng và bàn giao

Nguồn cho bước viết spec sau khi được duyệt là file này cùng các issue đã dẫn. Test đề xuất, dùng repo Git fixture và public CLI/app entry phù hợp, không dùng Human APOS thật:

- Parse setup v1/v2 cũ, field vắng/rỗng, ID trùng, trường rỗng; cùng tool ID ở layer/part khác được phân biệt; ID có dấu chấm không khớp nhầm; reference thiếu hiện warning thay vì claim enforced.
- Probe hai commit cùng setup text và commit thay đổi; kết quả cũ không gán cho commit khác. Tool exit chạy được nhưng rule sai vẫn chỉ `probe-passed`; missing tool hoặc report hỏng theo probe rules hiện hành. Thiếu mapping bắt buộc nêu ID ở probe và setup/goal approval trước confirmation mà không đổi quyền duyệt.
- Với mỗi stage/commit, kiểm tra gate pass đúng tool; flag tắt, scope không chọn, reduced, missing check, nhiều check con một cái fail, timeout/unverifiable, gate chưa chạy và gate cũ commit khác đều không verified. Kiểm tra probe pass không làm gate pass; floor/trigger vẫn điều khiển việc chạy.
- Cùng fixture event kiểm CLI JSON/text, UI read model và artifact: danh mục/source/provenance và các trạng thái khớp, snapshot vắng hoặc hash/commit sai không trở thành danh mục rỗng hay verified. Replay log legacy và Goal pin setup cũ sau khi latest setup đổi.
- Manual khai báo chỉ là ý định, không có xác nhận Human; test tương lai cho event Human phải mô phỏng confirmation qua injectable I/O và kiểm danh tính chỉ là tự khai, không chạy lệnh Human thật. Kiểm đường approve thường và combined/hotfix không ghi một phần event khi từ chối.
- E2E fixture project tự viết rule: base không vi phạm, setup probe và phê duyệt bằng test doubles, delivery có SQL trực tiếp ở `src/app.ts`; đúng tool chạy trên delivery và gate đỏ, output nêu file/rule. Thử allow-list migration và SQL hợp lệ trong store; fixture không làm rule thành policy hardcode APOS.
- Regression: project chưa khai constraint vẫn chạy như trước, report nêu coverage unknown; không dùng full check đồng thời worker khác. Đo log/report và kiểm format, lint, deps, typecheck, test phù hợp khi triển khai; `npm run check` trước mỗi commit theo AGENTS.

## 10. Đánh giá lát chỉ đọc và lộ trình an toàn hơn

**Đề nghị hoãn triển khai công cụ tạm.** Trường hợp có ích có thật nhưng hẹp: trước khi duyệt setup mới, người vận hành đã có một danh sách constraint được chuẩn bị riêng có thể đối chiếu D3 với tool trong setup tại một commit, phát hiện họ quên mapping hoặc gõ sai scope. Tuy vậy danh sách này không tồn tại trong luồng APOS, phải tự đưa vào ở từng lần chạy, không được gắn vào approval, không tự nhắc người duyệt và không theo Goal sang assurance report. Vì thế nó không giải quyết nguyên nhân của #96: gate xanh vẫn có thể khiến người vận hành tưởng constraint được bảo vệ, nhất là khi lần sau họ không chạy công cụ hoặc cung cấp danh sách thiếu. Chưa có bằng chứng người vận hành có danh sách tạm này hay sẽ chạy bước riêng đều đặn. Không nên thêm một API tạm và định dạng input để giải một vấn đề vận hành chưa được xác nhận; #96 tiếp tục mở.

Nếu Lead xác nhận nhu cầu dùng một lần là đủ, phương án có thể review trước khi quyết định làm là lệnh riêng minh bạch như `apos setup inspect-constraint-mappings --commit <rev> --input <file|->`; tên và hợp đồng chỉ là đề xuất, chưa có implementation. Người vận hành đưa JSON/YAML tạm qua stdin hoặc file mà họ quản lý; lệnh không tự dò sidecar, không ghi setup, journal, event hay artifact và không tham gia `probe`/`approve`. Khác `setup probe`, lệnh không chạy tool. Output luôn mở đầu «kiểm tra thủ công danh sách được cung cấp; không đầy đủ; không là probe, gate hay xác nhận Human» và nêu commit đầy đủ, hash setup theo `setupSha256`, hash input, số mục và warning; output không được gọi `verified`, `enforced` hoặc `coverage complete`. Chỉ so mapping, không suy đoán ADR, không đọc nội dung source, không xác nhận agent đã đọc.

Input đề xuất là danh sách `{ id, source, required, mapping?: { part, layer, tool } }` với ID duy nhất, chuỗi không rỗng, layer hợp lệ; lookup theo bộ ba, không tách chuỗi bằng dấu chấm, `system` là scope riêng. Mục bắt buộc thiếu mapping và bất kỳ mapping sai part/layer/tool nào phải nêu chính xác ID và lý do; mapping tồn tại chỉ cho biết `đã khai trong setup`, không cho biết tool đã chạy hay phù hợp, `when`/floor/reduction có thể khiến nó không chạy. Nguồn là tham chiếu do người dùng cung cấp, không phải nội dung được pin hoặc xác minh. Danh sách rỗng hoặc vắng phải báo `không có constraint được cung cấp; độ phủ không xác định`, không báo «0 vấn đề» như thể đầy đủ.

Để tránh hiểu nhầm provenance, resolve revision thành commit Git đầy đủ, đọc `.apos/project.yaml` **từ commit** một lần và tính hash chuẩn; không lấy setup từ working tree hay mặc định `latest`. Với Goal đã pin, nếu hỗ trợ lựa chọn Goal thì phải resolve từ approval history, xác thực version/hash/commit như `loadPinnedSetup`, báo lỗi nếu mất commit hoặc lệch hash; không tự chọn setup mới hơn. Với setup chưa approve, bắt buộc dùng `--commit` và ghi rõ `chưa chứng minh đã approve`; không gọi đó là pinned setup. Version 1 là không có setup: mọi mapping không thể kiểm, báo unknown và dừng đối chiếu; version 2 parse như hiện tại; version khác từ chối. Hash input chỉ nhận diện byte input tại thời điểm kiểm, không chứng minh danh sách đủ hay người nào cung cấp. Không chấp nhận symlink/file tùy tiện làm provenance cho setup đã pin.

**Secrets và output:** input có thể chứa thông tin nhạy cảm; không nhận nội dung qua argv hay log, không in raw file, source, mô tả hay command của tool; lỗi parse chỉ nêu vị trí và loại lỗi, không lặp nội dung. Chỉ xuất ID/scope sau khi kiểm soát ký tự điều khiển và chiều dài, cân nhắc ID cũng nhạy cảm; stdout/stderr có thể bị terminal/CI lưu nên người vận hành chịu trách nhiệm kênh nhận. Không tự tạo file tạm, không lưu input hay kết quả; nếu người dùng tự chuyển hướng stdout đó là bản sao do họ quản lý. Hash không mã hóa dữ liệu và không phải bảo vệ bí mật; với input ít lựa chọn có thể đoán từ hash, nên không in hash trừ khi người dùng cần provenance và hiểu rủi ro, hoặc cân nhắc bỏ hash trong UX cuối. Dữ liệu người dùng chỉ được xử lý trong tiến trình, không gọi mạng.

Test nếu phương án tạm được phê duyệt: fixture repo commit A/B và working tree khác nhau; hash CRLF, revision sai và commit thiếu; Goal pin cũ sau khi latest thay; hash pin sai; v1, v2, version lạ; ID trùng, lỗi YAML/JSON, part/layer/tool thiếu, tool ID chứa dấu chấm và hai part trùng tool ID; danh sách rỗng; flag-gated tool tồn tại nhưng không được gọi đã chạy; input có secret và ký tự điều khiển không xuất raw; không có ghi vào Git tree, journal, artifact hoặc tạo event; không chạy tool; hai lần gọi cung cấp danh sách khác nhau được gắn đúng input và không suy ra tính đầy đủ. Các test này không thay Human APOS thật và không chứng minh #96 đã hoàn tất.

| Lựa chọn | Giá trị | Giới hạn / quyết định |
|---|---|---|
| Đối chiếu tạm chỉ đọc | Phát hiện lỗi gõ và thiếu mapping trước một lần review có chủ đích. | Không nhắc khi bỏ qua, không bền vững hay theo Goal; hoãn tới khi có nhu cầu vận hành thực. |
| Cảnh báo chung không cần danh sách | Có thể nhắc mọi gate xanh không chứng minh mọi ADR. | Không xác định được D3 hay mapping; đây là thay đổi thông điệp độc lập, cần xem report hiện có trước khi đề xuất. |
| Danh mục bền vững trong format tương lai | Có thể làm nền cho báo cáo theo pin và quyết định Human. | Chỉ sau rollout tương thích và policy, không được giả định reader/writer cũ an toàn. |

**Rollout dài hạn:** (1) Trước hết phát hành guard cho writer mới, đặc biệt `draft --force`, từ chối mọi schema version không biết trước khi ghi; test YAML/JSON, file thiếu, malformed, force và không force, cùng path bị gián đoạn. Guard không thay đổi binary đã phát hành. (2) Kiểm kê tất cả binary, automation, client và writers bên ngoài, cập nhật hoặc khóa đường ghi của chúng, xác minh bằng fixture thực tế và có backup/commit Git độc lập có thể khôi phục; không thể chứng minh tất cả nếu chưa biết client ngoài repo. (3) Chỉ khi điều kiện rollout được Human/Lead chấp thuận mới cân nhắc schema mới, pin provenance, replay và tương thích event; client cũ phải từ chối đọc thay vì rơi về v2, và phải kiểm tra writer được nâng cấp không ghi đè unknown version. (4) Trước rollback, ngăn mọi writer cũ ghi trên repository đã chứa format mới; dùng binary mới để xuất/backup và kiểm chứng khôi phục, hoặc roll-forward. Không xóa event hash-chain để giả lập rollback. Binary cũ vẫn có thể được chạy ở máy khác hoặc qua script: không thể sửa hay đảm bảo nó tuân guard từ phiên bản mới, nên cần kiểm soát phát hành/quyền ghi và kế hoạch phục hồi thực tế. #56 vẫn cần bảo vệ rule và so fingerprint; #57 vẫn cần quyết định Human/risk và liên kết test.
