# WP-SIGNALS delivery, attempt 1 (partial)

apos-core: e584144aec5c5784

reviewedHead: c310ae5e217af4ada040297691c816974ee88758

Implemented `parseAgentSignals` and its local typed result, without wiring it into supervision or the runtime port. Captured three inbox escalation records, and checked their content against the original inbox records. Reviewed the diff from ff95985e4af6415a71b8b192f3c0040e5d20bf98; changed files are within package scope, plus this required report.

## Verification

- `orca --version`: exit 0, 1.4.265.
- `orca orchestration inbox --limit 10000 --json --full`: exit 0; three named messages recovered.
- Node comparison of all three fixture records with the inbox: exit 0, identical parsed JSON.
- `npx vitest run src/runtime/orca/signals.test.ts`: exit 0, 2 tests passed.
- `npm run check`: exit 0, format, lint, dependency and type checks passed; 60 test files, 402 tests passed.
- Initial `npm run check`: failed because dependencies were absent; `npm ci` installed lockfile dependencies, then the check passed.

## Decisions and limits

Inbox payloads are JSON strings whereas Run check payloads can be objects; accept both and recognize the explicit `failureKind` and `stopReason` fields only for escalation messages. Missing worker signals remain undefined. Callers must select messages for the relevant dispatch before parsing: the parser does not establish correlation. The existing full worker fixture demonstrates `input_accepted` but has no draft, agentWait, or waitingOnHuman values; the tests for those and `turn_start_unobserved` use synthetic extensions and do not prove the true Orca shapes. Quota and stop fixtures are genuine. The parser is not yet exposed through the port or called by the adapter. The brief supplied no APOS CLI path, so execution checkpoint and decision commands could not be invoked under the pinned discipline's instruction not to search for the CLI.

## Remaining

- Lead recorded an intent_gap: `src/ports/runtime.ts` must be added to approved Goal scope before the typed observation can be exposed to WP-SUPERVISE; Lead explicitly directed not to edit it and to report failed until resolved.
- Obtain genuine 1.4.265 examples for `turn_start_unobserved`, agentWait, waitingOnHuman and draft, verify their shapes, and complete SIG-1, SIG-4 and SIG-5.
- Wire and validate the adapter and dispatch-correlated escalations after scope approval, then rerun acceptance checks and independent review.
