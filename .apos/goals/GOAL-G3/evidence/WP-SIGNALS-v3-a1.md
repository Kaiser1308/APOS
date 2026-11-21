# WP-SIGNALS v3 attempt 1

apos-core: e584144aec5c5784

reviewedHead: f00c6ffa3c360d22c585db33197c7f67c611576e

## Result

The Lead resolved the initial technical blocker: `projection.attention` containing `input`, or a Run question matching the dispatch, establishes waiting on a human; draft is read from the JSON `draft` field of `orca terminal read --screen`. The adapter implements these signals while retaining agentWait and waitingOnHuman, and never interprets terminal tail text for the new draft signal. Run messages must be supplied to `inspect` by the caller; supervision remains unchanged for WP-SUPERVISE. The earlier technical blocker was recorded and resolved by the Lead, who authorized this interpretation and the source-backed exception for an unreproduced `turn_start_unobserved`.

## Capture and attempted reproduction

- `orca --version` returned 1.4.265. Created an isolated temporary Git repo, `orca orchestration run-create`, and `worker-start --worktree new-top-level --agent codex --setup skip`; actual launch selected `gpt-6.1-terra` and returned `ready`, `input_accepted`, `turnStart: observed`.
- The worker called `orca orchestration ask` and sent question `msg_2abe206fe4ac`. The saved `worker-show-ask.json` is the unedited full worker-show response for `ctx_c1635b447125` taken after the question, and `inbox-ask.json` is the unedited full inbox response confirming that same dispatch and question. `projection.attention` contains `input`, but `observation.agentWait` is absent and concise worker-show reported `waitingOnHuman: "unknown"`; an input attention category alone is not proof of a human-only wait.
- Attempted draft inspection with `orca terminal read --terminal structworker_9c71bb47-cc34-49a0-9932-02aff7c060b2 --json`; the structured session returned transcript lines and no draft. This worker was created using the user's structured-session mode, so an unsent terminal composer could not be created or observed in this trial. The start was observed, so `turn_start_unobserved` was not reproduced either. No synthetic record is presented as captured data.
- `worker-stop --dispatch ctx_c1635b447125` returned `closed_agent_terminal`; `orca worktree rm --worktree id:d3983873-7b33-4817-ba33-d400c7cfaa2b::C:/Users/thien/orca/workspaces/apos-g3-signal-capture-2e10eb8e/apos-g3-signals-disposable --delete-branch` returned `removed: true`. The temporary repo and temporary upstream checkout were removed after checking their absolute paths; the disposable Orca repo entry was hidden because this CLI exposes no repo remove command.

## Upstream evidence and decisions

Source was inspected at Orca tag v1.4.265, commit `e64e561738d8d465ab459e7e3f9e46d08b6396ea`:

- [`session-worker-observation.ts:49`](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/main/runtime/rpc/methods/orchestration/worker/observation/session-worker-observation.ts#L49) explicitly omits agentWait for structured workers because terminal scans cannot observe journal questions. [`worker-observation.ts:141`](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/main/runtime/rpc/methods/orchestration/worker/observation/worker-observation.ts#L141) distinguishes omitted unknown from evaluated null; [`runtime-terminal-contracts.ts:184`](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/shared/terminal/runtime/runtime-terminal-contracts.ts#L184) defines `agentWait` as `{ source, reason?, since? }`. Changed the existing synthetic test from an invented `kind` shape to this upstream shape, because SIG-1 requires the real Orca contract. The captured-record test now asserts waitingOnHuman for the Lead-approved `input` attention signal; the separate captured Run-question test checks matching and nonmatching dispatches.
- [`worker-agent-views.ts:64`](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/cli/orchestration/workers/worker-agent-views.ts#L64) shows the concise `waitingOnHuman` is `"unknown"` or a formatted string, not the boolean assumed in the synthetic compatibility test.
- [`runtime-terminal-contracts.ts:209`](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/shared/terminal/runtime/runtime-terminal-contracts.ts#L209) defines `draft?: string` on `RuntimeTerminalRead`; [`terminal-tail-read.ts:147`](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/main/runtime/terminal/output/tail/terminal-tail-read.ts#L147) places it in a terminal read response. Structured worker-show exposes `terminal: null`, so it supplies no composer text. The Lead explicitly authorized the read-only terminal-read JSON input; unreadable or absent terminal reads leave draft unknown without changing liveness.
- [`worker-start-readiness-settlement.ts:111`](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/worker-start-readiness-settlement.ts#L111) marks an unobserved turn with worker stage `turn_start_unobserved`; that path was not reproduced in this single observed start.

## Verification

`npx vitest run src/runtime/orca/signals.test.ts src/runtime/orca/adapter.test.ts` exited 0 (41 tests). `npm run check` exited 0 at reviewedHead f00c6ff (60 files, 407 tests), and `git diff b84d131 HEAD --check` exited 0. The earlier failure of the new tests preceded the implementation; one overlapping full-suite run loaded the earlier parser while the test was being changed and failed the new top-level-dispatch case, which passed in the fresh subsequent run. Lint initially flagged adapter exceeding 400 lines, so the existing worker-read fallback parsing was moved unchanged to the parse module; the final full check passed. Reviewed the full diff from the base, the captured worker-show and inbox records, and the pinned upstream source; changes are in package scope, with the previous report retained as prior evidence.

SIG-2 and SIG-3 pass using captured quota and stop mail. SIG-4 passes using captured worker-show and question mail, including a cross-dispatch negative test. SIG-5 tests the adapter against the source-defined JSON draft field, verifies that screen tail alone is ignored, and verifies that an unavailable terminal does not alter liveness; the nonempty draft test input is synthetic because the structured test worker had no composer draft. The input_accepted stage is captured, while turn_start_unobserved and a nonempty PTY draft were not reproduced; their source shapes and trial are documented above, as permitted by the Lead. The supervision notices and their integration tests remain WP-SUPERVISE work, not this package.

## Remaining

none
