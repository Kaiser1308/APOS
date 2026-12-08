# A later Goal must not rewrite the locked tests of an earlier Goal (historical byte integrity)

## Why

1. Today a later Goal can quietly weaken a test that an earlier Goal locked, and every gate stays green. We reproduced it through the real CLI: GOAL-1 locked a test asserting `one()` returns exactly 1. GOAL-2 then changed `one()` to return 2 and rewrote GOAL-1's assertion from `assert.equal(value(),1)` to `assert.ok(value()>=0)`, keeping the test name. GOAL-2's package and close gates passed and it closed; rerunning GOAL-1's own check on GOAL-2's delivery fails. The gate only compares files against the current Goal's own lock.
2. I want the earlier Goal's locked bytes to keep protecting the code after that Goal is done, until I say otherwise.

## What must become true

3. A later Goal cannot modify or delete a test file locked by an earlier Goal, nor a test-infrastructure file recorded with that lock, when the lock commit is an ancestor of the commit being checked. A lock on a branch that never reached the commit does not count.
4. This holds whatever the earlier Goal's status is now (executing, verified, closed, stopped, reopened). Reopening or stopping a Goal must not lift its protection.
5. When a Goal revised its own lock, the latest revision in that Goal's lineage is what protects; superseded versions do not. If two applicable locks disagree on a file's bytes and nothing I approved resolves it, the check fails closed. Never pick "the latest one".
6. The check runs at every point where a candidate commit is accepted: the initial tests submit (a Tester must not weaken an old test before its own lock), tests revise and the activation of a new HOW, package delivery, integration and close, and after a merge on the actual merge commit, against the obligations of both the source and the target branch.
7. It runs even when the later Goal has no setup (`--no-setup`) or a smaller floor. The protection comes from the journal, not from the child's setup.
8. When it fails, it says which earlier Goal, which lock commit and which path, in the text output and in `--json`.

## The one way to change an old locked file

9. Only I can authorize replacing or retiring a protected file, and only exactly: the Goal and version that wants the change, the original lock, the path, the old hash and the new hash (no new hash means the file is deleted), the exact candidate commit, and my reason.
10. It is recorded as an immutable event on the Goal that asks for it, and checked again before it is used: a different commit or different bytes do not match it. An agent passing `--by` cannot approve it, and an existing `tests-weakened` exception is not enough. It uses the same Human confirmation I already use at the terminal.
11. Once used, commits built on top of the approved change carry the new hash forward; the old evidence stays as it was.

## Existing projects

12. A command reports drift that already exists: protected files whose bytes no longer match. It only reads; it changes nothing.
13. Drift blocks future gates until the file is restored or I authorize the change. Current bytes are never adopted silently.
14. Old events and old verdicts are never rewritten. Journals written before this change still replay. A Git object that cannot be found never silently drops an obligation (point 24 says how it is handled).

## Cost

15. No additional test runs. Git reads are batched, not one Git process per file per Goal.
16. Measure it on histories of 1, 10 and 100 Goals and record the Git process count and elapsed time. Sub-second added time for 100 modest Goals is a target I want to see measured, not a promise.

## Acceptance

17. The reproduction in point 1 must be one of the acceptance cases: GOAL-2 is stopped and cannot close.

## Not in this Goal

18. Guaranteeing that inherited tests still execute and still report the same IDs (inherited execution coverage) is a later Goal. This one is about bytes only.
19. Accepted limits of byte integrity: test names or skips generated at runtime, tests deselected from outside the file, a changed environment or runner exclusion, and new or unlisted config files can leave the locked bytes unchanged. This Goal does not catch them, and the documentation must say so.
20. Package manifests (`package.json`, lockfiles) are not frozen by old locks; ordinary dependency upgrades stay ordinary.
21. Successor Goals, automatic succession of acceptance criteria, and a general cross-Goal transaction mechanism are not part of this.

## Decisions taken for me (Lead, under my delegated authority, after the QA pre-approval review)

22. The authorization uses the Human confirmation that already exists: at a terminal, or with `--on-behalf "<where I agreed>"`. `--by agent:...` alone never approves it. The guide says plainly that `--on-behalf` records a claimed approval, not an authentication.
23. Protection follows Git ancestry. An external squash or rebase merge drops it; I accept that and want it documented, with the advice to use merge commits (APOS's own merge already uses `--no-ff`).
24. A lock commit whose object is missing: in a complete (non-shallow) repository it cannot be an ancestor of an existing candidate, so it does not apply; the audit lists it as unreachable and nothing is blocked. In a shallow clone ancestry cannot be decided: the check fails closed and tells the operator to fetch the full history. No acknowledgement from me is needed.
25. When two applicable locks conflict on a path, I resolve it with one authorization per conflicting origin lock, each naming that lock, all at the same candidate commit.
26. The setup's `manifests` list wins: a manifest path is never protected, even if a lock recorded it as infrastructure (point 20).
27. An authorization that was used at a commit carries the new hash to every descendant of that commit, whatever later happens to the Goal that asked for it (new version, stopped). An authorization recorded but not yet used is void once that Goal is revised or stopped.
28. "Latest revision" in point 5 means the latest revision of that Goal's lock lineage that is an ancestor of the commit being checked.
29. The guide tells Testers to add new test files instead of editing locked ones, and to put acceptance oracles where they are locked (acceptance layer).
