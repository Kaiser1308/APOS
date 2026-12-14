# APOS Lite risk checklist

Fixed list. QA walks it before code; the blind reviewer walks it on the diff. For each item answer **applies / does not apply / unclear** in one line. "Unclear" becomes a question for the Human (QA) or a finding (review). Each item names the failure it prevents; the examples come from real blind-review Blockers.

## 1. Concurrency and races

- Check-then-act: is a value validated in one step and used in another without a lock, transaction or conditional write between them? (Token validated, then a runner inserted after the token was revoked in another transaction.)
- Two writers on the same row, file, branch or queue: what serialises them? Does it still hold with more than one process (an in-memory mutex does not)?
- Delete or cancel racing with processing: can a worker that already loaded an item act on it after it was removed?
- Background work that must be re-triggered: is the event or job emitted again on every rebuild, retry and re-queue, not only on the first creation?

## 2. Rollback and write order on crash

- Is an irreversible step (git push/fast-forward, payment, email, external API call) done before a fallible one (DB write, bookkeeping)? A failure between them must leave a state that can be recovered or reconciled.
- Is an error after a partial write only logged, then the record deleted anyway?
- Multi-step writes: are they in one transaction, or is there an idempotent repair path?

## 3. Database migration and upgrade

- New table, column, index or constraint: is there a versioned migration registered in the migration list, not only a model change?
- Existing installs: what do old rows hold for the new column (default, backfill)? Does old code that runs during a rolling upgrade still work?
- Down/rollback path, or a stated reason there is none.

## 4. Permissions and authorisation

- Every new path to an action (API, queue, CLI, webhook, background job) applies the same prerequisites as the existing path: permission, approvals, branch protection, WIP, ownership.
- Rules re-checked at the time of action, not only at enqueue/request time, when they can change in between.
- Tenant/owner scoping on every query that takes an id from the caller.

## 5. Idempotency and retry

- What happens when the same request, message or job runs twice? Double charge, duplicate row, second merge?
- Retries after a timeout where the first attempt actually succeeded.
- Unique keys or idempotency keys where duplicates are harmful.

## 6. Backward compatibility of public APIs

- Changed request/response shape, status code, error text, CLI flag, config key, event payload or file format that someone outside this change relies on.
- Default values and behaviour for clients that do not send the new field.
- Documented behaviour (or a configured option, such as a merge method) that the new code silently does not honour.

## 7. Limits and numeric boundaries

- Boundaries in the spec: `>` vs `>=`, inclusive/exclusive ranges, zero, one, max, empty list, negative.
- Overflow, rounding and currency precision; time zones, DST, clock skew, "exactly N days ago".
- Size limits: pagination, batch size, payload size, timeouts, queue length.

## 8. Builds everywhere

- Every package of the repo builds and typechecks, test files included, not only the packages the tests touched. (`apos-lite check` runs this; a reviewer still flags a wiring change that cannot compile.)
