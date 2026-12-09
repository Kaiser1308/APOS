# QA review: <goal id> v<version> (<pre-approval | post-build>)

A report written by QA (the `apos-qa` skill). It proves neither sufficient tests nor a correct product. APOS reads only line 1 of a pre-approval report, to tell the Human whether it matches the Goal as it stands (advice: it never blocks or allows an approval); it never checks the review itself.

Save it as `.apos/goals/<id>/reviews/qa-pre-<contractDigest>.md` or `qa-post-<artifactDigest>.md`, with attachments under `.apos/goals/<id>/evidence/`. In file names use the first 12 characters of the digest. For a pre-approval report, `apos goal show <id>` prints the exact path to save it at.

## Line 1 (pre-approval only)

Line 1 is a one-line Markdown comment holding JSON. `apos goal show` and `apos goal approve` read this line and nothing else:

```markdown
<!-- {"schemaVersion":1,"mode":"pre-approval","goalId":"GOAL-001","goalVersion":1,"contractDigest":"<64 hex>","sourceDigest":"<64 hex>","disposition":"ready-to-present"} -->
```

Copy `contractDigest` and `sourceDigest` in full from `apos goal show <id> --json` (`qa.contractDigest`, `qa.sourceDigest`) on the draft you reviewed. Do not hash `goal.json` yourself: the digest is taken over the Goal as APOS parsed it. When the Goal is revised, its digest changes and the old report shows as `stale`. The status `goal show` gives is `current`, `missing`, `stale`, `incomplete` (`review-incomplete`) or `invalid` (no valid line 1, a link, a file over 128 KiB). `current` is marked `tự khai (self-reported)`: it says the report names this Goal, not that the review is right.

## Header

| Field | Value |
|---|---|
| reportSchemaVersion | 1 |
| mode | `pre-approval` \| `post-build` |
| Goal id / version | |
| contractDigest | pre: copy `qa.contractDigest` from `apos goal show <id> --json`; post: copy it from the pre-approval report |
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

## Proposed Goal patch (pre-approval only)

A proposal, never an edit of `goal.md`: the PM merges or rejects each item (with a reason) and the Human approves the final Goal. QA writes no tests; the Tester writes them only from the approved Goal. An item the source does not decide is a question for the Human, not a requirement.

| ID | Kind | Proposed text | Positive / negative / boundary examples | Source span, or `question` | PM decision |
|---|---|---|---|---|---|

Kind: `criterion`, `boundary`, `journey`, `question`.

## Resolution

| Finding | Owner | Proposed action | PM / Human decision (where) | Retained or new AC, successor Goal | Still open |
|---|---|---|---|---|---|

## Post-build evidence

Exact commands and actions, exit code or observed outcome, screenshots or logs where they matter. Record only what was run. With no running build the disposition is `review-incomplete`.

## Recommendation

What the reviewer recommends, what remains, and who must decide.
