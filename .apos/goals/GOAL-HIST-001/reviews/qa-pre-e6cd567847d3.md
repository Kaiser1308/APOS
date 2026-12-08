# QA review: GOAL-HIST-001 v1 (pre-approval)

A report written by a reviewer. APOS does not read or check it, and it does not prove that the tests are sufficient or that the product is correct.

Destination once the Goal exists: `.apos/goals/GOAL-HIST-001/reviews/qa-pre-e6cd567847d3.md`. For now it lives in the PM scratch folder next to `goal.json`.

## Header

| Field | Value |
|---|---|
| reportSchemaVersion | 1 |
| mode | `pre-approval` |
| Goal id / version | GOAL-HIST-001 v1 (candidate; not created in the journal yet) |
| contractDigest | `e6cd567847d33aff57156eda5662b162d951a000dfa907e96e4605cfa1999cc9` (`sha256sum goal.json`) |
| sourceDigest | `f817c03e057ec8585f03f2c67e559a29622fcdc7557c5f655156452fe9aafaff`. `brief.md` has no CR bytes, so the plain hash is the LF hash. |
| reviewed commit and artifactDigest | n/a (pre-approval). Repo context: origin/main `d92a558`. |
| reviewer | apos-reviewer worker, Orca session `0758d392-8fa6-4f55-a9c4-50542f107b65` (task `task_176e2b078990`) |
| independence claim | This session did not draft the Goal or the brief, and wrote no code for it. |
| depth and reason | Deep. The Goal is high risk (journal-state, gate-rules, human-approval) and changes what every gate accepts. |
| disposition | **`needs-clarification`** |

## Inputs

- Source brief: `brief.md` (21 numbered points). PM notes: `notes.md`. Background only: `codex-round4-final.md`, `codex-round3-plan.md`.
- Goal: REQ-1 to REQ-21 (18 acceptance, 3 excluded), AC-1 to AC-10, and the checks CHECK-HIST-E2E, CHECK-HIST, CHECK-BENCH, CHECK-STAY and CHECK-DOCS.
- Setup: `.apos/project.yaml` on origin/main (setup v1, schemaVersion 3, part `apos`).
- PM validation re-run: `node validate.mjs` (parseGoalSpec + assertGoalExclusionComplete + goalApprovalBlockers). Result: `blockers: []`, 10 ACs, 21 REQs. Schema validity only.
- Lead decisions passed to me, which the Human has not yet confirmed (see Resolution):
  - the brief stays in English;
  - 3b is deferred to GOAL-HIST-002;
  - the benchmark records numbers only;
  - lock.infra files are protected;
  - removesTests is strict;
  - review tests are counted only through a lock;
  - concurrency means "revalidate before use", with no cross-Goal transaction.
