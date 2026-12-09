# GOAL-HIST-001 v1: A later Goal can no longer silently modify or delete a test file or recorded test-infrastructure file locked by an earlier Goal on its ancestry; the only way through is an exact, Human-only authorization, and existing drift is reported and must be resolved.

Status: verified

```json
{
  "id": "GOAL-HIST-001",
  "version": 1,
  "outcome": "A later Goal can no longer silently modify or delete a test file or recorded test-infrastructure file locked by an earlier Goal on its ancestry; the only way through is an exact, Human-only authorization, and existing drift is reported and must be resolved.",
  "source": {
    "path": "/tmp/claude-1000/-home-kaiser--orca-bots-lead-apos/4dc8671e-0bb0-4c1e-b108-32a187e9de06/scratchpad/goal-hist-001/brief.md",
    "sha256": "7e77be51f0349932471885866f2fa2803b23ee45ac39f7663e8a3eca648934bb",
    "capturedAt": "2026-12-08T15:03:01.167Z",
    "origin": "human"
  },
  "requirements": [
    {
      "id": "REQ-1",
      "sourceSpan": "brief §Why points 1-2",
      "text": "A later Goal must not be able to weaken a test an earlier Goal locked while every gate stays green; the earlier Goal's locked bytes keep protecting the code after that Goal is done.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-2",
      "sourceSpan": "brief point 3",
      "text": "A later Goal cannot modify or delete a locked test file, or a test-infrastructure file recorded with that lock (lock.infra), when the lock commit is an ancestor of the commit being checked; a lock on a branch that never reached the commit does not count.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-3",
      "sourceSpan": "brief point 4",
      "text": "Protection holds whatever the earlier Goal's current status is; reopening or stopping a Goal does not lift it.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-4",
      "sourceSpan": "brief points 5 and 28",
      "text": "The latest revision of a Goal's own revisionOf lineage that is an ancestor of the candidate protects; superseded versions do not. Two applicable locks that disagree on a file's bytes with no Human resolution fail closed, never \"latest wins\".",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-5",
      "sourceSpan": "brief point 6",
      "text": "The check runs at initial tests submit, tests revise, HOW activation, package delivery, integration, close, and post-merge on the actual merge commit against the union of source and target obligations.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-6",
      "sourceSpan": "brief point 7",
      "text": "The check runs when the later Goal has no setup (--no-setup) or a smaller floor; protection comes from the journal, not the child setup.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-7",
      "sourceSpan": "brief point 8",
      "text": "A failure names the origin Goal, lock commit and path, in text output and in --json.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-8",
      "sourceSpan": "brief point 9",
      "text": "Only the Human can authorize replacing or retiring a protected file, and only exactly: consumer Goal and version, origin lock, path, old hash, new hash (none = deletion), exact candidate commit, reason.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-9",
      "sourceSpan": "brief points 10 and 22",
      "text": "The authorization is an immutable event on the consumer Goal, revalidated before use; a different commit or bytes do not match; it uses the existing Human confirmation (terminal, or --on-behalf citing where the owner agreed); --by agent alone never approves it and a tests-weakened exception is not enough.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-10",
      "sourceSpan": "brief points 11 and 27",
      "text": "An authorization is used once a gate accepted candidate C under it (its recorded result for C is green with the authorization applied); one used at commit C carries the new hash to every descendant of C whatever the requesting Goal's later version or status; an authorization recorded but not yet used is void once that Goal is revised or stopped; old evidence stays unchanged.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-11",
      "sourceSpan": "brief point 12",
      "text": "A read-only command reports existing drift (protected files whose bytes no longer match) and changes nothing.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-12",
      "sourceSpan": "brief point 13",
      "text": "Drift blocks future gates until the file is restored or the Human authorizes the change; current bytes are never adopted silently.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-13",
      "sourceSpan": "brief point 14",
      "text": "Old events and verdicts are never rewritten; journals written before this change still replay.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-14",
      "sourceSpan": "brief point 15",
      "text": "No additional test runs; Git reads are batched rather than one Git process per file per Goal.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-15",
      "sourceSpan": "brief point 16",
      "text": "Measured on histories of 1, 10 and 100 Goals with Git process count and elapsed time recorded; sub-second added time for 100 modest Goals is a measured target, not a gate.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-16",
      "sourceSpan": "brief point 17",
      "text": "The point-1 reproduction is a required acceptance case: GOAL-2 is stopped and cannot close.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-17",
      "sourceSpan": "brief points 19 (last sentence), 22, 23 and 29",
      "text": "The guide states the limits of byte integrity (runtime-generated names or skips, external test selection, environment changes, runner exclusion, new or unlisted config files, squash or rebase merges), that --on-behalf is a recorded claim not authentication, and tells Testers to add new files rather than edit locked ones and to place oracles in the locked acceptance layer.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-18",
      "sourceSpan": "brief points 20 and 26",
      "text": "Package manifests are not frozen: a path in the setup's manifests list is never protected, even if a lock recorded it in lock.infra; ordinary dependency upgrades stay ordinary.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-19",
      "sourceSpan": "brief point 18",
      "text": "Guarantee that inherited tests still execute and report the same IDs (inherited execution coverage, design step 3b).",
      "disposition": "excluded",
      "exclusion": {
        "kind": "deferred",
        "to": "GOAL-HIST-002"
      },
      "exclusionReason": "Owner agreed 3a (byte integrity) first; 3b inherited execution is a later Goal, needed only on evidence."
    },
    {
      "id": "REQ-20",
      "sourceSpan": "brief point 19",
      "text": "Catching changes that leave locked bytes unchanged: runtime-generated test names or skips, external test deselection, environment changes, runner exclusion, new or unlisted config files.",
      "disposition": "excluded",
      "exclusion": {
        "kind": "out-of-scope"
      },
      "exclusionReason": "Accepted limit of byte integrity in the agreed design; disclosed in the guide (REQ-17), partly revisited by GOAL-HIST-002."
    },
    {
      "id": "REQ-21",
      "sourceSpan": "brief point 21",
      "text": "Successor Goals, automatic succession of acceptance criteria, and a general cross-Goal transaction mechanism.",
      "disposition": "excluded",
      "exclusion": {
        "kind": "out-of-scope"
      },
      "exclusionReason": "Design steps 5 and 6 are separate later Goals; round 4 explicitly rules out broad cross-Goal transaction machinery."
    },
    {
      "id": "REQ-22",
      "sourceSpan": "brief point 24",
      "text": "A lock commit whose object is missing does not apply in a complete repository (the audit lists it as unreachable, nothing is blocked); only when the repository is actually shallow and an applicable lock commit is missing does the check fail closed and tell the operator to fetch the full history; a shallow repository whose lock commits are all present gates normally.",
      "disposition": "acceptance"
    },
    {
      "id": "REQ-23",
      "sourceSpan": "brief point 25",
      "text": "A conflict on a path is resolved by one Human authorization per conflicting origin lock, each naming that lock, all at the same candidate commit.",
      "disposition": "acceptance"
    }
  ],
  "scope": [
    "Historical lock obligations derived from the journal (tests-locked events of every Goal, revisionOf lineage) and Git ancestry",
    "The same byte check at tests submit, tests revise, HOW activation, package, integration, close and post-merge, including setup-less Goals",
    "Human-only exact replacement/retirement authorization event and its CLI",
    "Read-only drift audit command",
    "Batched Git reads, a small locked oracle, and a 1/10/100-Goal benchmark script under benchmark/ with committed evidence",
    "Guide section on guarantees, limits and Tester practice"
  ],
  "exclusions": [
    "Inherited execution and test-ID coverage (design step 3b): deferred to GOAL-HIST-002",
    "Runtime-generated test names/skips, external test selection, environment or runner changes, new or unlisted config files",
    "Protection across external squash or rebase merges (documented limit)",
    "Freezing package manifests or lockfiles",
    "Successor Goals, AC succession, broad cross-Goal transactions (design steps 5-6)",
    "Review tests recorded by reviews (reviewTests) unless they are part of a tests-locked lock"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "The real-CLI reproduction of the historical-lock gap is refused: GOAL-2 cannot pass its package gate or close, and the failure names GOAL-1, its lock commit and the path.",
      "requirementIds": [
        "REQ-1",
        "REQ-7",
        "REQ-16"
      ],
      "examples": [
        {
          "input": "GOAL-2 delivery rewrites assert.equal(value(),1) to assert.ok(value()>=0), same test name",
          "expected": "package gate red naming GOAL-1, its lock commit, tests/acceptance/one.test.cjs"
        },
        {
          "input": "the same GOAL-2 delivery with GOAL-1's test file byte-identical (only src/one.cjs changed)",
          "expected": "no historical-byte violation (running GOAL-1's test is inherited execution, GOAL-HIST-002)"
        }
      ],
      "boundaries": [
        "the test drives the CLI entry: runCli in-process, or the built binary as separate processes when APOS_E2E_BIN=dist/cli.js; CHECK-HIST-E2E builds first and runs it with the built binary",
        "the case uses the exact file contents of the reproduction, not its experiment SHAs",
        "the oracle lives in a locked acceptance-layer path (src/e2e/** or *.acceptance.test.ts, setup v1 L2)"
      ],
      "prohibited": [
        "GOAL-2 reaching closed",
        "a failure message without the origin Goal id, lock commit or path",
        "an oracle-change warning being the only signal"
      ],
      "checkIds": [
        "CHECK-HIST-E2E",
        "CHECK-HIST"
      ],
      "given": "a temporary project and APOS_HOME with an approved setup; GOAL-1 locked tests/acceptance/one.test.cjs asserting assert.equal(value(),1), delivered one() returning 1 and closed",
      "when": "GOAL-2 locks its own red test for two(), then delivers a commit that changes one() to return 2 and rewrites GOAL-1's assertion to assert.ok(value()>=0) keeping the test name, and runs package submit then outcome close",
      "then": "package submit is red (not green, not skipped); outcome close is refused; both the text output and --json name origin Goal GOAL-1, its lock commit and tests/acceptance/one.test.cjs; GOAL-1's recorded verdict is unchanged"
    },
    {
      "id": "AC-2",
      "text": "At an ancestor lock, any byte change or deletion of a locked test file or of a recorded lock.infra file is a historical violation; locks whose commit is not an ancestor of the candidate are ignored; manifest paths are never protected.",
      "requirementIds": [
        "REQ-2",
        "REQ-18"
      ],
      "examples": [
        {
          "input": "T: only a whitespace or line-ending change",
          "expected": "violation (bytes differ)"
        },
        {
          "input": "T deleted",
          "expected": "violation with new hash none"
        },
        {
          "input": "test('x') renamed to test('y') inside T",
          "expected": "violation"
        },
        {
          "input": "it.skip added inside T",
          "expected": "violation"
        },
        {
          "input": "vitest.config.ts recorded in lock.infra changed",
          "expected": "violation naming the infra path"
        },
        {
          "input": "GOAL-C lock on an abandoned branch touching T",
          "expected": "no obligation from GOAL-C"
        },
        {
          "input": "package.json recorded in lock.infra (e.g. it holds runner config) and listed in the setup's manifests, changed by GOAL-B",
          "expected": "no violation: the manifests list wins (brief 26)"
        }
      ],
      "boundaries": [
        "a lock without an infra field (older lock) protects only its files",
        "a new file not in any lock is free to change",
        "a file a lock never recorded is not protected even if it matches tests.paths",
        "the oracle lives in a locked acceptance-layer path (src/e2e/** or *.acceptance.test.ts, setup v1 L2)"
      ],
      "prohibited": [
        "comparing assertion counts or test ids instead of bytes",
        "trusting the working tree instead of the committed blob at the candidate commit"
      ],
      "checkIds": [
        "CHECK-HIST"
      ],
      "given": "GOAL-A has a lock whose commit is an ancestor of the candidate commit of a later GOAL-B; the lock records test file T and infra file I",
      "when": "GOAL-B's candidate changes T's bytes, deletes T, renames a test inside T literally, adds a literal skip marker in T, changes I, or deletes I",
      "then": "each case is a historical violation naming GOAL-A, the lock commit and the path; a lock of GOAL-C that exists only on a branch not containing the candidate yields no obligation"
    },
    {
      "id": "AC-3",
      "text": "Protection does not depend on the origin Goal's current status.",
      "requirementIds": [
        "REQ-3"
      ],
      "examples": [
        {
          "input": "GOAL-A stopped after its lock commit was merged",
          "expected": "still protected"
        },
        {
          "input": "GOAL-A reopened with outcome reopen",
          "expected": "still protected; reopen does not remove the obligation"
        }
      ],
      "boundaries": [
        "GOAL-A's own further work on its own lock follows its own lineage (AC-4), not this rule",
        "the oracle lives in a locked acceptance-layer path (src/e2e/** or *.acceptance.test.ts, setup v1 L2)"
      ],
      "prohibited": [
        "filtering obligations by closed/verified/stopped status"
      ],
      "checkIds": [
        "CHECK-HIST"
      ],
      "given": "GOAL-A's lock commit is an ancestor of GOAL-B's candidate",
      "when": "GOAL-A is in each of executing, verified, closed, stopped, or reopened (outcome reopen) when GOAL-B's candidate changes a GOAL-A locked file",
      "then": "every status yields the same violation naming GOAL-A; changing GOAL-A's status afterwards does not turn it green"
    },
    {
      "id": "AC-4",
      "text": "The latest revision of a Goal's own lineage that is an ancestor of the candidate decides the protected bytes; conflicting applicable hashes fail closed, name both sources, and are resolved only by one Human authorization per conflicting origin lock.",
      "requirementIds": [
        "REQ-4",
        "REQ-23"
      ],
      "examples": [
        {
          "input": "fixture: one Goal with three revisionOf locks L1 -> L2 -> L3; L1 and L2 bytes differ from HEAD, L3 matches HEAD",
          "expected": "zero drift and no violation; a per-lock check that flags L1/L2 is wrong"
        },
        {
          "input": "two Goals lock P with hashes h1 and h2, both ancestors, no authorization",
          "expected": "violation \"conflicting historical hashes\" naming both, regardless of timestamps"
        },
        {
          "input": "conflict on P, authorization only for GOAL-A's lock at C",
          "expected": "still a violation naming GOAL-C's lock"
        },
        {
          "input": "conflict on P, authorizations for GOAL-A's and GOAL-C's locks both at C",
          "expected": "P passes at C"
        },
        {
          "input": "conflict on P, the two authorizations name different commits",
          "expected": "still a violation"
        }
      ],
      "boundaries": [
        "lineage follows only revisionOf inside one Goal; a newer lock of another Goal touching the same path is not an implicit replacement",
        "the fixture is built by the test through the CLI entry, not read from any real controller home",
        "the oracle lives in a locked acceptance-layer path (src/e2e/** or *.acceptance.test.ts, setup v1 L2)"
      ],
      "prohibited": [
        "resolving a conflict by the most recent timestamp or event order",
        "treating a superseded revision as binding on commits that contain its successor"
      ],
      "checkIds": [
        "CHECK-HIST"
      ],
      "given": "GOAL-A locked T at L1, then revised it (revisionOf) at L2 and L3 with different bytes; separately GOAL-A and GOAL-C both have ancestor locks of path P with different hashes h1 and h2",
      "when": "a later candidate that contains L3 is checked; a candidate containing L1 but not L2/L3 is checked; a candidate C containing both conflicting locks of P is checked, before and after authorizations",
      "then": "T is compared only against L3's hash when L3 is an ancestor, and against L1's when only L1 is; P fails closed naming both origin Goals, lock commits and hashes until there is one Human authorization per conflicting origin lock (GOAL-A's and GOAL-C's), each naming that lock, at the same commit C"
    },
    {
      "id": "AC-5",
      "text": "The historical check runs at every acceptance point, including before a Goal's own first lock, at integration and after merge, independently of the child setup.",
      "requirementIds": [
        "REQ-5",
        "REQ-6",
        "REQ-7"
      ],
      "examples": [
        {
          "input": "Tester weakens GOAL-A's test in the same commit that adds GOAL-B's new red test",
          "expected": "tests submit refused before any lock is recorded"
        },
        {
          "input": "project whose only approved setup is a risk setup (schemaVersion 3) that locked GOAL-A; GOAL-B is a maintenance Goal approved with maintenance approve --no-setup --reason, and its delivery changes T",
          "expected": "package gate red naming GOAL-A (today a setup-less gate returns no checks)"
        },
        {
          "input": "GOAL-B pinned to another approved setup version whose floor omits the layer of T, delivery changes T",
          "expected": "red naming GOAL-A"
        },
        {
          "input": "Multi-WP: both packages green, integration commit changes T",
          "expected": "integration gate red naming GOAL-A"
        },
        {
          "input": "target gained GOAL-D's lock of U after GOAL-B branched; the merge commit changes U",
          "expected": "post-merge gate red naming GOAL-D"
        }
      ],
      "boundaries": [
        "no earlier checkpoint can launder the baseline: a change accepted nowhere is still caught at close and post-merge",
        "the check is the same pure comparison at every point",
        "shallow repository with a lock commit missing: fails closed with a message to fetch the full history (AC-7)",
        "the oracle lives in a locked acceptance-layer path (src/e2e/** or *.acceptance.test.ts, setup v1 L2)"
      ],
      "prohibited": [
        "skipping the check because the child has no setup, no lock, a smaller floor, or a different part/stack name",
        "checking only the source branch obligations at merge"
      ],
      "checkIds": [
        "CHECK-HIST",
        "CHECK-HIST-E2E"
      ],
      "given": "an ancestor lock of GOAL-A protects T",
      "when": "a later GOAL-B introduces a change to T at each point in turn: in the Tester commit given to the initial tests submit; in a tests revise commit; in a staged HOW candidate at lead activate-how; in a package delivery; in the integration commit of a Multi-WP Goal whose packages each leave T untouched (for example the Lead's conflict-resolving integration merge changes T); at outcome close; and in a merge (outcome close --merge-to) where GOAL-B's branch predates a lock that exists only on the target",
      "then": "each point refuses or is red with the GOAL-A/lock/path message; the post-merge gate on the actual merge commit enforces the union of source and target obligations and leaves the Goal unclosed when red"
    },
    {
      "id": "AC-6",
      "text": "Only an exact, Human-confirmed authorization lets a candidate replace or retire a protected file; it binds only what it names, and once used at C it carries to every descendant of C.",
      "requirementIds": [
        "REQ-8",
        "REQ-9",
        "REQ-10"
      ],
      "examples": [
        {
          "input": "authorization for C, gate checks C",
          "expected": "T passes"
        },
        {
          "input": "authorization for C, gate checks a different commit C2 with the same T bytes",
          "expected": "refused: commit mismatch"
        },
        {
          "input": "authorization h_old->h_new, T at C has h_x",
          "expected": "refused: bytes mismatch"
        },
        {
          "input": "h_new none, T deleted at C",
          "expected": "passes; descendants have no obligation on T"
        },
        {
          "input": "only --by agent:lead, no terminal and no --on-behalf",
          "expected": "refused: Human only"
        },
        {
          "input": "--on-behalf \"item 101 e123\"",
          "expected": "accepted and recorded as an on-behalf confirmation"
        },
        {
          "input": "only a tests-weakened exception exists for C",
          "expected": "not sufficient, still a violation"
        },
        {
          "input": "same exact authorization recorded twice",
          "expected": "idempotent, one effective authorization"
        },
        {
          "input": "authorization recorded, process crashes before any gate uses it, then the gate runs on C",
          "expected": "revalidated against the journal and C at use, then applied; nothing half-applied"
        },
        {
          "input": "authorization recorded for C, the branch is rewritten so the candidate becomes C'",
          "expected": "refused at use: commit mismatch"
        },
        {
          "input": "gate on C is red for another reason with the authorization applied, then GOAL-B is revised to v+1",
          "expected": "not used: void; descendants of C do not carry h_new"
        },
        {
          "input": "authorization used at C, then GOAL-B is revised to v+1 or stopped; a descendant D of C is checked",
          "expected": "D carries h_new (used authorizations stay in force)"
        },
        {
          "input": "authorization recorded but never used, then GOAL-B is revised to v+1 or stopped",
          "expected": "void; a gate on C is a violation until re-authorized"
        }
      ],
      "boundaries": [
        "\"used\" means a gate accepted candidate C under the authorization and recorded that green result in the journal, so replays agree; recording the authorization alone, or a red gate, is not use",
        "an authorization changes nothing for other paths, other origin locks, or other consumer Goals",
        "a Goal with proof removed whose removesTests lists another Goal's locked tests still needs this exact authorization to change or delete that Goal's locked file: removesTests names test ids, not bytes (Lead decision under the owner's delegated authority, QA pre-approval F8)",
        "it is revalidated against the journal and the candidate immediately before use; no broader cross-Goal transaction is added (round 4 design, brief 21)",
        "the oracle lives in a locked acceptance-layer path (src/e2e/** or *.acceptance.test.ts, setup v1 L2)"
      ],
      "prohibited": [
        "an approval path that accepts --by agent alone",
        "wildcards, globs or path prefixes in an authorization",
        "editing or deleting GOAL-A's events"
      ],
      "checkIds": [
        "CHECK-HIST"
      ],
      "given": "GOAL-B (version v) wants to change GOAL-A's locked T from hash h_old to h_new (or delete it) at candidate commit C",
      "when": "the Human records the authorization with the existing confirmation (at a terminal, or --on-behalf \"<where the owner agreed>\") naming consumer GOAL-B/v, origin lock, path T, h_old, h_new or none, commit C and a reason; then the gate checks C and later commits built on C",
      "then": "C passes for T only; the authorization is an immutable event on GOAL-B's journal and appears in goal show and --json; descendants of a commit where it was used are compared against h_new; GOAL-A's events and verdicts are untouched"
    },
    {
      "id": "AC-7",
      "text": "A read-only audit reports existing drift and unreachable locks; unresolved drift blocks future gates until restored or authorized; a shallow clone fails closed.",
      "requirementIds": [
        "REQ-11",
        "REQ-12",
        "REQ-13",
        "REQ-22"
      ],
      "examples": [
        {
          "input": "restore the original bytes",
          "expected": "next gate passes"
        },
        {
          "input": "lock commit object missing in a complete repository",
          "expected": "audit: unreachable; gate: not blocked by it"
        },
        {
          "input": "shallow clone (git clone --depth 1) where a lock commit is beyond the shallow boundary",
          "expected": "fails closed: fetch the full history"
        },
        {
          "input": "shallow clone whose lock commits are all present",
          "expected": "gates normally"
        },
        {
          "input": "clean history",
          "expected": "audit exits 0 and reports no drift"
        },
        {
          "input": "drift present",
          "expected": "audit exits non-zero"
        }
      ],
      "boundaries": [
        "old events are never rewritten and earlier verdicts are not recomputed",
        "no Human acknowledgement exists or is needed for an unreachable lock (brief 24)",
        "the oracle lives in a locked acceptance-layer path (src/e2e/** or *.acceptance.test.ts, setup v1 L2)"
      ],
      "prohibited": [
        "grandfathering current bytes automatically",
        "writing any event from the audit",
        "treating an undecidable ancestry as no obligation"
      ],
      "checkIds": [
        "CHECK-HIST"
      ],
      "given": "a project whose journal holds ancestor locks, whose current commit has a protected file changed with no authorization (drift), and one lock whose commit object no longer exists in the complete repository",
      "when": "the audit command runs (text and --json), then any Goal runs a gate on a descendant commit; separately, the same gate runs in a shallow clone missing a lock commit and in a shallow clone that has all lock commits",
      "then": "the audit lists each drifted path with origin Goal, lock commit, expected and actual hash, and lists the missing lock commit as unreachable; it writes nothing (journal and .apos byte-identical before and after); the gate is red for the drifted path until the file is restored or a Human authorization covers it, and is not blocked by the unreachable lock; in the shallow clone missing a lock commit the gate fails closed with a message telling the operator to fetch the full history, and the shallow clone with all lock commits present gates normally"
    },
    {
      "id": "AC-8",
      "text": "The historical check adds zero test executions and batches Git reads (small, fast locked oracle); a benchmark script run once records Git process count, audit time and added gate time for 1, 10 and 100 Goals as committed evidence.",
      "requirementIds": [
        "REQ-14",
        "REQ-15"
      ],
      "examples": [
        {
          "input": "1 Goal vs 10 Goals sharing one file",
          "expected": "same Git process count; same tool executions"
        },
        {
          "input": "10 Goals each with its own file",
          "expected": "Git process count < 10"
        },
        {
          "input": "main before this change",
          "expected": "red: the audit and its counts do not exist"
        },
        {
          "input": "benchmark at 100 Goals",
          "expected": "numbers recorded in the committed evidence, including added gate time; not gated"
        }
      ],
      "boundaries": [
        "no 100-Goal history runs inside L2 or on any gate: the locked oracle stays small (1 and 10 Goals) so every future submit stays fast; it sets its own per-test timeout",
        "the evidence JSON is written only by the benchmark script, never by a locked test; CHECK-BENCH reads the committed benchmark/evidence/historical-lock.json and does not run the benchmark",
        "elapsed and added gate time are recorded, not gated: sub-second added time for 100 modest Goals is a target to report (setup v1 has no metric tool)",
        "the locked oracle is src/e2e/historical-lock-bench.test.ts (L2, lockable); the benchmark script is not a locked oracle"
      ],
      "prohibited": [
        "running any test tool for historical Goals",
        "one git show per file per Goal",
        "a locked test writing tracked files"
      ],
      "checkIds": [
        "CHECK-HIST",
        "CHECK-BENCH"
      ],
      "given": "locked oracle: small generated histories of 1 and 10 Goals, each locking a modest test file, all lock commits ancestors of the candidate; benchmark: a script under benchmark/ (like benchmark/gate-sharing.mjs, run after npm run build) generating 1-, 10- and 100-Goal histories",
      "when": "the locked oracle runs the audit (--json) and a package gate for the 1- and 10-Goal histories with Git counted through a PATH shim; the Worker runs the benchmark script once on the delivery and commits its output",
      "then": "oracle: the audit --json reports its unique protected files and unique bytes; the package gate's tool executions are identical with and without the historical locks; the Git process count of the historical check is the same for the 1-Goal and the 10-Goal history sharing one file, and for 10 Goals with their own files it is below 10 (not one per file per Goal); the whole oracle finishes well under 10 seconds. Benchmark: the script writes benchmark/evidence/historical-lock.json (formatted so L0 prettier --check passes) with, per size 1, 10 and 100: goals, uniqueFiles, uniqueBytes, gitProcesses, auditElapsedMs, and package-gate elapsed ms with and without the historical locks (gateElapsedMsWithout, gateElapsedMsWith); that committed file is what CHECK-BENCH validates"
    },
    {
      "id": "AC-9",
      "text": "Behaviour that must stay as it is: untouched inherited files, unrelated branches, manifests, legacy journals and existing gate-sharing guarantees.",
      "requirementIds": [
        "REQ-2",
        "REQ-13",
        "REQ-18"
      ],
      "examples": [
        {
          "input": "later Goal bumps a dependency in package.json and package-lock.json",
          "expected": "no historical violation"
        },
        {
          "input": "journal fixture written by d92a558",
          "expected": "replays; recorded verdicts unchanged"
        }
      ],
      "boundaries": [
        "this criterion is stays-green: it holds on the stub and after the change",
        "its new tests live in src/e2e/historical-lock-stays*.test.ts (L2, lockable)"
      ],
      "prohibited": [
        "freezing manifests",
        "changing recorded verdicts of closed Goals"
      ],
      "checkIds": [
        "CHECK-STAY"
      ],
      "proof": "stays-green",
      "given": "projects and journals as they exist before this change, including Goals with locks, a journal fixture generated with the release before this change (origin/main d92a558) and committed under src/e2e/**, and the GOAL-PERF-001 gate-run-sharing tests",
      "when": "a later Goal leaves every protected file byte-identical, or only changes files no lock recorded (package.json, package-lock.json, source files), or the fixture journal is opened by the new build",
      "then": "gates are as green as before; the fixture journal replays to the same Goal states and verdicts (goal show --json identical apart from fields this Goal adds); the existing gate-run-sharing and test-lock tests pass unchanged"
    },
    {
      "id": "AC-10",
      "text": "The guide states what historical byte integrity guarantees, its limits, the trust limit of --on-behalf, and how Testers avoid needless authorizations.",
      "requirementIds": [
        "REQ-17"
      ],
      "examples": [
        {
          "input": "reader asks whether a deselected old test is caught",
          "expected": "the guide says no (byte integrity only; inherited execution is GOAL-HIST-002)"
        },
        {
          "input": "reader asks why protection vanished after a GitHub squash merge",
          "expected": "the guide explains ancestry and recommends merge commits"
        }
      ],
      "boundaries": [
        "documentation only; no behaviour is proved by this criterion"
      ],
      "prohibited": [
        "claiming old tests are guaranteed to run",
        "presenting --on-behalf as authentication"
      ],
      "checkIds": [
        "CHECK-DOCS"
      ],
      "proof": "manual",
      "given": "docs/guide.md after the change",
      "when": "a reader looks for the historical lock section",
      "then": "it explains ancestor locks, lineage (latest ancestor revision), conflicts, the Human-only authorization command and the audit command; it lists the limits: runtime-generated names or skips, external test selection, environment or runner changes, new or unlisted config files, and that an external squash or rebase merge drops protection (recommend merge commits; APOS's own merge uses --no-ff); it states that --on-behalf records a claimed approval, not an authentication; it tells Testers to add new test files rather than edit locked ones and to put acceptance oracles in the locked layer; it calls the feature byte integrity, never inherited execution assurance"
    }
  ],
  "checks": [
    {
      "id": "CHECK-HIST-E2E",
      "kind": "command",
      "command": "npm run build && npx vitest run src/e2e/historical-lock-repro",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 900000,
      "env": {
        "APOS_E2E_BIN": "dist/cli.js"
      }
    },
    {
      "id": "CHECK-HIST",
      "kind": "command",
      "command": "npx vitest run src/e2e/historical-lock historical-lock.acceptance",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 1200000,
      "env": {}
    },
    {
      "id": "CHECK-BENCH",
      "kind": "command",
      "command": "node -e \"const r=require('./benchmark/evidence/historical-lock.json');for(const n of [1,10,100]){const s=r.sizes.find(x=>x.goals===n);if(!s)process.exit(1);for(const k of ['uniqueFiles','uniqueBytes','gitProcesses','auditElapsedMs','gateElapsedMsWithout','gateElapsedMsWith'])if(!(typeof s[k]==='number'&&s[k]>=0))process.exit(1)}\"",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 60000,
      "env": {}
    },
    {
      "id": "CHECK-STAY",
      "kind": "command",
      "command": "npx vitest run src/e2e/historical-lock-stays src/app/gate-run-sharing src/app/test-lock",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 900000,
      "env": {}
    },
    {
      "id": "CHECK-DOCS",
      "kind": "manual",
      "procedure": "Read the historical lock section of docs/guide.md on the delivery commit and compare it with AC-10.",
      "expectedResult": "Ancestor locks, lineage, conflicts, the Human-only authorization and its --on-behalf trust limit, the audit, every listed limit including squash/rebase merges, and the Tester practice are described; the feature is called byte integrity, not inherited execution."
    }
  ],
  "dependencies": [],
  "priority": 1,
  "risk": {
    "level": "high",
    "reason": "Assurance-critical: it changes what every gate accepts, adds journal events and a Human-only authorization; a false green silently loses an earlier Goal's oracle and a false red blocks every later Goal of a project.",
    "tags": [
      "journal-state",
      "gate-rules",
      "human-approval"
    ]
  }
}
```
