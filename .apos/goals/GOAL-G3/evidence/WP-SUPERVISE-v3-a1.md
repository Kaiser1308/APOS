# WP-SUPERVISE v3 attempt 1

apos-core: e584144aec5c5784

reviewedHead: c85664bc06b785a177fc501bdf53598699ece83e

## Delivery and review

The scoped supervisor observes agent-signals@v1 and emits stalled, agent-exhausted, stopped-without-done and waiting-on-human notices, retaining the 15-minute idle fallback. The adapter no longer sends Enter or reads terminal tails for quota or composer inference; it continues to read Orca's draft field. I reviewed the complete change from b9bbc19 at reviewedHead, including tests and README. Existing tests expecting screen interpretation or Enter were removed or replaced because they contradict AC-1, AC-3 and AC-6; the new notice tests use Orca 1.4.265 captures through OrcaRuntime and watchDispatch. The controller test's expected peek count changed because supervision now peeks at Run mail.

Per the recorded blocker resolution, controller.ts and lead.ts remain unchanged; new notices apply to the scoped supervision path, while existing Solo escalation and planning Lead question notices count for AC-4/AC-5. Wiring the new notices into those other paths is backlog. The old planning-Lead screen-quota probe is disabled through the compatibility function; controller escalation handling remains in place.

## Decisions and risks

A nonempty draft or turn_start_unobserved produces stalled; input_accepted is overdue after one minute from dispatch. Orca can leave input_accepted while a turn is actually underway, so this can produce a false notice; requiring a reported idle age instead could miss an overdue start when Orca omits idle age. The latter decision supersedes the initial idle-based decision and was recorded with `apos decision record`. Waiting-on-human takes precedence while active. Each notice is deduplicated per dispatch.

## Verification

- Normalized LF SHA-256 of the two pinned skills and current package contract matched the brief exactly.
- At reviewedHead, `npm run check` exited 0: format, lint, dependency rules, typecheck and 409 tests in 62 files passed.
- CHK-1 exact Node scan at reviewedHead exited 0. `git diff b9bbc19 --check` exited 0.
- `npx vitest run src/app/watch-signals.test.ts src/app/watch.test.ts` exited 0 (8 tests); the signal test exercises fixture inputs including worker-show-ask and inbox-ask, quota and stop escalation, draft, start stages and idle.
- CHK-5 is a manual independent review; the tests are present for review and no independent reviewer has yet assessed them.

## CHK-4 scratch attempt and limits

I initialized `.scratch-g3` inside this worktree as a separate Git repo, registered it with Orca, and tried `worker-start --worktree new-top-level --repo path:... --agent codex`; the first attempt exited 1 with `repo_not_found` before registration. After registration, a real worker `ctx_432ac6ce9490` started on the scratch repo with `state: ready`, completed and reported worker_done; `worker-show --full` showed `stage: settled`, not `turn_start_unobserved`. No terminal input was sent to the worker. I initialized APOS on the scratch repo and ran two controller ticks from plain terminal `term_f2762379-2114-4709-b971-6e2e747c8e7f`: each returned `[]`, and `inbox` returned clean. Those ticks did not have a Goal bound to the worker, so they do not demonstrate the expected APOS notice or prove the complete CHK-4 scenario. Attempts to run the ticks from this worker session were refused because the controller requires a plain Orca terminal. No claim is made that an unobserved start or its notice was observed. The scratch repo remains untracked in this worktree, and Orca also created its scratch worker worktree outside it.

## Remaining

- Complete CHK-4 with an APOS Goal actually supervising the scratch dispatch, record the controller/inbox and no-send evidence, and honestly report whether a genuine `turn_start_unobserved` was reproduced.
- Independent review of CHK-5 and the input_accepted false-notice risk remains outstanding.
