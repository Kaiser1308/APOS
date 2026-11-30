# Solo HOW revision: candidate design

Status: proposal for issue #98, not implemented. Today a Solo Goal has one implicit `WP-MAIN`; after tests lock, proposal, Goal and outcome revisions are refused, and `package revise` requires Multi-WP. An in-scope implementation change needs no plan revision. A legitimate change that needs new paths or entries may be blocked, including when the Human needs more work after verification: retain the lock and escalate until a safe workflow exists.

New package submissions bind each gate report to its submission identity, preventing a report for one submission from being attached to a later submission of the same commit and attempt. Historical submissions without an identity replay as before. This is one containment measure only: it does not bind the input state of a long-running gate, authorize reopen, or establish continuity across an execution revision.

New package submissions and their reports also compare a digest of the Goal state read before the gate with the journal state under its write lock. A concurrent Goal-state change refuses the stale submission or report; rerun the gate on the current state. The digest is an append-time check only, so historical events replay unchanged. The whole-state comparison may reject changes unrelated to the gate, and it does not cover project-wide setup history, Git refs, external tools, direct store writes, or an old binary that ignores the check. It is not an execution epoch or a safe reopen protocol.

New package writes additionally compare the ordered Goal event identities read before the gate, so a state change that is later reversed cannot make an old result current again. A new event that does not affect the gate can also make the result stale and require a rerun. This comparison is enforced only by current journal writers and does not protect cross-Goal/project inputs or external Git operations.

Close-stage reports also compare the Goal event identities read before the close gate with the journal under its write lock. A concurrent Goal event refuses the old report; retrying close runs the close gate again. This does not establish continuity for other Goals, project setup history, external Git or tools, direct store writes, or older writers, and it does not enable reopen or Solo HOW revision.

## Candidate

Add a versioned Solo HOW revision that keeps the approved Goal, acceptance and pinned setup unchanged. It would record the reason and prior plan/package version, accept only HOW changes inside the approved WHAT, and preserve the exact active test lock and any pending test revision. Validate and append under the journal lock against the current version so concurrent revisions or test locks cannot create a gap. Reject ambiguous changes instead of moving a lock to different acceptance criteria.

Treat `paths`, `stubPaths` and public entry changes together. The current entry check uses allowed stub paths and test paths for stacks with an entry rule; the `entries` text alone does not enforce imports. If tests or their public entry must change, use a coordinated test revision on a descendant of the existing lock, including its weakening checks and any required exception; an atomic protocol or explicit intermediate state must prevent either the old or new plan from silently accepting unreviewed tests. Stacks without an entry rule remain unchecked and must remain visible as such.

Invalidate the Solo package submission and gate, Goal verification, integration and any other evidence whose inputs changed; then gate a new commit against the preserved lock. Preserve the historical event log for audit, but do not reuse a green result merely because the commit is unchanged: its Goal and package versions, pinned setup, paths, entry rules, test map, lock, checks, exceptions and ancestry all matter. Review locks, attempts, time budget, existing exceptions and simultaneous pending revisions need explicit semantics before implementation; fail closed until defined.

## Tradeoffs and decisions

- Re-gating is more expensive than reusing evidence but is the conservative starting point; narrower reuse needs a proven dependency model.
- A broader path may stay within the approved outcome yet alter the permitted file boundary. The Human/Lead authority for such a change needs an explicit decision; an `--on-behalf` string records a claim, not independent Human authentication.
- A verified Goal with a failed close-stage gate cannot currently use `outcome revise` while locked. Exceptions remain available only when appropriate to the actual gate result; an exception must not be treated as a generic escape from containment.
- Changing WHAT or removing an acceptance criterion is a separate Human contract revision problem, not a Solo HOW pivot. Define how each old lock and pending revision is handled before enabling it; copying a test map into a changed contract is not sufficient.
- Historical event replay must remain unchanged. Determine which new event versions, migration and stale-writer checks provide the guarantees before changing transitions or adding commands.
