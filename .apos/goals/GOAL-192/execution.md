# EXEC-192 v3: solo-phased

Một owner chịu trách nhiệm xuyên suốt wait observation, journal replay và read surfaces; Tester độc lập khóa acceptance trước implementation, theo thiết kế reader-first, writer mặc định tắt. Reader works even when writing is disabled. Operator enables ready projects via wait-writer.json in that project controller home with enabled true; absent or invalid configuration disables writing. Disable through enabled false. The two wait commands take the approved documented arguments.

```json
{
  "id": "EXEC-192",
  "version": 3,
  "goalId": "GOAL-192",
  "goalVersion": 2,
  "mode": "solo-phased",
  "approach": "Một owner chịu trách nhiệm xuyên suốt wait observation, journal replay và read surfaces; Tester độc lập khóa acceptance trước implementation, theo thiết kế reader-first, writer mặc định tắt. Reader works even when writing is disabled. Operator enables ready projects via wait-writer.json in that project controller home with enabled true; absent or invalid configuration disables writing. Disable through enabled false. The two wait commands take the approved documented arguments.",
  "risks": [
    "Journal mới làm reader cũ fail closed; test cursor và rollback với binary cũ thật trên fixture cô lập.",
    "Cạnh tranh append/retry phải giữ nguyên event log và policy; không sửa locked tests hay infra.",
    "Goal #191 có thể chạm gate workspace và tầng chuẩn bị; so exact base, scope và bằng chứng trước khi chốt."
  ],
  "baseCommit": "6438fffab118f5802f4407b15612095a383e2a52",
  "sourceSha256": "569aae35daf378a9ee664bf83c1ab10aa41e409c6eb21db63a6bbc01bcb8490b",
  "rationale": "Một slice chịu trách nhiệm chung cho journal, CLI, UI và compatibility; các phần có cùng contract và cần cùng bằng chứng, tách package sẽ tăng rủi ro trùng giao diện mà không tạo deliverable độc lập.",
  "sharedPaths": [],
  "paths": [
    "src/domain/wait*.ts",
    "src/domain/transitions.ts",
    "src/domain/unknown-events.ts",
    "src/domain/event-stream.ts",
    "src/app/wait*.ts",
    "src/app/events.ts",
    "src/store/journal.ts",
    "src/store/readonly-journal.ts",
    "src/store/wait*.ts",
    "src/ports/goal-repository.ts",
    "src/cli/commands/wait*.ts",
    "src/cli/commands/goal.ts",
    "src/cli/commands/events.ts",
    "src/cli/context.ts",
    "src/cli.ts",
    "src/ui/read-model.ts",
    "src/ui/server.ts",
    "src/ui/page-detail.ts",
    "src/ui/page-client.ts",
    "src/ui/page-elements.ts",
    "src/ui/wait*.ts",
    "src/e2e/issue-192-*.ts",
    "src/ui/issue-192-*.test.ts",
    "src/domain/wait*.test.ts",
    "src/app/wait*.test.ts",
    "src/store/wait*.test.ts",
    "src/cli/*wait*.test.ts",
    "schemas/events-v1.schema.json",
    "docs/guide.md",
    "docs/design/appetite-wait-accounting.md",
    "docs/drafts/issue-192/**",
    ".apos/goals/GOAL-192/tests.json"
  ],
  "stubPaths": [],
  "entries": [
    "apos CLI: wait start/end; goal show/list; events; package submit (isolated fixtures only)",
    "GET /api/goals/<goal-id>/waits on loopback; existing /api/goals/<goal-id> unchanged structurally"
  ],
  "acceptanceMapping": [
    {
      "acceptanceId": "AC-1",
      "verification": "CHK-NEW: public CLI start/end input, scoped observations và authorization hiện hữu"
    },
    {
      "acceptanceId": "AC-2",
      "verification": "CHK-NEW: CLI retry, race, restart và correlation"
    },
    {
      "acceptanceId": "AC-3",
      "verification": "CHK-NEW: CLI/HTTP scope union, lifecycle và package occurrence"
    },
    {
      "acceptanceId": "AC-4",
      "verification": "CHK-NEW: CLI/HTTP invalid history, clock và unknown/legacy"
    },
    {
      "acceptanceId": "AC-5",
      "verification": "CHK-NEW: CLI và HTTP/browser wait panel, L4 accessibility"
    },
    {
      "acceptanceId": "AC-6",
      "verification": "CHK-NEW: public submit policy với wait so baseline"
    },
    {
      "acceptanceId": "AC-7",
      "verification": "CHK-NEW: project writer-off, binary reader mới/cũ, stream cursor và rollback"
    },
    {
      "acceptanceId": "AC-8",
      "verification": "CHK-KEEP: policy hiện có không wait stays-green trên base và delivery"
    },
    {
      "acceptanceId": "AC-9",
      "verification": "CHK-KEEP: show/list JSON, detail/metrics và cursor lịch sử stays-green"
    },
    {
      "acceptanceId": "AC-10",
      "verification": "CHK-MANUAL: operator checklist reader-first và bằng chứng inventory"
    }
  ],
  "verificationStrategy": "Independent Tester before code: L2 red-green AC-1..7 and stays-green AC-8..9 through declared public entries, map report IDs in tests.json; AC-10 manual. Setup v1 floor and risk checks remain mandatory, UI L4 browser trigger and separate UI evidence, old-reader/cursor/rollback against isolated real binaries and journal; lock tests first and gate the exact descendant delivery. Black-box CLI and loopback entry tests use public child processes and pre-generated synthetic fixture data, so no stub or production wiring changes are needed by Tester.\n\nDetailed contract and Tester protocol:\nProposed minimal explicit GET /api/goals/<goal-id>/waits contract (HOW v2; caller GET only): HTTP 200 application/json UTF-8 on readable nonlegacy Goal, one journal snapshot and one asOf captured at request start, exact fields below; UTC ISO milliseconds, JSON null means unknown, not zero. No asOf query override, since that would be a new public production time-control feature. Example:\n{\"schemaVersion\":1,\"goalId\":\"GOAL-192\",\"selectionEventId\":\"sel-1\",\"asOf\":\"2026-12-10T03:51:00.000Z\",\"coverage\":\"partial\",\"goal\":{\"recordedMinutes\":581,\"intervals\":[{\"waitId\":\"11111111-1111-4111-8111-111111111111\",\"scope\":\"goal\",\"reason\":\"external-grant\",\"by\":\"lead\",\"note\":\"account grant\",\"startedAt\":\"2026-12-09T18:10:00.000Z\",\"endedAt\":\"2026-12-10T03:51:00.000Z\",\"status\":\"resolved\",\"endBy\":\"lead\",\"endNote\":\"granted\"}]},\"packages\":[]}\nFor package scopes use packages:[{\"packageId\":\"WP-A\",\"occurrenceId\":\"<package-creation-event-id>\",\"recordedMinutes\":30,\"intervals\":[...]}]; each interval scope is \"package:WP-A\"; status open has endedAt/endBy/endNote null, clipped unresolved uses status \"period-ended\" and endedAt = cutoff, endBy/endNote null, cancelled/resolved match explicit end. Package occurrence ID must identify the original creation, not a recreated package with same name; Solo WP-MAIN occurrence derives from event that creates it. Provide goal.recordedMinutes null and [] when no Goal waits recorded, even if package waits exist; each scope has null when affected interval invalid and retain valid intervals separately; coverage always \"partial\" for interpretable recorded data, \"unknown\" for absent/legacy/unusable wait data, no claim of full coverage. Include per-scope error string/null to explain unknown (goal.error and packages[].error); add \"error\":null to the success example above. Human UI labels distinguish recorded partial from actual unknown and never compute working time.\n\nRecommended public behavior: nonexistent id 404, invalid id 400, unreadable or unknown-event Goal 409 following existing /api/goals/<id> behavior, no bypass; readable legacy response 200 with selectionEventId null, coverage unknown, goal {recordedMinutes:null,intervals:[],error:\"legacy history\"}, packages [], asOf current; endpoint-specific failure renders wait panel unavailable while existing readable detail stays visible. Historic/invalid Goal event log must retain existing fail-closed handling rather than fabricating 200. Old detail route stays structurally unchanged except its existing timeline naturally exposes new event types; CLI goal show --json/list JSON remain unchanged.\n\nSynthetic public event envelopes for test-owned hash-chained fixture (not new production ingest API), using stable distinct event IDs and exact UTC timestamps:\n{\"id\":\"<deterministic UUID S>\",\"goalId\":\"GOAL-192\",\"type\":\"wait-started\",\"at\":\"2026-12-09T18:10:00.000Z\",\"data\":{\"waitId\":\"11111111-1111-4111-8111-111111111111\",\"selectionEventId\":\"sel-1\",\"scope\":\"goal\",\"reason\":\"external-grant\",\"by\":\"lead\",\"note\":\"account grant\"}}\n{\"id\":\"<deterministic UUID E>\",\"goalId\":\"GOAL-192\",\"type\":\"wait-ended\",\"at\":\"2026-12-10T03:51:00.000Z\",\"data\":{\"waitId\":\"11111111-1111-4111-8111-111111111111\",\"resolution\":\"resolved\",\"by\":\"lead\",\"note\":\"granted\"}}\nUUIDv5 namespace `6ba7b811-9dad-11d1-80b4-00c04fd430c8` and UTF-8 name `<goalId>/<W>/start` or `<goalId>/<W>/end` yields reproducible distinct S/E; preserve correlation through retries, compare business payload excluding generated at before state validation under journal lock; conflict on differing payload. selectionEventId points to real selection in same valid Goal replay; examples must use legal Goal data and real SHA chain prev/hash = SHA256(prev + JSON.stringify(event)) as src/store/event-log.ts:102; do not append bare JSON or fake supported CLI ingest. Test generator creates scratch controller with synthetically valid existing history and chained records, isolates APOS_HOME and project, never touches authoritative journal. Existing stream index includes raw events and anchors; verify on real CLI using initialized scratch stream and resume cursor, not internal reducer.\n\nClock: Node v24.23.0 observed. Test-owned temporary CJS preload via NODE_OPTIONS=--require <absolute-path> for each spawned CLI or UI process can replace global Date with a Date subclass preserving `new Date(...args)`, `Date.parse`, `Date.UTC`, `instanceof`, and `Date.now()`; only no-argument Date and Date.now return fixed epoch from test env, and set APOS_NOW to same ISO for goal show deadline clock. Spawn separate processes with a fixed asOf for each scenario, including CLI start/end and UI, do not freeze parent/test runner timeout clock; real timers remain real. Existing app/events.ts uses new Date(), UI read-model uses new Date(), and CLI currentTime uses APOS_NOW for goal show only, so APOS_NOW alone is insufficient. Each request should capture asOf once and share it internally with computation; matching fixed process clock makes same instant for separate CLI/UI reads. Preload is test-owned `src/e2e/issue-192-*.ts` helper or generated .cjs in OS temp, never shared infra; validate Node preload with smoke test and platform quoting before lock. This is a recommendation, not a production clock API or a claim it has been run.\n\nAC-5 accessible UI panel contract (HOW v3): In Goal detail, expose one named accessible region for recorded waiting information, role=region, accessible name “Recorded waiting time” (English) or “Thời gian chờ đã ghi” (Vietnamese); visible heading may supply the accessible name. Choose one locale at a time; surrounding sentences, formatting, capitalization and timestamp display are free to localize, and the panel need not have a specific DOM tag, CSS class or id. It is reachable and readable with keyboard and accessibility tree after any necessary disclosure is opened. Place it near existing operational facts in Goal detail; the existing wall-clock fact remains independently discoverable in “Chi tiết vận hành” under its existing “Wall time since selection” label, and is not required to be inside the wait region. Its 591-minute example is read from that existing labeled fact; 581 belongs to the wait region. Do not assert geometric placement or exact prose.\n\nFor a successful wait response, within that region expose current selection/period and asOf, the recorded Goal amount with scope and partial/unknown coverage, and each available package identifier, scoped recorded amount and open/closed outcome. The overnight fixture shows 581 recorded minutes, asOf 2026-12-10T03:51:00.000Z (equivalent readable local presentation acceptable), and an understandable statement that recording is partial and unobserved waiting is unknown; do not state the remaining 10 minutes are productive work. Package/open/resolved assertions are made within the region and reflect the current endpoint snapshot, not body-wide text. No recorded Goal wait is unknown even if package waits are present; no zero-as-total. In a stale-data scenario, after a successful response, an endpoint failure replaces the panel value with an accessible unavailable message (English “unavailable” or Vietnamese “không khả dụng” or an equivalent localized clear message), removes/hides the previous recorded numbers and does not present zero as wait data; the rest of readable Goal detail including the separately labeled wall-clock remains usable. Do not infer journal is readable from endpoint failure: existing fail-closed behavior remains when the Goal itself cannot be read. The same asOf/snapshot must drive the wait details already defined in HOW v2; no obligation to put wall clock in the region or to freeze/cross-compare independent HTTP requests except in a fixed-clock test fixture.\n\nTester: query by accessible role and one of the two named locale labels, open “Chi tiết vận hành” as required to find the separate wall-clock fact, and check content semantically within the wait region with locale-aware matching; assert keyboard accessibility and preserve other readable detail. Test endpoint failure after an earlier successful response with deliberately distinctive recorded values, then verify those values are absent from that region and no zero is displayed as a computed wait; zero elsewhere or as part of timestamps is not a failure. In unreadable-journal fixture assert existing fail-closed semantics, not a fabricated panel. Use L4 setup-v1 Chromium plus public HTTP/CLI cases, prove assertion-red on base and preserve stays-green baseline cases. These are presentation/observability clarifications of AC-5, not a new Goal or permission to edit test locks."
}
```
