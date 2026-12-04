# Recorded APOS evidence journey implementation plan

**Goal:** Connect the owner's recorded request to recorded submissions, bound check evidence and pending Human judgment in the real read-only UI.

**Architecture:** Keep domain authority and the reviewed requirement proof projection intact. Add a small read-only delivery/request projection from existing GoalState, and an evidence resource view that navigates exact gate/check/log bindings and returns to its originating requirement. Missing relationships remain missing. No simulated workflow, runtime, event/schema changes or new dependency.

**Execution:** Implement directly in this isolated workspace, without workers or another design approval. Historical untracked prototypes are excluded.

## Source-backed capability map (audit before implementation)

| Relationship | Canonical stored source | Main UI / PR160 | Actual limit |
|---|---|---|---|
| Request, scope, exclusions, criterion prose | contracts.ts GoalSpec source/requirements/acceptance; transitions.ts state.spec | Main Story exposes text and requirementIds; source route reads stored vN snapshot. PR160 detail requirements adds complete source references | Missing source file returns unavailable; prose is never reconstructed from a title |
| Submitted revision | transitions.ts PackageState.submission commit/base/by/submissionId | Both main and reviewed PR160 omit submission from packageList; gate.commit is only the checked commit | Additive read model needed to show existing submission. No HEAD, code/diff, live agent progress, ETA or running-test state |
| Verified / integrated revision | GoalState.verifiedCommit, integration.commitRef, gate.deliveryCommit, postMergeGate/closeGate | Existing gate view exposes recorded gate commit/scope; explicit verified/integration binding is not returned | Can project stored references; missing means unrecorded, never inferred from package green |
| Criterion → check → log | acceptance.requirementIds/checkIds; testLock.map; GateReport.checks and base/delivery log references | PR160 requirementEvidence supplies reviewed status/binding/limitations; GateView provides logs | Combined lock verdict lacks structured per-test outcomes; retain conservative unverifiable. No automatic discovery that an undeclared retry case was tested |
| Decision boundary | status/blocker/manualConfirmations; canonical closeProblems and closeLayerProblems; outcome events | Main inbox/holder status and PR160 readable pending records | verified is not closed. Coarse responsible role is not a live agent assignment. Real Human operations stay CLI, revalidated there |
| Setup assurance | setupVersion/testLock/layers/closeGate stored in GoalState | buildAssuranceReport(state) is used without full ProjectSetup | Cannot reconstruct full setup/tool definitions or future run plan. No setup means guarantees off |

Remote main confirmed `a4b5401`; live PR160 confirmed `c578ac3`. The Vietnamese synthetic 4345 dataset has no setup, only illustrative log contents, generic declared criteria and mixed package evidence. Its duplicate-payment blocker is prose, not proof of an exact retry test. Do not invent a "two receipts observed" result from that title.

Literal unchanged API is insufficient for submitted-versus-checked identity: the records exist, but fields must be projected additively. No storage/schema/service capability is required for that limited projection. Full live delivery/code review or individual acceptance-test attribution would require information not present and is out of scope.

## Tasks

- [x] Add `ui/evidence-context.ts` and adjacent tests: expose exact stored source version/scope/exclusions, submitted/gated/verified/integration references, current/other/unrecorded relation. Compare stored commits only; never call them HEAD or live progress.
- [x] Wire optional additive `GoalDetail.evidenceContext` in read-model; cover API projection and missing state. Keep existing requirement status algorithm unchanged, add only gate identity for exact drill-down.
- [x] Add `ui/page-evidence.ts`: request, recorded delivery, decision-limit sections; requirement-to-evidence resource; exact linked check/log lookup. Retain original prose and technical disclosures.
- [x] Keep existing tabs/history/filtering intact; add resource parent return handling so log/source → evidence → same requirement restores disclosure, scroll and semantic focus. No mutation controls.
- [x] Add meaningful browser tests for missing/draft, mixed/stale, old/current submissions, exact prose, correct check/log binding and keyboard/back context. Validate actual existing 4345 API snapshots as well as edge fixtures.
- [x] Run scoped UI/proof/domain tests, build/lint/deps/type/tracked format. Inspect actual desktop/390px captures, restart only own4345, push same PR160, report exact SHA/limits and one CI snapshot. No merge/polling.
