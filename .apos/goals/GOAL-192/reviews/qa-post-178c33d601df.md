# QA review: GOAL-192 v2 (post-build)

| Field | Value |
|---|---|
| reportSchemaVersion / mode | 1 / post-build |
| Goal id / version | GOAL-192 / 2 |
| contractDigest | 14978a210e778cffdefeb05e525c137cbe135abcf71a6699149c3494bab1806c |
| sourceDigest | 569aae35daf378a9ee664bf83c1ab10aa41e409c6eb21db63a6bbc01bcb8490b |
| reviewed commit / artifactDigest | 178c33d601df7b0222698e9cde0e4a2b8b4e290c / not established; exact delivery was not built |
| reviewer | Orca session 19a4075a-ae93-43a9-86f2-b4726b6a7eed |
| independence | Reviewed Goal before approval; did not draft Goal, implement product or write acceptance tests |
| depth | High risk: journal, concurrent writers, compatibility and UI; journey execution incomplete |
| disposition | acceptance-recommended (advice only; see follow-up and rollout limitation) |

## Inputs

Approved Goal v2 and pre-approval report `/tmp/apos-192-qa-v2-l2c46r/qa-pre-14978a210e77.md`, delivery commit named above, draft source and tester handoff, existing acceptance fixture. HEAD is the requested delivery. No package artifact was built or verified in this review; installed `dist` is stale. The Goal document is not present in this checkout; criteria were referenced from prior v2 review and draft, rather than independently recovered from the authoritative approved Goal. This is an additional limitation.

## Coverage and journeys

| Source / requirement / AC | Journey | Expected | Executed or not executed |
|---|---|---|---|
| R-1–3 / AC-1–4 | Explicit waits, rejection, retries, overlap, lifecycle, clocks, legacy | Correct scoped accounting and safe recovery | Not executed at delivery; no valid build |
| R-4 / AC-5, AC-9 | CLI and UI, wait endpoint failure and legacy | Correct reporting and preserved detail | Not executed at delivery; no valid build or browser journey |
| R-5 / AC-6, AC-8 | Appetite unchanged at thresholds | Same policy and effects | Not executed; no CI rerun |
| R-6 / AC-7, AC-10 | Reader first, opt-in, stream, old reader, rollback and operator inventory | Default off and compatible rollback | Not executed at delivery; actual operational inventory unverified |

## Findings

No product defect is asserted. Review is incomplete because the requested delivery artifact was not run. The existing `dist` explicitly identifies itself as built from `6438fffab118`, so it is not evidence of delivery behavior.

## Post-build evidence

- `git rev-parse HEAD` returned `178c33d601df7b0222698e9cde0e4a2b8b4e290c`.
- `node dist/cli.js wait --help` exited 0 but reported that its build came from `6438fffab118` and requires rebuild; it displayed the old root help. This is stale local build evidence, not a finding against the delivery.
- `uptime`, `free -h`, and `ps` showed an active unrelated Go integration workload, 7.1 GiB available memory and 2.9 GiB of 4 GiB swap in use at inspection. The requested heavy-work precondition was not met, and no resource-scoped build or tests were started without coordination with Lead. No Human command or controller mutation was performed.

## Recommendation

`review-incomplete` is advice only and does not gate the delivery. Lead should schedule independent QA when the machine is available and coordinate the exact-commit isolated build and representative CLI, UI, legacy, permission and rollback journeys within the requested systemd resource scope; verify the approved Goal and actual artifact identity, record outcomes and revisit this disposition.

## Follow-up evidence, 2026-12-14 13:40–13:42 ICT

The machine was checked once before work: load 0.13/0.70/2.07, 7.8 GiB available, 2.8 GiB swap used and no active heavy build observed. HEAD was still `178c33d601df7b0222698e9cde0e4a2b8b4e290c`. The selected test fixtures compile source at that HEAD to isolated temporary output, and compile the old reader from `6438fffab118f5802f4407b15612095a383e2a52`; no production or authoritative controller was modified. No packaged artifact was created, so the exact commit identifies this source build.

Each run used `systemd-run --user --scope -p MemoryMax=7G -p MemorySwapMax=2G -p CPUQuota=400%`, `NODE_OPTIONS=--max-old-space-size=2048`, `--maxWorkers=2` and a timeout. Logs are `/tmp/apos192-qa-run.log`, `/tmp/apos192-qa-ui.log` and `/tmp/apos192-qa-cli.log`.

| Journey | Executed and observed |
|---|---|
| Reader-first, stream, opt-in, old reader, rollback; legacy | `timeout 300s npx vitest run src/e2e/issue-192-wait.acceptance.test.ts --maxWorkers=2 -t 'writer opt-in\|legacy history\|invalid config'`: exit 0, 3 passed, 36 skipped. Default-off and invalid config reject writes; opt-in emits event and cursor resumes; old reader reads prior history but fails closed after event; disabling writer rejects end while event remains; legacy coverage is unknown without backfill. |
| UI | `APOS_UI_CHROME=/opt/brave.com/brave/brave timeout 240s npx vitest run src/ui/issue-192-browser.test.ts --maxWorkers=2 -t 'coverage on the Goal detail\|real recorded overnight wait\|unavailable'`: exit 0, 3 passed, 8 skipped. Headless browser exercised empty coverage, recorded overnight wait and unavailable endpoint while old detail remains readable. |
| CLI | `timeout 240s npx vitest run src/e2e/issue-192-wait.acceptance.test.ts --maxWorkers=2 -t 'records an explicit goal wait\|retry of the same boundary\|unselected, closed and legacy\|permission\|overlapping package waits'`: exit 0, 4 passed, 35 skipped. Exercised start/end, idempotent/conflicting retry, rejected invalid Goal states and separate package versus Goal accounting; the permission pattern matched no additional test, so permission remains unexecuted. |

