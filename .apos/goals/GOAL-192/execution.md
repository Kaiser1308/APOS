# EXEC-192 v1: solo-phased

Một owner chịu trách nhiệm xuyên suốt wait observation, journal replay và read surfaces; Tester độc lập khóa acceptance trước implementation, theo thiết kế reader-first, writer mặc định tắt. Reader works even when writing is disabled. Operator enables ready projects via wait-writer.json in that project controller home with enabled true; absent or invalid configuration disables writing. Disable through enabled false. The two wait commands take the approved documented arguments.

```json
{
  "id": "EXEC-192",
  "version": 1,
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
  "verificationStrategy": "Independent Tester before code: L2 red-green AC-1..7 and stays-green AC-8..9 through declared public entries, map report IDs in tests.json; AC-10 manual. Setup v1 floor and risk checks remain mandatory, UI L4 browser trigger and separate UI evidence, old-reader/cursor/rollback against isolated real binaries and journal; lock tests first and gate the exact descendant delivery. Black-box CLI and loopback entry tests use public child processes and pre-generated synthetic fixture data, so no stub or production wiring changes are needed by Tester."
}
```
