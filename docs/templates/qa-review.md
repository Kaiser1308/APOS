# QA review: <goal id> v<version> (<pre-approval | post-build>)

A report written by a reviewer. APOS does not read or check it, and it proves neither sufficient tests nor a correct product.

Save it as `.apos/goals/<id>/reviews/qa-pre-<contractDigest>.md` or `qa-post-<artifactDigest>.md`, with attachments under `.apos/goals/<id>/evidence/`. In file names use the first 12 characters of the digest.

## Header

| Field | Value |
|---|---|
| reportSchemaVersion | 1 |
| mode | `pre-approval` \| `post-build` |
| Goal id / version | |
| contractDigest | pre: SHA-256 of the exact Goal file reviewed (`sha256sum goal.json`); post: copy it from the pre-approval report, else hash the Goal file you reviewed |
| sourceDigest | the Goal's `source.sha256` (SHA-256 of the brief with LF line endings) |
| reviewed commit and artifactDigest | post-build only: full commit sha; SHA-256 of the built artifact, or the commit sha when nothing is packaged |
| reviewer | who or which session |
| independence claim | did this session draft the Goal or write the code? |
| depth and reason | |
| disposition | pre: `ready-to-present` \| `needs-clarification` \| `review-incomplete`; post: `acceptance-recommended` \| `rework-recommended` \| `human-decision-needed` \| `review-incomplete` |

## Inputs

Source brief, Goal and AC IDs, plan or setup version where relevant, product references, known limitations. Post-build: build command, environment, dependencies, test data.

## Coverage and journeys

| Source span | Requirement / AC | Example, boundary or journey | Expected | Executed, not executed or not applicable (why) |
|---|---|---|---|---|

## Findings

| ID | Kind | Severity and why | Source span / AC | Expected vs observed | Reproduction, environment, attachments |
|---|---|---|---|---|---|

Kind: `fidelity`, `omission`, `ambiguity`, `contract-defect`, `WHAT-gap`, `UX-advice`.

## Resolution

| Finding | Owner | Proposed action | PM / Human decision (where) | Retained or new AC, successor Goal | Still open |
|---|---|---|---|---|---|

## Post-build evidence

Exact commands and actions, exit code or observed outcome, screenshots or logs where they matter. Record only what was run. With no running build the disposition is `review-incomplete`.

## Recommendation

What the reviewer recommends, what remains, and who must decide.
