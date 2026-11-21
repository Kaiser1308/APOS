# WP-SIGNALS v2 attempt 1

apos-core: e584144aec5c5784

reviewedHead: 6648eca8f81550d77c6eb3e9e5027053d30de5d1

Restored c310ae5 as 708cf67 and exposed parsed worker and dispatch-filtered escalation signals through RuntimeObservation. The caller supplies the Run messages it already read to inspect; no mail is consumed and supervision was not changed. Unknown or malformed individual worker fields are treated as absent. The real escalation fixtures establish the payload format and the existing full worker fixture establishes input_accepted; the other worker values in the unit test are synthetic.

Decisions: Keep the Run mail as an optional inspect argument to avoid an additional read or changing current supervision behavior; filter by payload dispatchId to prevent cross-worker attribution. Preserve raw JSON for agentWait and draft because their real nonempty shapes were not observed. Treat missing fields as unknown, and report quotaExhausted false when no matching quota escalation is supplied. The alternative of automatically peeking mail would add an external call and change failure behavior; a false negative is possible if the caller does not supply the Run mail.

Verification: `npm ci` exited 0. `npx vitest run src/runtime/orca/signals.test.ts src/runtime/orca/adapter.test.ts` exited 0 (37 tests). `npm run check` exited 0 on the final code tree (60 files, 403 tests); `git diff b84d131 --check` exited 0. At 6648eca, `npx vitest run src/runtime/orca/signals.test.ts` exited 0; the full check ran on the identical code tree immediately before that commit. At 5868ed3, `npm run check` exited 0. Self-review inspected the complete diff against b84d131, the captured mail payloads and the existing worker-show fixture; all changed code and fixtures are within package scope. The APOS checkpoint and decision commands were not run because the brief supplied no CLI path or command invocation, and the core forbids searching for it.

Unverified: true Orca 1.4.265 worker-show records containing turn_start_unobserved, agentWait, waitingOnHuman or draft were not available. The synthetic test demonstrates parsing assumptions but cannot establish their actual shape or provenance; no claim is made that SIG-1 is fully met. No manual supervisor notice checks were performed because they belong to WP-SUPERVISE.

## Remaining

- Capture genuine worker-show --full records with the missing signal values and verify or correct the parser and tests against them (SIG-1, SIG-4, SIG-5).
