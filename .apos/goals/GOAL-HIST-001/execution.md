# EXEC-HIST-001 v1: solo-phased

One pure check feeds every gate. Phase 1: a domain module derives the historical obligations for a candidate commit C from the journal (every Goal's tests-locked events: files and infra hashes, revisionOf lineage, used historical authorizations) plus ancestry facts. It keeps only the locks whose commit is an ancestor of C, except the consumer Goal's own lineage. Within one Goal's lineage the latest ancestor revision wins. Paths in the pinned setup's manifests list are dropped. Conflicting hashes between Goals fail closed. Origin status is never read. The domain never runs Git. An app-level batched Git reader (a few processes: one rev-list or merge-base batch, one ls-tree and one cat-file --batch per operation, a shallow probe) supplies ancestry and blob hashes at C. Phase 2: the same compare runs as gate check APOS-HISTORICAL, in new files rather than in the 400-line gate files. It runs at tests submit (before any lock event), tests revise, lead activate-how, package submit, integration gate, outcome close and post-merge on the real merge commit, using the union of source and target obligations. It also runs for setup-less Goals and for any floor, because it executes no test tool. Phase 3: the Human-only authorization event and command, then the read-only audit command. Phase 4: the benchmark script and evidence, then the guide and skill text. FROZEN CONTRACT for the Tester (CLI only, through runCli from src/cli.ts, or the built dist/cli.js when APOS_E2E_BIN is set). (a) `apos tests authorize-history <goalId> --origin-goal <id> --lock <full sha> --path <repo path> --old <sha256> --new <sha256|none> --commit <full candidate sha> --reason <text> [--goal-version <n>] [--on-behalf <where the Human agreed>] [--json]`. It is a Human command: the existing terminal confirmation, or --on-behalf. `--by agent:<x>` alone is refused. `--goal-version` defaults to the Goal's current version, and a mismatch is refused. Exact repeats are idempotent. No wildcards or globs are allowed. For a conflict, run it once per conflicting origin lock at the same commit. (b) `apos tests audit-history [--commit <sha>] [--json]` (default HEAD). It is read-only. Exit 0 means clean, 1 means drift or a conflict, 3 means undecidable (a shallow clone missing an applicable lock commit). Its --json is {commit, shallow, uniqueFiles, uniqueBytes, drift:[{path, originGoal, lockCommit, expected, actual}], conflicts:[{path, sources:[{originGoal, lockCommit, hash}]}], unreachable:[{originGoal, lockCommit}]}, where actual is the sha256 or the string "none" when the file was deleted. (c) A violation fails gate check APOS-HISTORICAL. Each text line names the origin Goal id, the full lock commit and the path, and contains "conflicting historical hashes" for a conflict and "fetch the full history" for a shallow repository. The --json of tests submit, package submit, integration gate and outcome close adds a top-level historicalViolations:[{kind: modified|deleted|conflict|shallow, path, originGoal, lockCommit, expected, actual}], where a conflict carries sources instead of a single originGoal. Recorded authorizations appear in goal show --json as historicalAuthorizations:[{originGoal, lockCommit, path, old, new, commit, goalVersion, reason, by, onBehalf?, used}].

```json
{
  "id": "EXEC-HIST-001",
  "version": 1,
  "goalId": "GOAL-HIST-001",
  "goalVersion": 1,
  "mode": "solo-phased",
  "approach": "One pure check feeds every gate. Phase 1: a domain module derives the historical obligations for a candidate commit C from the journal (every Goal's tests-locked events: files and infra hashes, revisionOf lineage, used historical authorizations) plus ancestry facts. It keeps only the locks whose commit is an ancestor of C, except the consumer Goal's own lineage. Within one Goal's lineage the latest ancestor revision wins. Paths in the pinned setup's manifests list are dropped. Conflicting hashes between Goals fail closed. Origin status is never read. The domain never runs Git. An app-level batched Git reader (a few processes: one rev-list or merge-base batch, one ls-tree and one cat-file --batch per operation, a shallow probe) supplies ancestry and blob hashes at C. Phase 2: the same compare runs as gate check APOS-HISTORICAL, in new files rather than in the 400-line gate files. It runs at tests submit (before any lock event), tests revise, lead activate-how, package submit, integration gate, outcome close and post-merge on the real merge commit, using the union of source and target obligations. It also runs for setup-less Goals and for any floor, because it executes no test tool. Phase 3: the Human-only authorization event and command, then the read-only audit command. Phase 4: the benchmark script and evidence, then the guide and skill text. FROZEN CONTRACT for the Tester (CLI only, through runCli from src/cli.ts, or the built dist/cli.js when APOS_E2E_BIN is set). (a) `apos tests authorize-history <goalId> --origin-goal <id> --lock <full sha> --path <repo path> --old <sha256> --new <sha256|none> --commit <full candidate sha> --reason <text> [--goal-version <n>] [--on-behalf <where the Human agreed>] [--json]`. It is a Human command: the existing terminal confirmation, or --on-behalf. `--by agent:<x>` alone is refused. `--goal-version` defaults to the Goal's current version, and a mismatch is refused. Exact repeats are idempotent. No wildcards or globs are allowed. For a conflict, run it once per conflicting origin lock at the same commit. (b) `apos tests audit-history [--commit <sha>] [--json]` (default HEAD). It is read-only. Exit 0 means clean, 1 means drift or a conflict, 3 means undecidable (a shallow clone missing an applicable lock commit). Its --json is {commit, shallow, uniqueFiles, uniqueBytes, drift:[{path, originGoal, lockCommit, expected, actual}], conflicts:[{path, sources:[{originGoal, lockCommit, hash}]}], unreachable:[{originGoal, lockCommit}]}, where actual is the sha256 or the string \"none\" when the file was deleted. (c) A violation fails gate check APOS-HISTORICAL. Each text line names the origin Goal id, the full lock commit and the path, and contains \"conflicting historical hashes\" for a conflict and \"fetch the full history\" for a shallow repository. The --json of tests submit, package submit, integration gate and outcome close adds a top-level historicalViolations:[{kind: modified|deleted|conflict|shallow, path, originGoal, lockCommit, expected, actual}], where a conflict carries sources instead of a single originGoal. Recorded authorizations appear in goal show --json as historicalAuthorizations:[{originGoal, lockCommit, path, old, new, commit, goalVersion, reason, by, onBehalf?, used}].",
  "risks": [
    "Over-protection: a false red would block every later Goal of a project. The criteria are ancestry plus lineage, with manifests excluded, and AC-9 stays-green guards this.",
    "Under-protection: a gate point that skips the check (setup-less path, integration-only change, post-merge target side) reopens the hole. The check is wired through one shared function and tested at each point.",
    "Older APOS builds reject unknown Goal events, so a journal with the new authorization event cannot be read by them. The release notes in the guide must say this. Gate results that record used authorizations stay additive and optional so that old journals replay.",
    "The 400-line file limit: gate-service.ts and assurance-service.ts are already at the limit, so the new logic goes in new files and the wiring stays small.",
    "Infra protection churn: after this ships, APOS Goals that edit tsconfig.json, vitest.config.ts or src/test-setup.ts need a historical authorization in addition to needs-human.",
    "Skill text is promoted from a development copy (scripts/promote-skills.mjs). Any change made here to skills/apos-lead or skills/apos-tester must be reconciled with that copy.",
    "A shallow clone or a missing lock object is easy to get wrong in either direction. It is handled exactly as brief 24 says and tested in both shallow cases."
  ],
  "baseCommit": "d92a558de84f0e0c515131fc7655a7b44a1240b8",
  "sourceSha256": "7e77be51f0349932471885866f2fa2803b23ee45ac39f7663e8a3eca648934bb",
  "rationale": "One owner keeps the obligation model, the Git reader and every gate point in one context: the design warns that partial enforcement is a hole. All acceptance criteria come from one pure comparison, so splitting it into packages would only add interface churn and integration risk.",
  "sharedPaths": [],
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
  ],
  "entries": [
    "src/cli.ts runCli (existing; the acceptance tests call APOS only through the CLI, in-process or as dist/cli.js when APOS_E2E_BIN is set)",
    "apos tests authorize-history <goalId> --origin-goal <id> --lock <sha> --path <path> --old <sha256> --new <sha256|none> --commit <sha> --reason <text> [--goal-version <n>] [--on-behalf <text>] [--json]",
    "apos tests audit-history [--commit <sha>] [--json] (exit 0 clean, 1 drift/conflict, 3 undecidable/shallow)",
    "gate check APOS-HISTORICAL and the historicalViolations field of the --json of tests submit, package submit, integration gate and outcome close",
    "historicalAuthorizations in apos goal show <id> --json"
  ],
  "acceptanceMapping": [
    {
      "acceptanceId": "AC-1",
      "verification": "An L2 e2e test, src/e2e/historical-lock-repro*.test.ts, replays the reproduction through the CLI with the exact file contents. Run with APOS_E2E_BIN=dist/cli.js by CHECK-HIST-E2E, and in-process by CHECK-HIST. GOAL-2's package submit is red with APOS-HISTORICAL. outcome close is refused. The text output and historicalViolations name GOAL-1, its lock commit and tests/acceptance/one.test.cjs. GOAL-1's recorded verdict is unchanged. A delivery that only changes src/one.cjs has no violation."
    },
    {
      "acceptanceId": "AC-2",
      "verification": "L2 tests under src/e2e/historical-lock*.test.ts. They cover each change to a locked file T or a lock.infra file I: whitespace, deletion, a literal rename, a literal skip, an infra change and an infra deletion. Each is red with origin, lock and path. A lock on a branch that does not contain the candidate gives no obligation. A manifests path recorded in lock.infra is never protected. A lock without infra protects only its files. A file no lock recorded is free. Blobs are read at the candidate commit, never from the working tree."
    },
    {
      "acceptanceId": "AC-3",
      "verification": "The same violation is red with GOAL-A executing, verified, closed, stopped and reopened. Changing GOAL-A's status afterwards does not turn the gate green."
    },
    {
      "acceptanceId": "AC-4",
      "verification": "A lineage fixture L1 -> L2 -> L3 where only L3 matches HEAD gives no violation and zero drift. A candidate containing only L1 is compared with L1. Two Goals with ancestor locks of P at h1 and h2 fail closed with \"conflicting historical hashes\" naming both, whatever the timestamps. P passes only with one Human authorization per conflicting origin lock, all at the same commit C. One authorization alone, or authorizations at different commits, stays red."
    },
    {
      "acceptanceId": "AC-5",
      "verification": "The check runs at each gate point with a change to T. tests submit refuses before any lock event. It is also exercised at tests revise, lead activate-how, package submit, Multi-WP integration gate (integration-only change), outcome close, and outcome close --merge-to where the target gained another Goal's lock (post-merge union, the Goal stays unclosed). It covers a maintenance Goal approved with --no-setup in a project whose setup is a risk setup, and a Goal pinned to another setup version whose floor omits T's layer."
    },
    {
      "acceptanceId": "AC-6",
      "verification": "tests authorize-history is tested with its exact fields. It passes only T at C. A different commit, different bytes, a rewritten branch or an unrelated path or lock is refused. --by agent alone is refused, --on-behalf is accepted and recorded, and a tests-weakened exception is not enough. An exact repeat is idempotent, and a crash before use leaves the authorization recorded but unused. Use is recorded with the green gate result: descendants of C carry the new hash after the Goal is revised or stopped. An authorization never used is void after revise or stop. The authorization appears in goal show --json, and GOAL-A's events are untouched."
    },
    {
      "acceptanceId": "AC-7",
      "verification": "tests audit-history (text and --json) lists drift with origin, lock and the expected and actual hashes, and lists a missing lock object as unreachable. Journal and .apos stay byte-identical, with exit 0 when clean and non-zero on drift. A gate on a descendant is red for the drift until the file is restored or authorized, and an unreachable lock in a complete repository blocks nothing. A shallow clone missing a lock commit fails closed with \"fetch the full history\". A shallow clone that has all lock commits gates normally."
    },
    {
      "acceptanceId": "AC-8",
      "verification": "src/e2e/historical-lock-bench.test.ts (L2) counts Git through a PATH shim on 1- and 10-Goal histories. The tool executions of the package gate are equal with and without the historical locks. Git processes are equal for 1 Goal and for 10 Goals sharing one file, and fewer than 10 for 10 Goals with their own files. The audit --json reports uniqueFiles and uniqueBytes. The test stays well under 10 seconds. The Worker runs node benchmark/historical-lock.mjs once after npm run build (not a *.test.mjs, so the L3 bench tool does not pick it up). It commits benchmark/evidence/historical-lock.json, prettier-formatted, for sizes 1, 10 and 100, and CHECK-BENCH validates it."
    },
    {
      "acceptanceId": "AC-9",
      "verification": "Stays-green tests in src/e2e/historical-lock-stays*.test.ts cover two cases. Byte-identical protected files and manifest or source-only changes are green. A journal fixture written with d92a558, committed under src/e2e/**, replays to the same states and verdicts. CHECK-STAY also runs the existing src/app/gate-run-sharing and src/app/test-lock tests unchanged."
    },
    {
      "acceptanceId": "AC-10",
      "verification": "docs/guide.md gets a section on historical lock byte integrity. It covers ancestor locks, lineage, conflicts, both commands, every limit including squash and rebase merges, the --on-behalf trust limit, Tester practice (add new files, put oracles in the locked layer) and the old-build compatibility note. The CLI reference covers both commands for src/cli-docs. The Human reads it at CHECK-DOCS."
    }
  ],
  "verificationStrategy": "The Tester locks L2 acceptance tests that drive the CLI only, using runCli or dist/cli.js; fixture helpers live in *.test-support.ts. They are red on the stub base because the commands, the check id and the JSON fields do not exist yet. The Worker builds in phases with focused unit tests next to each new module. Before handing over, the Worker runs CHECK-HIST, CHECK-HIST-E2E (after npm run build), CHECK-STAY, the L0 checks (tsc, eslint, prettier, depcruise) and L1. The Worker also runs the benchmark once and commits its evidence for CHECK-BENCH. A separate post-build review then checks the real APOS repo with tests audit-history: zero drift is expected through the GOAL-PERF-001 lineage 91e232d -> 4234db6 -> 4aa31a2. It also confirms that no other Goal's locked test changed in the diff."
}
```
