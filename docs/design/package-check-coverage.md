# Package revision check coverage

Issue: [#127](https://github.com/Kaiser1308/APOS/issues/127). Related policy:
[#98](https://github.com/Kaiser1308/APOS/issues/98) and
[Solo HOW revisions](solo-how-revision.md).

## Problem and decision

An active `package-revised` event preserves the sequence of Goal acceptance
IDs, but previously did not compare `checkIds`. `GateService.runPackage`
selects checks from the union of the package's current local criteria. A Lead
could therefore revise a green package, remove check X, and submit a new
version that went green without X. This weakened package-local assurance;
it did not establish a final Goal bypass. Integration selects required checks
from the Goal, and final verification independently checks their passing results.

Use a monotonic check set for each active package. Every check in the current
package must remain somewhere in its revised acceptance list. Compare sets,
not array order or local criterion IDs: moving a check between local criteria
does not reduce the checks the package gate runs. The existing Goal acceptance
mapping rule still applies separately. An added check becomes part of the
retained set for subsequent revisions, even before the package is green.

This is a conservative boundary for the existing workflow. An exception for
check removal, or proof that another package can substitute for it, would need
a new authority and evidence contract. Neither `tests-weakened` nor a sensitive
file approval currently authorizes dropping package check obligations.

## Policy and authority

| Change | Before `lead commit` | After `lead commit` |
| --- | --- | --- |
| Add a check | Lead edits the draft | Lead may add an existing Goal check, with a newer package version and recorded reason/author. The package must gate again. Unknown check IDs are refused. |
| Reorder, deduplicate, or move a check between local criteria | Lead edits the draft | Allowed when the package-wide set and Goal acceptance mapping are retained. A new package version still needs a fresh gate. |
| Remove a check from the package | Lead edits the draft | Refused, including omitted `checkIds`, an empty list, or replacing X with Y. A reason or old green gate is insufficient evidence to authorize removal. |
| Transfer a check to another package | Lead edits both drafts; the complete plan is validated at commit | Adding a duplicate at the recipient is allowed; removing it from the donor is refused. A green recipient or a dependency edge does not substitute for running X on the donor's submitted commit. |
| Change paths, scope, interfaces, or dependencies | Lead edits the draft | Existing flexible HOW revisions remain available, subject to graph validation, unchanged owner and Goal acceptance mapping, and retained checks. |

The Lead owns HOW and records `--reason` and `--by` through `package revise`.
These names are audit attribution, not authentication or a new approval role.
Draft check edits may be temporarily incomplete, as before; this change does
not introduce a new initial-plan coverage requirement.

Every accepted active revision keeps the existing invalidation behavior: the
revised package and its transitive dependents become `pending`, their submission
and gate evidence is discarded, and Goal gate/integration evidence is cleared.
Unaffected packages retain their evidence. Dependencies must exist and remain
acyclic; submission requires them to be green, and its gate checks that their
green commits are ancestors of the delivery. A dependency change cannot waive
the retained check set. Acceptance test locks remain unchanged.

## Enforcement and recovery

`assertPackageCheckCoverage` is domain policy, called by `PackageService.revise`
and again by `ProjectJournal` under its append lock against the latest state.
The second check protects direct event appends and concurrent writers. A
refusal writes no event and leaves the current version and evidence intact;
the error names the missing checks and recovery route.

For a normal HOW pivot, restore the missing check IDs, increment the package
version, explain the pivot, revise, then re-gate the package and its dependents.
To move implementation responsibility, keep X on the donor and optionally add
it to the recipient; both can run the same Goal check on their own commits.
If X cannot validly run on the donor anymore, stop that package revision.
Without a test lock or pending test revision, the Lead can use the existing
newer execution proposal workflow to replace the plan, edit check ownership in
the new drafts, and `lead commit` again. This discards the former package and
Goal gate evidence: all new packages must be gated against the new plan, then
integration must run the unchanged Goal checks. Record the new HOW and why in
the proposal's approach/rationale and the draft package edit reasons. This is
an explicit plan replacement, not a claim that a package revision retained its
old coverage. A change to WHAT instead needs Goal revision and Human reapproval;
agents must not execute Human commands on the owner's behalf. With locked
tests or a pending revision, Goal/proposal resets remain refused: retain the
lock and escalate the impediment until a safe workflow exists. Do not clear
locks, edit the journal, or treat `tests-weakened` as check-transfer authority.

Validation is append-time only, like the protection introduced for #98:
historical events replay with their original meaning, without rewriting logs
or relabeling past green packages as having preserved coverage. This does not
retroactively audit historical reductions, repair their current check sets,
or prevent an older APOS writer from using its older rules. Inspect historical
revision/gate reports and restore checks with a fresh revision and gate when
that assurance is needed. This fix covers `package revise`, not a redesign of
package addition/removal or initial plan coverage.

## Implementation and verification

1. Reproduce with a real Git repository, journal, and green command gate for X;
   show omitted, empty, and replacement mappings being accepted before the fix.
2. Add one shared domain check at the service and locked journal append
   boundaries, leaving replay and gate selection unchanged.
3. Verify allowed additions, local reassignment, HOW/dependency pivots, draft
   transfer, transitive invalidation, and unchanged historical replay.
4. Separately verify that integration actually runs X even if packages do not
   map it, and final Goal verification refuses a nominally green report that
   lacks X. Run repository quality checks and the relevant assurance regressions.

The regression and policy tests live in
`src/app/package-revision.test.ts`; the fixture executes real command checks
on exact Git commits. No locked tests are modified.
