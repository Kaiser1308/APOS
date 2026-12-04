# Readable requirement evidence

The read-only UI distinguishes source coverage, recorded check outcomes, assurance limits and final Human acceptance. It never decides acceptance or writes controller state.

## Existing sources

`domain/plan.ts:buildPlan` groups requirements by source digest and id, follows adoption and deferral, and labels a requirement covered when a closed accepting Goal exists. This is coverage, not a per-requirement proof. `ui/page-home.ts:planView` labels it accordingly.

`ui/story.ts:buildStory` exposes current Goal requirement text and criterion links. The original Story brief remains available. `ui/read-model.ts:buildGoalDetail` already exposes latest Goal, package and post-merge gates plus `domain/assurance-report.ts:buildAssuranceReport`. The assurance report describes layers, test locks, exceptions, disabled safeguards and limits; it is not a per-requirement verdict.

## Additive projection

`ui/requirement-evidence.ts:requirementEvidence` projects the current replayed Goal spec into the detail API. Requirements select **every** acceptance criterion through `requirementIds`; criteria select **every** declared `checkId` from the current Goal gate. Package acceptance mappings (`goalAcceptanceId`) expose related package text, checks, status and recorded commit, with navigation to its gate; they never substitute for Goal evidence. Unmapped packages remain visible in Overview.

The default proof uses domain `acceptanceProof`. Benchmark and scan proofs read only the close-stage gate: benchmark matches tool id and exact recorded metric name (the first metric uses the bare tool id), scan matches tool id. Close-stage gates are now included in the existing gate/log projection so evidence navigation and digest-protected log lookup work for them too.

Before using a gate, the projection compares Goal id/version, source digest, pinned setup version, and expected delivery commit (verified commit, otherwise integration commit, otherwise Solo submission). A green gate also must match current package attempts using domain `attemptKey`. A red gate increments the package attempt counter during replay, so that counter is not used to invalidate red evidence. Writers already reject mismatching package submission identities. No repository HEAD lookup occurs: these are recorded bindings, not a claim that the current working tree was tested.

Statuses aggregate without percentages: stale first, then failed, missing, unverifiable, Human-needed; pass only when every bound item passes and the set is nonempty. All individual check outcomes remain visible even when the aggregate selects one limitation. Excluded requirements retain out-of-scope versus excluded/deferred distinctions and their reason/target. Missing criteria, missing checks and absent gates never pass. Manual-pending and needs-human remain Human-needed; a recorded passing manual check remains a recorded passing check, not final outcome acceptance. Removed proofs retain their explicit proof kind and existing assurance removal report; the requirement display does not independently certify removed-test inventories.

Source navigation uses current Goal version, alongside exact source path, digest and source span. Existing source version selection, log digest verification, history windows, focus restoration and late-response protection remain in use. A missing source/log fails visibly through the existing resource view.

## Readable records

`ui/page-readable.ts` summarizes known inbox kinds with headings and labeled values. Arrays become bullet reasons; nested JSON is expanded into labeled text, with a bounded-depth JSON fallback. Unknown kinds and fields remain visible, including zero/null values. Original payloads remain in collapsed technical details. Story blockers retain the original structured record additively, while preserving their existing text field.

All content uses existing `textContent` DOM helpers. Agent-provided prose, code and command strings remain attributed recorded data, not trusted actions. The page supplies no approval buttons. Human decisions remain CLI operations. No mutation, authority, storage schema, runtime dependency or migration is introduced.