- Code read for testability and reachability:
  - `src/app/assurance-service.ts` (113-141 and 286: setup-less gates return `[]`; 317-334: only the Goal's own lock is protected)
  - `src/domain/test-lock.ts`
  - `src/app/test-lock-checks.ts:69,106-114`
  - `src/app/gate-service.ts:147-154,301-306` (Goal command checks run at package and close)
  - `src/cli/goal-approval.ts:61-108`
  - `src/cli/human-confirm.ts:28-41`
  - `src/app/merge.ts:86-87` (`--no-ff`)
  - `src/e2e/layers-scenario.test-support.ts:15-31`
  - `vitest.config.ts`

## Coverage and journeys

| Source span | Requirement / AC | Example, boundary or journey | Expected | Executed, not executed or not applicable (why) |
|---|---|---|---|---|
| brief 1, 17 | REQ-1, REQ-16 / AC-1 | Real-CLI repro: GOAL-2 rewrites GOAL-1's `assert.equal(value(),1)` | package red, close refused, names GOAL-1, lock commit and path | Not executed (pre-approval). Red on main today: package submit is green there. Faithful. See F2 (built-CLI boundary). |
| brief 2 | REQ-1 / AC-1, AC-3 | Protection persists after GOAL-1 closes | still protected | Covered. |
| brief 3 | REQ-2 / AC-2 | Byte change, delete, literal rename or skip, infra change or delete, non-ancestor lock | violation / no obligation | Covered and faithful. Red today. Gaps: squash or rebase merge (F7) and a manifest recorded in lock.infra (F10). |
| brief 4 | REQ-3 / AC-3 | Each status, including stopped and reopened | same violation | Covered. Red today. |
| brief 5 | REQ-4 / AC-4 | Lineage L1 to L3; conflicting locks fail closed | compare against the latest ancestor revision; conflict fails closed | Covered. AC-4 refines "latest revision" to "latest revision that is an ancestor", an assumption the Human should see (F12). The APOS-repo example cannot be run by machine (F4). How a conflict is resolved is not defined (F9). |
| brief 6 | REQ-5 / AC-5 | Tests submit, revise, activate-how, package, integration, close, post-merge union | each point refuses or is red | Covered. All the named CLI entries exist on main (`lead activate-how`, `outcome close --merge-to`, `outcome reopen`). The "only at integration" case is hard to set up through the CLI (F13). |
| brief 7 | REQ-6 / AC-5 | `--no-setup` child or a smaller floor | still enforced | Covered in words. The `--no-setup` child may not be reachable for a feature Goal (F3). |
| brief 8 | REQ-7 / AC-1, AC-2, AC-5 | Message names Goal, lock and path, in text and `--json` | yes | `--json` is required only in AC-1; the other ACs say "naming" without saying which output. Acceptable. |
| brief 9 | REQ-8 / AC-6 | Exact tuple; none means delete; agent `--by` refused | exact match only | Covered. |
| brief 10 | REQ-9 / AC-6 | Immutable event; revalidated; tests-weakened exception not enough; same Human confirmation | yes | Covered. `--on-behalf` needs a Human decision (F6). The open "confirm with the Human" boundary is still in the AC (F8). |
| brief 11 | REQ-10 / AC-6 | Descendants carry h_new; old evidence untouched | yes | Covered. Conflicts with the "revised to v+1" example (F11). |
| brief 12 | REQ-11 / AC-7 | Read-only audit, text and `--json`, exit codes | lists drift; writes nothing | Covered. Red today (no command). The command name is left to the Tester. Acceptable. |
| brief 13 | REQ-12 / AC-7 | Drift blocks until restored or authorized | red, then green after restore | Covered. |
| brief 14 | REQ-13 / AC-7, AC-9 | Old events not rewritten; legacy replay; missing object fails closed | fail closed | Partial. The missing object is asserted for the audit and "the gate", but replay has no clearly targeted check (F5), and there is no remedy for a missing object (F7). |
| brief 15 | REQ-14 / AC-8 | Zero extra tool runs; Git reads batched | equal tool runs; Git processes bounded | Covered, but stricter than the brief (F14). May not be discriminating on main (F14). |
| brief 16 | REQ-15 / AC-8 | 1/10/100 Goals; record Git process count and elapsed time | recorded, not gated | Covered. The benchmark file cannot be locked on setup v1 (F1). Where the numbers are recorded is not stated (F14). |
| brief 18 | REQ-19 excluded | 3b deferred to GOAL-HIST-002 | excluded | Faithful. |
| brief 19 | REQ-20 excluded; REQ-17 / AC-10 | Limits documented | guide lists them | Covered. Should also list squash/rebase merges and missing objects (F7). |
| brief 20 | REQ-18 / AC-9 | Dependency bump | no violation | Covered for manifests that no lock recorded. See F10. |
| brief 21 | REQ-21 excluded | Successors, AC succession, cross-Goal transactions | excluded | Faithful. |
| risk: crash/retry | AC-6 (idempotent re-record) | Crash between recording the authorization and the gate using it; crash mid-audit | revalidated on next use; audit writes nothing | Only partly specified (F13). |
| gateability on setup v1 | checks | Goal command checks run at package and close (`gate-service.ts:147-154`); lockable layers are L2-L4 | each oracle lockable and runnable | F1, F2 and F5. |

## Findings

| ID | Kind | Severity and why | Source span / AC | Expected vs observed | Reproduction, environment, attachments |
|---|---|---|---|---|---|
| F1 | contract-defect | **High.** The AC-8 oracle cannot be locked on setup v1, so the Worker would write its own oracle. | brief 16 / AC-8, CHECK-BENCH | Expected: the benchmark test is a Tester-locked file. Observed: `benchmark/historical-lock.test.mjs` matches none of `tests.paths` (`**/*.test.ts`, `**/*.test-support.ts`, `**/__snapshots__/**`, `src/e2e/**`). `test-lock-checks.ts:106-114` refuses a Tester file outside tests.paths, stubs and tests.json. Declaring it as a stub would leave it unlocked. `vitest.config.ts` also excludes `benchmark/**`. | `.apos/project.yaml` `tests.paths`; `src/app/test-lock-checks.ts:114` ("not a test file (tests.paths), a declared stub ... a tester may touch only those"). Fix: put the measuring test in a locked path, for example `src/e2e/historical-lock-bench.test.ts` or `*.acceptance.test.ts`, counting Git processes with a PATH shim. Alternatively, approve a new setup version that adds `benchmark/**/*.test.mjs`. |
| F2 | contract-defect | **Medium.** AC-1's boundary cannot be met by its own check in a gate worktree. | AC-1 boundary "driven through the built CLI (dist/cli.js)"; CHECK-HIST-E2E | Expected: the check builds before it uses `dist/cli.js`. Observed: `npx vitest run src/e2e/historical-lock` does not build, and the setup v1 L2 `acceptance` tool does not build either. The e2e harness runs `runCli` in-process unless `APOS_E2E_BIN` is set. | `src/e2e/layers-scenario.test-support.ts:24-31`. Fix: either "through the CLI entry (`runCli`, or `dist/cli.js` when `APOS_E2E_BIN` is set)", or prefix the check with `npm run build &&` and set `APOS_E2E_BIN=dist/cli.js` in its `env`. |
| F3 | ambiguity | **Medium.** The Tester may not be able to reach the `--no-setup` case for a feature Goal. | brief 7 / REQ-6, AC-5 ("GOAL-B approved --no-setup") | Expected: the Goal names a reachable scenario. Observed: `--no-setup` is refused whenever an approved setup can be pinned (`goal-approval.ts:97-99`). A feature Goal facing a newest risk setup is told to pick `--setup-version` (`:79-87`). But GOAL-A's lock needs a setup with tests.paths (`test-lock-checks.ts:69`). The likely reachable path is a hotfix, bug or maintenance child with no legacy setup, next to a risk-only setup, or a child under a different setup version with a smaller floor. | Fix: AC-5 names the Goal kind and the setup state of the `--no-setup` child, for example "a maintenance or hotfix Goal approved `--no-setup` in a project whose only approved setup is a risk setup". |
| F4 | contract-defect | **Medium.** One AC example cannot be checked by machine. | AC-4 example 1 (APOS repo, GOAL-PERF-001 91e232d → 4234db6 → 4aa31a2) | Expected: every example can be checked by a Tester through public entries. Observed: the PERF-001 journal is in the controller's APOS_HOME, not in the repo or the gate worktree, so no locked test can read it. | Fix: turn the example into a fixture with the same shape (three revisionOf locks, earlier bytes different, latest matching HEAD, so zero drift), and move the real-repo check to the post-build review as an audit run. |
| F5 | contract-defect | **Medium.** The legacy-replay requirement has no targeted oracle, and the check filters are loose. | brief 14 / REQ-13, AC-9; CHECK-STAY | Expected: a named test replays a journal written by the previous release. Observed: the CHECK-STAY filter `replay-compat` matches no file on main. `legacy` matches `src/e2e/legacy-probe.test.ts` (legacy-code characterize), not old journals. CHECK-STAY also re-runs `historical-lock`, which duplicates CHECK-HIST. | `git ls-files \| grep replay-compat` returns nothing. Fix: name explicit stays-green test files, for example `src/e2e/historical-lock-legacy-journal.test.ts`, and drop the incidental filters. |
| F6 | fidelity | **Medium. Needs a Human decision.** AC-6 allows `--on-behalf`. The brief says "the same Human confirmation I already use at the terminal" and that "an agent passing `--by` cannot approve it". | brief 10 / REQ-9, AC-6 ("at a terminal (or with --on-behalf citing where they agreed)") | `--on-behalf` is the existing convention (`human-confirm.ts:28-41`) and an agent can type it. Round 4 keeps the existing trust limits. That is consistent with "same confirmation I already use", but the Human should confirm it explicitly for this most sensitive action, and AC-10 should state the limit. | Not a defect if the Human confirms it. Otherwise, require the TTY only. |
| F7 | WHAT-gap | **Medium. Needs a Human decision.** Ancestry-based protection has two outcomes the brief does not address. | brief 3 + brief 14 / REQ-2, REQ-13, AC-2, AC-7 | (a) **False green.** After an external squash merge or rebase (for example a GitHub PR squash), a rebased origin branch's lock commit is never an ancestor of main, so the lock protects nothing there. APOS's own merge uses `--no-ff` (`merge.ts:86-87`), which keeps ancestry. (b) **False red.** A lock on an abandoned branch that is later deleted and garbage-collected, or a shallow CI clone, makes the lock commit "missing". That fails closed and blocks every gate of the project. No remedy is defined: AC-6 authorizes a path change and cannot say "this lock is not an ancestor". | Fix: the Human decides (a) whether to accept and document it (AC-10), and (b) the remedy for a missing lock commit, for example an exact Human acknowledgement naming the lock commit, or "unverifiable only when the lock commit is reachable from some ref". Either way, AC-7 or AC-10 should state it. |
| F8 | ambiguity | **Medium.** An AC still carries an open question, so the Goal is not ready to present. | AC-6 boundary 2 ("strict reading of brief point 9; confirm with the Human"); AC-6 boundary 3 ("resolved design decision") | Expected: the final contract text holds no "confirm" notes. Observed: the Lead decision (strict) was taken but has not been carried into the text. | Fix: drop "confirm with the Human" once the Human confirms it, and cite where it was decided. |
| F9 | ambiguity | **Medium.** The brief says a conflict fails closed "if nothing I approved resolves it", but no AC says how the Human resolves one. | brief 5 / REQ-4, AC-4 vs AC-6 | AC-6 authorizes one origin lock (h_old → h_new) at commit C. With two conflicting ancestor locks (h1 from GOAL-A, h2 from GOAL-C, reachable after merging two branches), it is unclear whether one authorization against each conflicting lock is needed or just one. | Fix: add an AC-4 or AC-6 example, for example "conflict on P resolved by authorizations naming each conflicting origin lock, at C". |
| F10 | ambiguity | **Low-medium.** Brief 3 (protect recorded infra) and brief 20 (do not freeze manifests) conflict when a setup's `tests.infra` records a manifest, for example jest config in `package.json` or pytest config in `pyproject.toml`. | brief 3, 20 / REQ-2, REQ-18, AC-2, AC-9 | No precedence is stated. The setup has a `manifests` list (`project-setup.ts:84-85`) that could break the tie. | Fix: one boundary, for example "a path matching the setup's `manifests` is not protected even if recorded in lock.infra" (or the reverse). The Human decides. |
| F11 | ambiguity | **Low-medium.** AC-6's example "GOAL-B revised to v+1 → must be re-authorized" conflicts with brief 11, "commits built on top of the approved change carry the new hash forward". | brief 11 / REQ-10, AC-6 | Unclear whether an authorization already used at C still carries h_new for descendants after GOAL-B's revision, or is void. Also unclear: whether an authorization from a GOAL-B later stopped still carries forward. | Fix: separate "recorded but not yet used" (void on revision) from "used at C" (carried by descendants of C whatever GOAL-B's later version or status is). |
| F12 | ambiguity | **Low.** Assumption to surface. AC-4 says "a candidate that contains L1 but not L2/L3 is compared against L1", which reads "latest revision" as "latest revision that is an ancestor". | brief 5 / AC-4 | Consistent with brief 3, but it is an assumption, not the brief's words. | List it for the Human. No change needed if accepted. |
| F13 | omission | **Low-medium.** Some risk cases are thin. | brief 6, 10, 14 / AC-5, AC-6, AC-7 | (a) Crash or retry: only "recorded twice is idempotent" is covered. A crash after recording but before use, or a candidate moved between record and use, should be stated as revalidated-and-refused. (b) The "commit that only appears at integration (Multi-WP)" case: the Goal should say how a Tester produces it through the CLI, for example a conflict resolution in the integration merge. (c) A missing Git object at gate time, not only in the audit: AC-7 says "the gate is red", which is enough if a test asserts it explicitly. | Fix: add the examples. |
| F14 | fidelity | **Low.** AC-8 is stricter than the brief, and may not be red on main. | brief 15-16 / REQ-14, REQ-15, AC-8 | The brief asks for "batched, not one Git process per file per Goal". AC-8 requires a Git process count that stays constant even for 100 Goals each with its own file, which constrains HOW. Also, on main, where no historical check runs, "same tool runs" and "constant Git process count" are trivially true. AC-8 is red today only if its tests require output that only the new check produces, such as unique protected files and bytes. Where the numbers are recorded is not stated: the brief says "I want to see measured". | Fix: require the benchmark to report the historical check's own unique-file and unique-byte counts (red on main), keep "bounded, not per file per Goal", and name where the numbers go, for example the gate log or `benchmark/evidence/`. |
| F15 | UX-advice | **Low.** Workflow cost. With strict byte protection, a later Goal's Tester cannot add a test to an existing locked file or shared `*.test-support.ts` without a Human authorization. On APOS itself this covers PERF-001's gate-run-sharing files and the infra files tsconfig.json, vitest.config.ts and src/test-setup.ts. | brief 3 / AC-2 | Matches the brief and the Lead decision. The guide (AC-10) should tell Testers to add new files instead of editing locked ones. | Advice. Also, tests that are AC oracles must be in `src/e2e/**` or `*.acceptance.test.ts` (L2) to be lockable (`LOCKED_LAYERS` L2-L4). A plain `historical-lock.test.ts` is L1. |

**Reproduction on today's main.**

- AC-1 to AC-7 fail on d92a558, which is what we want:
  - no cross-Goal lock comparison exists (`assurance-service.ts:317-334`);
  - setup-less gates return `[]`;
  - there is no authorization command and no audit command.
- AC-8 fails only with the fix in F14.
- AC-9 is stays-green and must pass on main.
- AC-10 is manual.

**Gateable on setup v1.**

- The Goal parses with no approval blockers.
- The risk tags exist in v1.
- The close floor L0-L3 plus the high minimums run flows and package.
- Goal command checks run at package and close.
- Blockers: F1 (lockable benchmark path) and F2 (built-CLI boundary). F5 weakens AC-9.

## Resolution

| Finding | Owner | Proposed action | PM / Human decision (where) | Retained or new AC, successor Goal | Still open |
|---|---|---|---|---|---|
| F1 | PM (Lead advises) | Move the benchmark oracle to a locked path, or decide on a setup v2 | — | AC-8, CHECK-BENCH | yes |
| F2 | PM | Align the AC-1 boundary and the CHECK-HIST-E2E command | — | AC-1 | yes |
| F3 | PM | Name the reachable `--no-setup` child scenario | — | AC-5 | yes |
| F4 | PM | Fixture instead of live repo; move the real check to post-build | — | AC-4 | yes |
| F5 | PM | Explicit stays-green test names, including legacy-journal replay | — | AC-9, CHECK-STAY | yes |
| F6 | Human | Confirm `--on-behalf` is acceptable for historical authorization | — | AC-6, AC-10 | yes |
| F7 | Human | Decide on squash/rebase (document or handle) and the missing-object remedy | — | AC-7, AC-10 | yes |
| F8 | PM after Human | Carry the strict removesTests decision into the AC text | Lead decided strict; Human confirmation pending | AC-6 | yes |
| F9 | PM / Human | Define how a conflict is resolved | — | AC-4 / AC-6 | yes |
| F10 | Human | Precedence of manifests vs lock.infra | — | AC-2 / AC-9 | yes |
| F11 | PM / Human | Separate used from unused authorizations on revision or stop | — | AC-6 | yes |
| F12 | Human | Accept "latest ancestor revision" | — | AC-4 | yes |
| F13 | PM | Add crash/retry, integration-only and gate-time missing-object examples | — | AC-5, AC-6, AC-7 | yes |
| F14 | PM | Make AC-8 discriminating, loosen to "bounded", and name where the numbers are recorded | — | AC-8 | yes |
| F15 | PM / Lead | Guide note for Testers; Tester placement of oracles in L2 | — | AC-10 | advice |

Lead decisions so far, all pending the Human's confirmation, kept separate from the source:

- English brief;
- 3b deferred to GOAL-HIST-002;
- benchmark records numbers only;
- lock.infra protected;
- strict removesTests;
- reviewTests only via a lock;
- revalidate-before-use with no cross-Goal transaction.

None of these contradicts the brief. "Benchmark records only" matches brief 16. "lock.infra protected" matches brief 3.

## Post-build evidence

Not applicable (pre-approval). Commands run:

- `sha256sum goal.json brief.md`
- `grep -c $'\r' brief.md` → `0`
- `node validate.mjs` → `blockers: []`
- read-only `grep`/`sed` over origin/main `d92a558`

## Recommendation

**needs-clarification.**

- **Before presenting, the PM fixes the contract defects:**
  - F1 and F2, which block gating on setup v1;
  - F3, F4 and F5, which block testing;
  - F8, the open note in an AC;
  - F13 and F14, which are quick tightenings.
- **The Human decides** F6 (`--on-behalf`), F7 (squash/rebase and missing-object remedy), F9, F10, F11 and F12.
- **Coverage is otherwise faithful.** Every numbered brief point (1-21) is covered or explicitly excluded, the exclusions match brief 18-21, and nothing in the Goal contradicts the source.
- **Next step:** re-review the revised goal.json by its new digest before it goes to the Human.
