# WP-SUPERVISE v4 attempt 1

apos-core: e584144aec5c5784

reviewedHead: 9d9ff1672c8872046543780fdf0f4ed1fc8f8f51

## Delivery and decisions

The v3 implementation remains in place: supervision consumes agent-signals@v1, creates notices for unobserved start, quota, stop, waiting and unsent draft, and retains the 15-minute idle watchdog; APOS no longer sends input or interprets terminal tail text. V4 fixes a false stalled notice: `input_accepted` is treated as overdue only when both the dispatch age and Orca-reported continuous idle age are at least one minute. A working activity, an unknown idle age, or an age below the threshold does not establish an overdue start. The decision was recorded with `apos decision record GOAL-G3`. If Orca cannot report idle, an overdue `input_accepted` alone is not reported; `turn_start_unobserved` and a nonempty draft still produce a notice. This conservative reading avoids treating a captured, actively working worker as stalled.

The prior decision for Solo and planning Lead remains in force: new notices apply to the scoped supervisor; the existing Solo escalation and planning Lead question notices count for AC-4/AC-5. Wiring the new notice kinds into controller.ts and lead.ts is backlog. No production file outside the package scope was changed. The v3 report is retained in the delivery history and its earlier CHK-4 remaining item is superseded by the v4 blocker resolution described below.

## CHK-4 evidence under v4 resolution

The [Orca 1.4.265 source](C:/Users/thien/AppData/Local/Programs/orca/resources/app.asar.unpacked/out/cli/orchestration/workers/worker-start-agent-view.js:8) recognizes `turn_start_unobserved` as an unobserved turn start and says not to resend. `src/app/watch-signals.test.ts` reconstructs that stage on a captured worker-show record, runs it through the actual OrcaRuntime and watchDispatch, and asserts a stalled notice and no terminal send. This is a reconstructed record, not a live capture of that stage.

The same test uses the unmodified captured `worker-show-full.json` with real `input_accepted` and its matching concise `worker-show.json` with `activity: working`; even after two minutes it asserts no stalled notice. It also tests synthetic idle ages on that real full record: unknown, 59 seconds idle, and 59,999 ms dispatch age do not notify, while one minute for both ages does. These simulated ages are not presented as live observations. CHK-1 independently confirms no production TypeScript command calls `terminal send`.

The previous scratch attempt is preserved in `WP-SUPERVISE-v3-a1.md`: first `worker-start` returned `repo_not_found` before registration, then real scratch worker `ctx_432ac6ce9490` returned `ready` and completed, with `worker-show` later showing `settled`; no genuine unobserved start was reproduced. Two controller ticks in a plain terminal returned empty arrays and scratch inbox was clean, but no APOS Goal supervised that worker, so those ticks do not demonstrate an end-to-end notice. The human's v4 blocker resolution explicitly accepts the fixture/source reconstruction and CHK-1 in place of building a scratch Goal. The scratch repo remains untracked at `.scratch-g3/` from that attempt.

## Review and checks

- `git merge-base --is-ancestor dc76c420c14ec23b683428ea8fa66bacf8158102 HEAD`: exit 0; the verified dependency is an ancestor.
- At reviewedHead, `npm run check`: exit 0, 62 test files and 410 tests passed, including format, lint, dependency rules and typecheck.
- At reviewedHead, the exact CHK-1 Node scan: exit 0; `git diff b9bbc19 9d9ff16 --check`: exit 0.
- `npx vitest run src/app/watch-signals.test.ts src/runtime/orca/signals.test.ts`: exit 0, 12 tests passed. The new v4 regression test failed before the fix on the real working fixture and passed after it.
- Reviewed the full package diff from b9bbc19, including changed tests and the previous evidence report. Existing screen and Enter tests were removed or replaced because AC-1, AC-3 and AC-6 prohibit the behavior they expected; the controller test accounts for the additional non-consuming mail peek. New tests call the real parser, adapter and supervisor against fixture inputs rather than mocking those functions.
- The v4 contract's normalized SHA-256 matched `87b60a4ef3818bcd309613e6b99ac73c91d7bd6d71fe2a356e4bbe3cd5727e49`.

Independent CHK-5 review is for the Goal reviewer and has not been performed in this owner session. A real `turn_start_unobserved` occurrence and live inbox notice were not observed; the approved substitute is documented above.

## Remaining

none