No observed failure in these selected automated public-entry journeys. This is targeted execution of existing locked tests, not a full independent interactive walkthrough or a rerun of CI; policy thresholds, concurrent races, broader permission cases, package lifecycle, manual rollout inventory and post-rollback UI visibility remain unverified in this QA session. The approved authoritative Goal was not independently retrieved. Therefore the advice remains `review-incomplete`, and the earlier recommendation to run the exact delivery is superseded by the targeted evidence above; remaining journeys and source verification are still needed.

## Follow-up evidence, 2026-12-14 13:42 ICT

Read `/home/kaiser/Projects/APOS/.apos/goals/GOAL-192/goal.md`: it identifies Goal v2 as verified, source SHA `569aae35daf378a9ee664bf83c1ab10aa41e409c6eb21db63a6bbc01bcb8490b`, and AC-1–10 as used above. This supersedes the prior limitation about not reading the official Goal. HEAD remained `178c33d601df7b0222698e9cde0e4a2b8b4e290c`; the one preflight showed load 1.33/1.03/2.03, 7.7 GiB available, 2.8 GiB swap used and no heavy workload.

`systemd-run --user --scope -p MemoryMax=7G -p MemorySwapMax=2G -p CPUQuota=400% env NODE_OPTIONS=--max-old-space-size=2048 timeout 240s npx vitest run src/e2e/issue-192-wait.acceptance.test.ts src/e2e/issue-192-preserve.acceptance.test.ts --maxWorkers=2 -t 'concurrent|filesystem refusal|policy|threshold'` exited 0: 9 passed, 37 skipped, log `/tmp/apos192-qa-remaining.log`. The selected public-entry fixture checks exercise same/different payload start/end races, filesystem denial with journal bytes and SQLite event IDs unchanged, ask/stop baseline and open/closed/overlap at threshold. They use isolated temporary homes and source builds, not real controller state; permission results are limited to the local fixture and do not prove all OS identities or platforms. Their assertions compare exit, selected state/attempts and non-wait event types; they do not independently prove byte-identical JSON across every submission.

Read `/home/kaiser/apos-192-review/ac10-178c33d6/report.md` as prior fixture evidence: it identifies the old reader as incompatible after an event and recommends writer off while a required reader or closed-enum consumer remains incompatible. The real project's readers and consumers were not inventoried by this QA session, no actual writer was enabled, and prior fixture evidence is not production rollout authorization.

No new product failure was observed. The prior statements that permission, concurrency and policy were entirely unexecuted are superseded by the targeted runs above. The disposition remains `review-incomplete`: package lifecycle and post-rollback UI visibility were not independently walked here, and the operational inventory and actual rollout are outside the isolated fixture; QA advice remains non-gating.

## Final follow-up, 2026-12-14 13:45 ICT

Machine preflight: load 1.82/1.54/2.10, 7.4 GiB available, 2.8 GiB swap used; no heavy workload observed. HEAD remained `178c33d601df7b0222698e9cde0e4a2b8b4e290c`. Ran under user systemd scopes with MemoryMax 7G, MemorySwapMax 2G, CPUQuota 400%, Node heap 2048 MiB, max two Vitest workers and timeouts.

The filtered lifecycle run in `/tmp/apos192-qa-lifecycle.log` exercised eight existing cases successfully: package wait, package removal/recreation and visible occurrences, overlap, clipping at stop, reopen, and revision/reselection. Its additional temporary rollback UI check failed only because the initial assertion expected Vietnamese `đang chờ`; the captured visible UI actually showed the wait ID with status `open`. The revised temporary test, preserved at `/tmp/apos192-qa-rollback.test.ts`, explicitly started an open wait in an isolated project, disabled its writer, confirmed end rejection and endpoint visibility, then checked the actual wait ID and `open` state in headless Brave DOM; `/tmp/apos192-qa-rollback.log` records exit 0, 1 passed. The temporary test was removed from the checkout after execution. Neither run changed a real controller or enabled a real writer.

**UX advice, R-4 / AC-5:** the Vietnamese detail panel displays the English status `open`; the approved AC requires open/closed state, which is observable, while design §5 describes a `đang chờ` label. Consider localizing this status for clarity. The initial language-specific assertion failure is recorded above; it is not a failed visibility check or a gate verdict.

These follow-ups supersede the earlier `review-incomplete` recommendations. The independent targeted journeys now support `acceptance-recommended`, with the stated limits: tests sample behavior, not all possible histories or environments, and actual project reader/closed-enum consumer inventory, backups and readiness remain an operator prerequisite before real opt-in. That operational prerequisite is not evidence already obtained and is not a reason to claim rollout complete. QA is advice only and gates nothing.
