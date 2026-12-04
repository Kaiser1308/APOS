# Readable requirement evidence

The read-only UI distinguishes source coverage, recorded check outcomes, assurance limits and final Human acceptance. It never decides acceptance or writes controller state.

## Existing sources

`domain/plan.ts:buildPlan` groups requirements by source digest and id, follows adoption and deferral, and labels a requirement covered when a closed accepting Goal exists. This is coverage, not a per-requirement proof. `ui/page-home.ts:planView` labels it accordingly.

`ui/story.ts:buildStory` exposes current Goal requirement text and criterion links. The original Story brief remains available. `ui/read-model.ts:buildGoalDetail` already exposes latest Goal, package and post-merge gates plus `domain/assurance-report.ts:buildAssuranceReport`. The assurance report describes layers, test locks, exceptions, disabled safeguards and limits; it is not a per-requirement verdict.

## Additive projection

`ui/requirement-evidence.ts:requirementEvidence` projects the current replayed Goal spec into the detail API. Requirements select **every** acceptance criterion through `requirementIds`; criteria select **every** declared `checkId` from the current Goal gate. Package acceptance mappings (`goalAcceptanceId`) expose related package text, checks, status and recorded commit, with navigation to its gate; they never substitute for Goal evidence. Unmapped packages remain visible in Overview.

The default proof uses domain `acceptanceProof`. Benchmark and scan proofs read only the close-stage gate: benchmark matches tool id and exact recorded metric name (the first metric uses the bare tool id), scan matches tool id. Close-stage gates are now included in the existing gate/log projection so evidence navigation and digest-protected log lookup work for them too.

Before using a gate, the projection compares Goal id/version, source digest, pinned setup version, and expected delivery commit (verified commit, otherwise integration commit, otherwise Solo submission). Every gate must match current package attempts using domain `attemptKey`. The only counter exception is the immediate Solo red record: exactly one counter advanced, the package is still red, and its gate identity, attempt and submitted commit match that same report. Multi-WP red reports get no exception. Writers already reject mismatching package submission identities. No repository HEAD lookup occurs: these are recorded bindings, not a claim that the current working tree was tested.

Statuses aggregate without percentages: stale first, then failed, missing, unverifiable, Human-needed; pass only when every bound item passes and the set is nonempty. Freshness is also recorded separately: each check retains its original status and reason, with a separate stale reason. Excluded requirements retain out-of-scope versus excluded/deferred distinctions and their reason/target. Missing criteria, missing checks and absent gates never pass. Manual-pending and needs-human remain Human-needed; a recorded passing manual check remains a recorded passing check, not final outcome acceptance.

All explicitly declared check IDs remain required even for benchmark/scan proofs; close-stage tool proof is additional. Missing metric metadata on failed/unverifiable executions is resolved by the domain `proofDemands` metric order and exact suffix, preserving the actual tool outcome/reason. Successful measurements still require an exact metric-name match. The read model does not load setup tool thresholds: a bare premeasurement failure is a tool failure, never a successful numeric measurement.

For test proofs on a pinned setup or with a test lock, a criterion needs its explicit lock mapping and the recorded domain `APOS-LOCKED` result. The journal stores a combined lock verdict rather than structured per-test outcomes. A failure across several mapped criteria therefore becomes unverifiable for each affected criterion, with the original combined failure retained; the projection does not infer which individual test failed from prose or mark unrelated criteria failed. A passing combined lock verdict proves all mapped locked tests passed, even when another unrelated gate check is red. Missing mappings/results remain missing. Removed proofs additionally require `removalEvidence` to report the complete proof; a passing inventory check alone is insufficient.

Source navigation uses current Goal version, alongside exact source path, digest and source span. Existing source version selection, log digest verification, history windows, focus restoration and late-response protection remain in use. A missing source/log fails visibly through the existing resource view.

## Readable records

`ui/page-readable.ts` defaults to natural requirement text, a plain status, a short grounded explanation and understandable actions. Draft/approved missing evidence says it is waiting for approval/selection, not failed. Criteria and check results open progressively. Technical identifiers, proof kinds, bindings, exact source text and full package mappings remain copyable in closed technical details; the package tree is not duplicated in the default requirement list. Source and evidence controls retain unique focus keys without identifiers in their visible labels.

Known inbox kinds get readable headings and explanations; only recognized narrative fields are presented by default, with technical tokens suppressed in that presentation. Unknown records get a neutral explanation and the complete original in closed details. Detailed field paths preserve zero/null, empty arrays and empty objects distinctly. No stored source text is translated or rewritten by production code. Story blockers retain the original structured record additively, while preserving their existing text field. Existing operational facts and assurance/package evidence remain available through their own disclosures.

All content uses existing `textContent` DOM helpers. Agent-provided prose, code and command strings remain attributed recorded data, not trusted actions. The page supplies no approval buttons. Human decisions remain CLI operations. No mutation, authority, storage schema, runtime dependency or migration is introduced.
