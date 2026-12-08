# WP-MAIN v1: A later Goal can no longer silently modify or delete a test file or recorded test-infrastructure file locked by an earlier Goal on its ancestry; the only way through is an exact, Human-only authorization, and existing drift is reported and must be resolved.

```json
{
  "id": "WP-MAIN",
  "goalId": "GOAL-HIST-001",
  "goalVersion": 1,
  "version": 1,
  "owner": "lead",
  "outcome": "A later Goal can no longer silently modify or delete a test file or recorded test-infrastructure file locked by an earlier Goal on its ancestry; the only way through is an exact, Human-only authorization, and existing drift is reported and must be resolved.",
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
  "dependencies": [],
  "interfaces": [
    "EXEC-HIST-001@v1"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "The real-CLI reproduction of the historical-lock gap is refused: GOAL-2 cannot pass its package gate or close, and the failure names GOAL-1, its lock commit and the path.",
      "goalAcceptanceId": "AC-1",
      "checkIds": [
        "CHECK-HIST-E2E",
        "CHECK-HIST"
      ]
    },
    {
      "id": "AC-2",
      "text": "At an ancestor lock, any byte change or deletion of a locked test file or of a recorded lock.infra file is a historical violation; locks whose commit is not an ancestor of the candidate are ignored; manifest paths are never protected.",
      "goalAcceptanceId": "AC-2",
      "checkIds": [
        "CHECK-HIST"
      ]
    },
    {
      "id": "AC-3",
      "text": "Protection does not depend on the origin Goal's current status.",
      "goalAcceptanceId": "AC-3",
      "checkIds": [
        "CHECK-HIST"
      ]
    },
    {
      "id": "AC-4",
      "text": "The latest revision of a Goal's own lineage that is an ancestor of the candidate decides the protected bytes; conflicting applicable hashes fail closed, name both sources, and are resolved only by one Human authorization per conflicting origin lock.",
      "goalAcceptanceId": "AC-4",
      "checkIds": [
        "CHECK-HIST"
      ]
    },
    {
      "id": "AC-5",
      "text": "The historical check runs at every acceptance point, including before a Goal's own first lock, at integration and after merge, independently of the child setup.",
      "goalAcceptanceId": "AC-5",
      "checkIds": [
        "CHECK-HIST",
        "CHECK-HIST-E2E"
      ]
    },
    {
      "id": "AC-6",
      "text": "Only an exact, Human-confirmed authorization lets a candidate replace or retire a protected file; it binds only what it names, and once used at C it carries to every descendant of C.",
      "goalAcceptanceId": "AC-6",
      "checkIds": [
        "CHECK-HIST"
      ]
    },
    {
      "id": "AC-7",
      "text": "A read-only audit reports existing drift and unreachable locks; unresolved drift blocks future gates until restored or authorized; a shallow clone fails closed.",
      "goalAcceptanceId": "AC-7",
      "checkIds": [
        "CHECK-HIST"
      ]
    },
    {
      "id": "AC-8",
      "text": "The historical check adds zero test executions and batches Git reads (small, fast locked oracle); a benchmark script run once records Git process count, audit time and added gate time for 1, 10 and 100 Goals as committed evidence.",
      "goalAcceptanceId": "AC-8",
      "checkIds": [
        "CHECK-HIST",
        "CHECK-BENCH"
      ]
    },
    {
      "id": "AC-9",
      "text": "Behaviour that must stay as it is: untouched inherited files, unrelated branches, manifests, legacy journals and existing gate-sharing guarantees.",
      "goalAcceptanceId": "AC-9",
      "checkIds": [
        "CHECK-STAY"
      ]
    },
    {
      "id": "AC-10",
      "text": "The guide states what historical byte integrity guarantees, its limits, the trust limit of --on-behalf, and how Testers avoid needless authorizations.",
      "goalAcceptanceId": "AC-10",
      "checkIds": [
        "CHECK-DOCS"
      ]
    }
  ],
  "integration": "Solo: the package is the whole Goal",
  "paths": [
    "src/domain/**",
    "src/ports/**",
    "src/store/**",
    "src/app/**",
    "src/cli/**",
    "src/cli.ts",
    "src/cli-app.ts",
    "src/cli-docs.test.ts",
    "src/e2e/**",
    "benchmark/**",
    "docs/**",
    "README.md",
    "skills/apos-lead/**",
    "skills/apos-tester/**",
    "skills/apos-worker/**",
    ".agents/skills/apos-lead/**",
    ".agents/skills/apos-tester/**",
    ".agents/skills/apos-worker/**"
  ],
  "stubPaths": [
    "src/cli.ts"
  ]
}
```
