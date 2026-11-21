# WP-SIGNALS v4 attempt 1

apos-core: e584144aec5c5784

reviewedHead: 78f085a810dfaf32495d016ee9b506c99e9531e6

## Follow-up

The Lead subsequently reported that APOS PR #37 (a798755) fixed dependency setup in the controller gate. See `WP-SIGNALS-v4-followup.md` for the follow-up verification; the original failure below remains historical evidence, and the controller will rerun CHK-2.

## Result

The controller's CHK-2 failure is reproducible and is caused by the gate environment, not a failing package test. The controller log `C:/Users/thien/.apos/projects/apos-2b3de11b559d/artifacts/GOAL-G3/WP-SIGNALS-00313909-162f-4b06-af31-038c93219a49/CHK-2-delivery-1.log` records `prettier is not recognized` at `npm run format:check`, before lint, typecheck or tests. `GitWorktreeFactory.checkout` in `src/app/gate-service.ts` creates a fresh detached worktree and `runMany` immediately runs `npm run check` there; ignored `node_modules` is absent and no `npm ci` runs. The gate setup, check definition, and `package.json` are outside this package's scope, so no unrelated code was changed. A technical blocker and escalation were sent for the controller to provide or authorize a fix.

An independent scratch export of exactly 78f085a reproduced the same failure under `cmd.exe` with no node_modules: `npm run check` exited 1 with `prettier is not recognized`. After `npm ci` exited 0 in that export, `npm run format:check` exited 0. The reproduction export was removed after verifying its absolute path under the temporary directory. On the actual owner worktree, where dependencies are installed, `npm run check` exited 0 at reviewedHead (60 test files, 407 tests); `npx vitest run src/runtime/orca/signals.test.ts src/runtime/orca/adapter.test.ts` exited 0 (41 tests); `git diff b84d131 HEAD --check` exited 0.

## Package acceptance and evidence

- SIG-1: real 1.4.265 `worker-show-full.json` and `worker-show-ask.json` show `input_accepted`. `turn_start_unobserved` did not reproduce when the disposable structured worker started; the attempt and [Orca v1.4.265 source](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/main/runtime/rpc/methods/orchestration/worker/start/readiness/worker-start-readiness-settlement.ts#L111) are recorded in the prior report.
- SIG-2 and SIG-3: the captured escalation fixtures cover quota and stopReason; targeted tests pass.
- SIG-4: `worker-show-ask.json` and `inbox-ask.json` are real records, and targeted tests verify input attention, the matching question dispatch, and cross-dispatch exclusion.
- SIG-5: tests verify reading the JSON `draft` field from `terminal read --screen`, ignoring screen tail, and safe handling of read failure. A real nonempty PTY draft was not reproduced; the test value is synthetic and the [Orca v1.4.265 contract](https://github.com/stablyai/orca/blob/e64e561738d8d465ab459e7e3f9e46d08b6396ea/src/shared/terminal/runtime/runtime-terminal-contracts.ts#L209) is cited in the prior report.
- SIG-6: green in the prepared owner worktree, red in the controller's clean gate checkout until dependencies are provisioned.

No decisions or test oracle changes were made during this attempt. The preceding report `.apos/goals/GOAL-G3/evidence/WP-SIGNALS-v3-a1.md` documents the actual captures, disposable worker cleanup, owner-approved interpretation, source evidence, and prior self-review. The full changed-file list from the base is limited to the package scope plus prior required delivery reports. The prior real nonempty PTY draft and unobserved turn remain unverified; no fabricated fixture is claimed.

## Remaining

- The controller must make `npm run check` runnable in a fresh gate checkout with the pinned dependencies, or authorize an appropriate change to the check/setup outside this WP. Rerun CHK-2 on the delivered commit after that change.
