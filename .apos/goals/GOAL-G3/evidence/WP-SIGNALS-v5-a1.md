# WP-SIGNALS v5 attempt 1

apos-core: e584144aec5c5784

reviewedHead: cbe9c2da7201205663e61cf8c5a7d81c16b44afc

## Controller finding

The dispatch reported `CHK-2 fail: exit 1 on delivery`. The controller artifact currently available for this finding is `C:/Users/thien/.apos/projects/apos-2b3de11b559d/artifacts/GOAL-G3/WP-SIGNALS-00313909-162f-4b06-af31-038c93219a49/CHK-2-delivery-1.log`, for commit `78f085a810dfaf32495d016ee9b506c99e9531e6`: `prettier` was unavailable in the clean gate worktree before any tests ran. The independent reproduction and subsequent `npm ci` verification are documented in `WP-SIGNALS-v4-a1.md`. Lead reported PR #37 (`a798755`) repaired gate dependency preparation; read-only inspection of the installed `dist/app/gate-workspace.js` confirms the new linking/install logic. The only package gate record present in the controller journal at review was the original red v3 gate; I did not find a fresh controller gate result for cbe9c2d and do not claim one. The controller must perform its own gate on this delivery.

## Acceptance and scope

- SIG-1: captured 1.4.265 worker-show records contain `input_accepted`. A disposable structured worker was started on a scratch repo and did not reproduce `turn_start_unobserved`; the exact trial and [Orca source for the unobserved stage](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/worker-start-readiness-settlement.ts#L111) are documented in `WP-SIGNALS-v3-a1.md` as the v5 contract permits.
- SIG-2 and SIG-3: tests parse real quota and stopReason escalation fixtures, including through the adapter for the matching dispatch.
- SIG-4: tests use `worker-show-ask.json` and `inbox-ask.json`, both captured from Orca 1.4.265, to check `input` attention and a matching Run question. Different or unknown dispatches do not acquire that question; existing agentWait and waitingOnHuman signals remain supported.
- SIG-5: the adapter reads only the JSON draft property from `terminal read --screen`; tests cover a present draft, ignoring tail text, and safe failure when a terminal is unavailable. A nonempty PTY draft was not captured in the structured-session trial, so that test input is synthetic; the [Orca terminal contract](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/shared/terminal/runtime/runtime-terminal-contracts.ts#L209) and attempt are documented in the prior report.
- SIG-6: `npm run check` at reviewedHead exited 0 with 60 test files and 407 tests. The controller's fresh-checkout gate is pending and is not represented as passed here.

The files changed from the recorded base are within WP-SIGNALS scope, apart from the explicitly required delivery reports. No code, dependency, test oracle or product decision changed during this attempt. The v3 report records the Lead-approved `input`/question/draft interpretation, real capture provenance, and cleanup; the v4 reports record the gate setup investigation and subsequent Lead resolution.

## Verification

At reviewedHead, `npx vitest run src/runtime/orca/signals.test.ts src/runtime/orca/adapter.test.ts` exited 0 (41 tests), `npm run check` exited 0 (407 tests), and `git diff b84d131 HEAD --check` exited 0. An independent Node check directly parsed the two raw captured records and verified that the question's payload dispatch matches the worker-show dispatch and that its projection contains input attention; it exited 0. The self-review included the scope and complete diff from the base, the previous reports, the prior controller log, and the currently installed gate preparation code.

## Remaining

none within WP-SIGNALS. The controller must independently rerun CHK-2 at the report commit; the unreproduced nonempty PTY draft and unobserved stage remain transparently documented limitations, not fabricated records.
