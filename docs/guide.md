# APOS operating guide

[← Project overview](../README.md) · [Install](#install) · [Quick start](#quick-start) · [CLI reference](#cli-reference) · [Limits](#limits)

## Purpose

Plenty of tools run coding agents. Almost none check that the software they ship does the **right thing** and meets a **quality bar**; most let the LLM answer that question itself. APOS v3 is that check, standing outside any orchestrator:

- A Goal is written from a verbatim source, with every requirement mapped to acceptance criteria and to checks a machine can run.
- Work is delivered as commits. `apos package submit` runs the Goal's checks in a fresh detached checkout of that exact commit, compares failures against the base commit, and records `green`, `red`, `needs-human` or `unverifiable`.
- A Goal is verified only on a green gate, and only the commit of the last green gate can be closed.

LLMs may write code, tests and plans. What an LLM says is never the proof.

Design: [`docs/superpowers/specs/2026-11-22-apos-v3-design.md`](superpowers/specs/2026-11-22-apos-v3-design.md) (Vietnamese). Phase-1 plan: [`docs/superpowers/plans/2026-11-22-apos-v3-dot1.md`](superpowers/plans/2026-11-22-apos-v3-dot1.md). Safety cases: [`docs/fault-injection.md`](fault-injection.md).

## How it works

| Who | Decides | Commands |
| --- | --- | --- |
| **PM + Human** | WHAT: which Goals, outcome, acceptance, budget | `goal create --source`, **gate A** `goal approve` |
| **Human** | Which approved Goal is worked next | **gate B** `goal select` |
| **Lead** (agent or person) | HOW: Solo or Multi-WP, packages, base commit. No Human approval | `lead propose`, `package add`, `lead commit` |
| **Tester** (a separate agent) | Acceptance tests and stubs before any code, for a Goal pinned to a setup that says where tests are | `tests submit`, `tests revise` |
| **Whoever writes the code** | Commits on top of the commit that locked the tests (or the plan's base commit) | their own tools; APOS is not involved |
| **APOS** (no LLM) | Machine checks of the plan, the gate on each submitted commit, verification, budget | `package submit`, `integration gate`, `integration complete` |
| **Human** | Whether to close (and merge) | **gate D** `outcome close [--merge-to <branch>]`, `revise`, `stop` |

When the Lead chooses Multi-WP, APOS only **notifies** the Human (`apos inbox`); it does not wait for approval.

```mermaid
flowchart TD
    subgraph Human1["Human and PM"]
        A[Source brief] --> B[goal create<br/>source snapshot + sha256]
        B --> C[goal approve<br/>gate A: scope + minutes + attempts]
        C --> D[goal select<br/>gate B]
    end
    subgraph Lead["Lead (outside APOS)"]
        D --> E[lead propose<br/>Solo or Multi-WP, baseCommit]
        E --> F[lead commit<br/>APOS checks the plan]
        F --> T[tester: tests + stubs<br/>tests submit: red for the right reason, then locked]
        T --> G[code is written on a commit<br/>that contains the locked commit]
    end
    subgraph Apos["APOS"]
        G --> I{package submit<br/>gate in a fresh checkout}
        I -- red --> K[reasons printed, attempt counted]
        K --> G
        I -- green, Solo --> M[Goal verified]
        I -- green, Multi-WP --> J[integration gate and complete]
        J --> M
    end
    subgraph Human2["Human"]
        M --> N[apos inbox]
        N --> O[outcome close --merge-to<br/>gate D: only the last green commit]
        O --> P[post-merge gate]
    end
```

### Human-only commands

`goal approve`, `goal appetite`, `goal select`, `bug approve`, `maintenance approve`, `hotfix`, `outcome close`, `outcome revise`, `outcome reopen`, `outcome stop` and `gate confirm` (plus `gate run --base` and `blocker resolve`) are Human decisions; `setup approve` is one too, and `--baseline-missing` (accepting a repo with no tests) is the Human's to say. Each one makes you **type the Goal id (for `hotfix`, the short sha of the commit) back in an interactive terminal**; without a terminal (an agent, a script, a pipe) it is refused and nothing is written. When the Human has said yes elsewhere (say, a click on a task item), pass `--on-behalf "<why>"`: the command runs without asking and the text is recorded. Either way the event carries a `confirmation` entry, so the log shows who decided how.

`goal appetite` is the Human's decision to change the budget, never the scope.

## Install

Requirements: **Node.js 24+** and **Git**. Nothing else: APOS starts no agent.

```bash
npm ci
npm run build
node dist/cli.js --repo /path/to/project init
```

To get a shared `apos` command instead of `node dist/cli.js`, run `npm run build && npm link` once (it works through the symlink `npm link` and `npm install -g` create). A later `npm run build` keeps `dist/cli.js` executable, so the link keeps working after an update.

For a local beta artifact, run `npm ci` and `npm pack` in the APOS checkout. The `prepack` script builds the CLI in a temporary directory, so the build dependencies must be installed. If `dist/` already exists, it must exactly match the clean build; otherwise packing stops without deleting it, so inspect it before removing or moving it. Install the resulting `.tgz` into a separate directory with `npm install --prefix /path/to/apos-install /path/to/apos-0.1.0-beta.3.tgz`, then run `/path/to/apos-install/node_modules/.bin/apos` (on Windows, run `apos-install\node_modules\.bin\apos.cmd`). The tarball contains the CLI, bundled skills, catalog and Go adapter; npm must also be able to obtain the runtime dependencies from its cache or registry. It is not a self-contained offline bundle. To update, install the new tarball at the same prefix; to remove the CLI, run `npm uninstall --prefix /path/to/apos-install apos`. Removing the CLI does not remove project `.apos` data or agent instructions. Run `npm run test:package` to check a clean build and installation; it copies the current tracked and non-ignored untracked files, and needs Git, npm and access to dependencies. Its Go checks need Go and gotestsum and report a skip when either is missing; CI requires both. The package test replaces and rolls back two synthetic version numbers of the same build at one prefix, and checks the fixture project’s APOS files, agent instructions and controller home survive replacement and removal; it does not establish compatibility between different releases. Before rolling back a real project, review the version compatibility warning below and restore a consistent backup when needed: reinstalling an older tarball does not reverse data migrations or newer events. Windows and Linux are covered by the package CI matrix; an individual run only proves its own platform and prerequisites. Builds are not guaranteed byte-for-byte reproducible.

`init` commits `.apos/project.yaml`, copies of the role skills under `.apos/skills/` (`apos-core` as `_core/execute.md`, plus `pm`, `lead`, `worker`, `reviewer`, `tester`) and entrypoint copies under `.claude/skills/` and `.agents/skills/`. `init` also writes a short block, between `<!-- apos:begin ... -->` and `<!-- apos:end -->`, into `AGENTS.md` (created if missing) so that every agent of the project knows it must go through APOS: Goals and roles, done only when `apos package submit` is green, no edits to `.apos/` (apart from a Goal's `reviews/` and `evidence/` folders) or locked tests, no Human commands. Running `init` again replaces only the text between the markers; the rest of the file is kept byte for byte. `CLAUDE.md` is created with `@AGENTS.md`; an existing one without that line gets a marked block holding it, and one that already imports `AGENTS.md` is left alone. Both files go into the same commit (a file with uncommitted edits of yours is written but left for you to commit). Pass `--no-agents-md` to skip both. `init` refuses a missing skill or one written for another contract version (`apos-contract: 3`).

When recording a local artifact, record the base commit (`git rev-parse HEAD`), the working-tree state and its SHA-256. `npm pack` uses files from the working tree, so the commit alone does not describe uncommitted or untracked package contents; for a commit-based build, use a clean export of that commit and record the build environment and steps. Calculate the digest: `sha256sum apos-0.1.0-beta.3.tgz` on Linux or `Get-FileHash apos-0.1.0-beta.3.tgz -Algorithm SHA256` in PowerShell. Compare with a digest obtained through a trusted independent channel; a digest alone does not establish who built the file or that its contents match a source commit. `apos --version` reports the installed package version, which by itself does not identify the source commit.

For the proposed public beta release procedure and draft notes, see [the beta release guide](https://github.com/Kaiser1308/APOS/blob/main/docs/release-beta.md). That link follows `main` and may differ from this package.

Setup and catalog documentation links below open the current `main` branch on GitHub, which may differ from this installed build and requires network access.

For example, after `apos init`, start a new agent with: “You are the APOS Lead for this project. Read `AGENTS.md`, `.apos/skills/lead.md` and `.apos/skills/_core/execute.md`; then read the selected Goal’s `source.md` and `goal.md`, and its execution and package documents if present. Report missing context before acting, and leave Human decisions to the Human.” For another role, replace both `Lead` and `lead.md` with the assigned role and its matching file (`pm.md`, `tester.md`, `worker.md`, or `reviewer.md`); supply the Goal ID and applicable paths. This is a handoff prompt, not evidence that the agent read or followed it.

**Skills: two copies.** `skills/` in this repo is the stable copy and the default. A copy under development can be tried with `init --skills <dir>` or `APOS_SKILLS`. To bring one over:

```bash
npm run skills:check   -- /path/to/Custom-Skills   # report differences, change nothing
npm run skills:promote -- /path/to/Custom-Skills   # copy into skills/, then run the tests and commit
```

`APOS_DEV_SKILLS` can replace the path argument. `npm run skills:check` alone verifies that the bundled skills are intact. To inspect installed entrypoints, run `apos --repo /path/to/project skills-check` (optionally with `--skills <dir>`). This read-only comparison ignores CRLF/LF differences and reports missing, different, or unreadable paths. An unreadable entrypoint is preserved for manual inspection. A difference may be an old copy or a customization; APOS cannot determine which. Compare the reported file against its selected source, for example `diff -u skills/apos-lead/SKILL.md .agents/skills/apos-lead/SKILL.md`, and update it manually if desired. Re-running `init` installs missing entrypoints and reports differences while preserving existing files.

## Quick start

A Solo Goal from brief to close. `--repo` defaults to the current directory. The Human steps ask you to type the Goal id; add `--on-behalf "<why>"` where no terminal exists.

```bash
# 0. Once per project: draft the checks, commit them, probe them, and the Human approves them (see docs/setup.md)
apos setup draft && git add .apos/project.yaml && git commit -m "APOS setup"
apos setup probe --commit HEAD
apos setup approve --commit HEAD   # the Human; check what the probe printed first

# 1. Capture the brief, then draft the Goal from it (see the contract below)
apos goal create --file goal.json --source brief.md

# 2. Gate A: the Human approves the Goal and its budget (minutes from select to verified, red gates per package)
apos goal approve GOAL-001 --size M --max-minutes 240 --max-attempts 3

# 3. Gate B: choose what is worked next
apos goal select GOAL-001

# 4. The Lead proposes a plan, naming the commit the work starts from, and commits it. APOS checks the plan.
apos lead propose --file execution.json     # execution.json carries "baseCommit": "<git rev-parse HEAD>"
apos lead commit GOAL-001                   # a Goal pinned to a setup with tests.paths goes to "testing"

# 4b. A tester (another agent) commits acceptance tests, stubs that raise "not implemented", and .apos/goals/GOAL-001/tests.json.
apos tests submit GOAL-001 --commit <sha>   # exit 1 lists every problem; exit 0 locks the tests

# 5. Get the code written on a commit that contains baseCommit, then submit it. The gate runs inside the command.
apos package submit GOAL-001 WP-MAIN --commit <sha>      # exit 0 green (Goal verified), 1 red, 3 needs a Human / unverifiable
#    red: the failing checks are printed. Fix, commit, submit the new commit.

# 6. Watch from a browser, or wait for the next item that needs you
apos ui                                          # http://127.0.0.1:4343
apos inbox --wait --timeout 5m

# 7. Gate D: close the Goal on the commit that went green, optionally merging that exact commit
apos outcome close GOAL-001 --merge-to main
```

A minimal `execution.json` for a Solo plan:

```json
{
  "id": "EXEC-1", "version": 1, "goalId": "GOAL-001", "goalVersion": 1,
  "mode": "solo-direct",
  "approach": "Implement slugify: lowercase, strip punctuation, split on whitespace, join with dashes",
  "rationale": "Single cohesive module with no independent package seam",
  "baseCommit": "<full sha the work starts from>",
  "risks": [], "sharedPaths": [],
  "estimatedCost": { "wallMinutes": 15 },
  "acceptanceMapping": [{ "acceptanceId": "AC-1", "verification": "node --test" }],
  "verificationStrategy": "Run npm test"
}
```

`baseCommit` is required and must exist in the repo. Every gate compares against it and every submitted commit must contain it.

## The Goal contract

A Goal is a strictly validated JSON document (`src/domain/contracts.ts`). A minimal valid one:

```json
{
  "id": "GOAL-001", "version": 1,
  "outcome": "slugify returns URL-safe slugs",
  "source": {
    "path": "brief.md",
    "sha256": "<sha256 of brief.md>",
    "capturedAt": "2026-11-12T08:00:00Z",
    "origin": "human"
  },
  "requirements": [
    { "id": "R-1", "sourceSpan": "line 3", "text": "slugify lowercases, drops punctuation and joins words with dashes", "disposition": "acceptance" }
  ],
  "scope": ["slugify.js"],
  "exclusions": ["no new dependencies"],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "npm test passes",
      "requirementIds": ["R-1"],
      "examples": [{ "input": "Hello, World!", "expected": "hello-world" }],
      "boundaries": ["empty string returns empty string"],
      "prohibited": ["must not throw on non-ASCII characters"],
      "checkIds": ["CHK-1"]
    }
  ],
  "checks": [
    { "id": "CHK-1", "kind": "command", "command": "npm test", "expect": "pass" }
  ],
  "dependencies": [],
  "priority": 1
}
```

- `requirements[]` lists every requirement lifted from the source, with its span and `disposition: acceptance | excluded`. An excluded requirement must specify `exclusionReason` and `exclusion`: either `{ "kind": "deferred", "to": "GOAL-002" }` (planned for another Goal, which may be a sketch Goal with only `outcome` and `requirements` or not created yet) or `{ "kind": "out-of-scope" }` (dropped with Human approval at Gate A). To adopt a requirement from a different brief, add `"adopts": { "sourceSha256": "<original source sha256>", "requirementId": "R-2" }` to the new requirement. The reference identifies the original source and ID explicitly; matching IDs in unrelated briefs remain independent. The new requirement can accept, defer, or exclude it as out of scope. Existing Goals without `adopts` retain same-source matching. Run `apos plan [--source brief.md]` to see the multi-Goal plan and each requirement's coverage (`covered`, `planned`, `deferred`, `orphan`, `out-of-scope`).
- `acceptance[]` carries `requirementIds`, `checkIds`, and optionally `examples` (`{ "input": "<text>", "expected": "<text>" }[]` — objects, not strings), `boundaries` (`string[]`), `prohibited` (`string[]`), and `ambiguity` (`{ "status": "resolved", "decision": "<text>" } | { "status": "blocked", "question": "<text>" }`).
- `checks[]` are either `{ kind: "command", command, expect: "pass" | "no-new-failures", failurePattern?, runs, timeoutMs, env }` or `{ kind: "manual", procedure, expectedResult }`. `no-new-failures` needs a `failurePattern` (a regex that recognises a failing line); it runs base and delivery and fails only on failures that are new at delivery.

**Timeout diagnostics:** A timed-out command check is unverifiable. Its artifact preserves stdout and stderr received by APOS before termination, subject to the executor's output limit. Output a script redirects to its own files, buffers without flushing, or deletes on exit cannot be recovered from the captured streams. For long steps, print a short progress message to stdout before starting each step and flush output as needed; avoid printing secrets. Set `timeoutMs` on the check to suit its expected duration.

**Command check workspace contract:** Each execution gets a fresh detached worktree at the commit being checked, removed after the run. This applies separately to each check, each repetition, base and delivery runs, and any recheck. Uncommitted files and generated files from another run are not carried over. Make each command produce any uncommitted build artifacts it needs within that same command, for example:

```json
{ "id": "CHK-DRY", "kind": "command", "command": "npm run build && node dist/dry-run.js", "expect": "pass" }
```

The build and dry run share that command’s worktree; a separate build check cannot supply `dist/` to it. Manual checks use recorded human confirmations rather than executing a command in a worktree. Setup layer tools also run each invocation in a fresh worktree; built-in assurance checks include non-command checks and do not all use this execution path. See [setup workspaces and dependencies](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md#workspaces-and-dependencies) for dependency preparation and reports.

For inherited environment variables, safe configuration and diagnosing failed checks, see [gate check environment and diagnosis](gate-environment.md).

**Simplest: leave `source` out of `goal.json`.** `goal create` then fills `path`, `sha256`, `capturedAt` and `origin` from `--source`. If you write the `sha256` yourself, APOS hashes the text with CRLF turned into LF, so `Get-FileHash` or `shasum` of a CRLF file on Windows will not match; the error prints the digest APOS expects.

`goal create` snapshots the source with its sha256. **Approval refuses** an unmapped requirement, a `blocked` ambiguity, a missing appetite, and a source snapshot that no longer matches.

The **appetite** (`size`, `maxWallMinutes`, `maxAttempts`, `overrun`) is kept only by APOS. It never appears in Goal documents. There is no spend limit: APOS runs no agent, so it cannot measure spend (`--max-spend` is refused; logs that carry it still replay).

## Delivery flows

### Solo (default)

`lead commit` checks the plan: its source hash and Goal version, that there are no open questions, that `rationale` (or `splitRationale`) explains why Solo or Multi-WP, and that the estimate fits the budget. It then starts execution and gives the Goal one implicit package, **`WP-MAIN`**, that carries every acceptance criterion. Solo and Multi-WP share one path: packages.

`apos package submit <goalId> WP-MAIN --commit <sha> [--by <name>] [--json]`:

1. Refuses (and writes nothing) when the Goal is not executing, the package is unknown or already green, the commit does not exist, or the commit does not contain the plan's `baseCommit`.
2. Runs the gate: a fresh detached checkout of that commit, a tree-killing timeout, base and delivery failures compared. Logs are hashed in the controller home. Only one gate runs per project at a time.
3. Records `package-submitted` and `package-gate-recorded` **after** the gate finishes. A Ctrl-C or a timeout leaves the log untouched and the package submittable again.
4. **Green:** the package is `green`; for Solo the Goal becomes `verified` in the same command. **Red:** the attempt is counted; past `--max-attempts` the Goal is `blocked` and only the Human can go on. **`unverifiable`** (flaky, hung or unrunnable checks, a manual check waiting) leaves the package `needs-human` and no attempt is spent; after the Human acts (`gate confirm`), submit again.

The wall-clock budget runs from `goal select` to `verified`. Past it, `package submit` refuses: with `--overrun ask` the Goal is blocked and the Human decides (raise it with `goal appetite`), with `--overrun stop` the submission is refused and nothing is written. Ending the Goal stays the Human's call (`outcome stop`).

For a Goal pinned to a setup the gate adds up to three checks next to the Goal's own: `APOS-LOCKED` (only when the Goal has locked tests), `APOS-INVENTORY` (L1 of every part, plus the locked layers; the setup's `forbid` patterns on added lines) and `APOS-SCOPE` (only when the plan names `paths`), and then one check per layer of the submit stage (see [Layers by stage](#layers-by-stage)). With locked tests (see [Locked tests](#locked-tests)) the base of the package is the commit that locked them. A Goal pinned to no setup gets none of these.

A green gate also prints **warnings** (`needs attention: ...`) when the diff changes tests or oracles, shared paths or the files the checks run. They block nothing and also appear in `apos inbox` and the UI. See [Limits](#limits).

### Fixing a bug (`apos bug`)

A bug is one Goal of its own kind, `bugfix`, with one criterion proved by a red-green test. Two commands instead of five, then the ordinary flow:

```sh
apos bug open "Total is 0 with the code FREE0" --given "a cart of 40 and FREE0" --when "the total is computed" --then "the total is 40" --repro-hint src/orders.ts
apos bug approve GOAL-BUG-001            # the Human: gate A, the appetite (S, 60 min, 3 attempts) and gate B in one go
apos lead propose --bugfix --goal GOAL-BUG-001   # the Lead's Solo plan: the Tester reproduces, the Worker fixes
apos lead commit GOAL-BUG-001
apos tests submit GOAL-BUG-001 --commit <sha>    # the Tester's reproduction: red on the bug, locked
apos package submit GOAL-BUG-001 WP-MAIN --commit <sha>   # the fix: green
apos outcome close GOAL-BUG-001
```

`bug open` drafts the Goal `GOAL-BUG-<n>` (its own counter, apart from `GOAL-<n>`): the description and the three flags are its verbatim, hashed source, and the check it is delivered against comes from the approved setup (`--check "<command>"` only for a project with none; with a setup it is refused, so there is one source of truth). `--repro-hint` is where the bug shows: a hint for the Tester, and the module the reproduction may import. `bug approve` is a Human decision like `goal approve` (type the id back, or `--on-behalf "<why>"`), checks everything `goal approve` checks before it writes anything, and then writes the same three events as `goal approve`, `goal appetite` and `goal select`, each with the same confirmation, marked `via: bug approve`. The assurance table says so (`duyệt gộp bằng bug approve`).

Nothing about the gate is shortcut. Two rules are stricter for a bug, because its test must show the bug and not a stub: the Tester's commit may change tests and `tests.json` and nothing else (no code, stub or test infrastructure; so the test is red on the code as it is, the plan's base), and a reproduction that is already green is refused as "test không tái hiện lỗi". A bug that needs more than one criterion, a benchmark or a dependency is an ordinary Goal (a `bugfix` with two criteria is refused, also by `goal revise`). The assurance table ends the story with `lỗi được tái hiện bằng test <id>: đỏ trên <base>, xanh trên <delivery>`, or `lỗi chưa được tái hiện bằng test` while the evidence is not whole. `npm run demo:bug` runs it with vitest; see [docs/demo.md](demo.md).

### Production is on fire (`apos hotfix`)

When production is burning the Human cannot wait for a gate. APOS does not merge anything and does not stand in the way: the Human merges the fix, and tells APOS, which then makes sure the evidence arrives. Two things follow, and neither holds the merge up:

```sh
apos hotfix "Total is 0 with the code FREE0" --commit <sha> --given "a cart of 40 and FREE0" --when "the total is computed" --then "the total is 40"
#   the Human: records the hotfix, runs L0 and L1 on the commit (recorded, never a gate), opens and approves the bugfix Goal
apos hotfix list                       # every hotfix: có bằng chứng | đang chờ | quá hạn | bỏ dở, its deadline, its Goal
apos lead propose --bugfix --goal GOAL-BUG-001   # base = the commit before the hotfix; paths = the files the hotfix changed
apos lead commit GOAL-BUG-001
apos tests submit GOAL-BUG-001 --commit <sha>    # the Tester's test on the commit BEFORE the hotfix: red, locked
apos package submit GOAL-BUG-001 WP-MAIN --commit <sha>   # the tests commit with the hotfix merged in: green
apos outcome close GOAL-BUG-001
```

`hotfix` is a Human command (type the short sha back, or `--on-behalf "<why>"`; an agent with no terminal is refused and nothing is written). It writes `hotfix-accepted` on the Goal it opens, `GOAL-BUG-<n>` of kind `bugfix`, linked to the hotfix (`hotfixOf`: the commit, the commit before it, the deadline). Everything that reads state (the inbox, the table, `hotfix list`) treats the commit as accepted in an emergency and without evidence yet. `--due` is the time allowed for the evidence (`90m`, `24h`, `2d`; a bare number is refused; default `24h`); the absolute deadline is printed. A hotfix commit that is a merge commit, or has no parent, needs `--before <sha>` (an older commit of the hotfix): the commit where the bug must be reproduced. Without `--given/--when/--then` the Goal waits as a sketch: the PM revises it with its one criterion (keeping its `hotfixOf`: a revision cannot drop or change it), then the Human runs `bug approve`. With them, one confirmation covers the hotfix, the approval and the selection (`duyệt gộp bằng hotfix`).

The evidence is the bugfix evidence with the hotfix as the "after": the Tester adds tests only, on the commit before the hotfix, and the test must be red there (green is "test không tái hiện lỗi"); the delivery must **contain the hotfix commit** (`APOS-HOTFIX`, red otherwise: a fix of someone else's is not evidence about the code in production), and may change only the files the hotfix changed. The delivery is therefore a merge of the Tester's commit and the hotfix.

What the Human sees: a hotfix past its deadline is a red line of `apos inbox` (`hotfix <sha> quá hạn <deadline>, chưa có bằng chứng`; the deadline is absolute, so the line does not change as time passes); one that waits is an ordinary line; and while any hotfix has no evidence, `apos inbox` and the top of `apos goal show` of every Goal say `hotfix chưa có bằng chứng: n`. Closing the Goal clears its lines. **Stopping it does not**: that hotfix stays without evidence for good (`bỏ dở`), counted, and the table says so. If L0 or L1 was red on the hotfix commit the inbox adds `hotfix đỏ ở L1`. The table of the hotfix Goal says `hotfix <sha> chấp nhận khẩn cấp bởi <by> lúc <time>; lỗi được tái hiện bằng test <id>: đỏ trên <before>, xanh trên <hotfix> (bản giao <delivery> chứa hotfix)`, or `chưa có bằng chứng, hạn <deadline>`. For a test or a demo, `APOS_NOW=<ISO date>` sets the time deadlines are read at (only `hotfix`, `hotfix list`, `inbox` and `goal show` look at it). Every command that reads it prints `APOS_NOW=<…>: đồng hồ bị ghi đè, chỉ dùng cho test/demo` on stderr, and `hotfix` writes it into `hotfix-accepted` as `clockOverride`: the table of that Goal then adds `(hạn tính theo đồng hồ ghi đè)`. `npm run demo:hotfix` runs it with vitest; see [docs/demo.md](demo.md).

### Upgrading a dependency or patching a finding (`apos maintenance`)

A dependency upgrade or a security patch adds no behaviour, so there is no criterion to write. It is a Goal of its own kind, `maintenance`, and the evidence is the base itself: the gate runs the same layers on the base and on the delivery and accepts what does not get worse. Two commands, then the ordinary flow without a Tester:

```sh
apos maintenance open "Upgrade fmt to a version without CVE-FMT-1" --security CVE-FMT-1 --paths CHANGELOG.md
apos maintenance approve GOAL-MAINT-001   # the Human: gate A, the appetite (S, 60 min, 3 attempts) and gate B in one go
apos lead propose --maintenance --goal GOAL-MAINT-001   # Solo, one package; paths = manifests + --paths
apos lead commit GOAL-MAINT-001
apos package submit GOAL-MAINT-001 WP-MAIN --commit <sha>   # the upgrade: green only if nothing got worse
apos outcome close GOAL-MAINT-001
```

`maintenance open` drafts `GOAL-MAINT-<n>` (its own counter). The description and the flags are its hashed source. The base is scanned once, when the Goal is opened (each scan twice: two runs that disagree prove nothing), and the findings are kept in the Goal, so a later submit does not scan the base again. `maintenance approve` is the same one-go Human decision as `bug approve` (same code), marked `via: maintenance approve`.

What the gate holds a maintenance Goal to, at `package submit` (and again at the close stage):

1. **No new failure.** L1, L2 and L3 of every part the change touches, and the scan of L5 if the setup has one, run on the plan's base and on the delivery (a test layer at least twice on each). A test that is red on the base and red after is *not* new, and the table counts it (`lỗi có sẵn trên base: n`); a test green on the base and red after is red, and named. Runs that differ are `unverifiable`.
2. **No new finding.** Findings are compared by a stable fingerprint, not by line: the SARIF `partialFingerprints` when the tool writes them, else the rule, the path and a hash of the message. A new finding at the blocking level (`failOn`, default `error`) is red; below it, only counted (`finding mới 0 (dưới mức chặn: n)`).
3. **A named finding is gone.** `--security <finding>` takes a fingerprint or a `ruleId` that exactly one finding of the base has. A finding the base does not show is refused at `open` and at `approve` (`không tái hiện được finding trên base`), and so is a setup with no scan tool. On the delivery the finding must be absent: `APOS-SECURITY`.
4. **Only manifests, lockfiles and `--paths` change.** The globs of the manifests come from the catalog (`manifests`, copied to the setup part at `draft`); any other changed file is red and named. A manifest that the setup lists as sensitive (`needsHuman`) still waits for a decision, which an agent may give (`exception approve --by agent:<name>`); the table lists it.

The table says it: `Bảo trì: chỉ chạm manifest/lockfile (+ paths); lỗi có sẵn trên base: n; lỗi mới: 0`, `Quét: finding mới 0 (dưới mức chặn: n)` (or `Quét: setup không có công cụ`), and for a security Goal `Vá bảo mật: finding <ruleId> (<fingerprint>) có trên <base>, không còn trên <commit>`.

**Dependabot and other pull requests.** `apos maintenance open --from-pr 12 [--remote origin]` fetches `pull/12/head` with plain git (no `gh`, no network beyond that fetch), keeps it under `refs/apos/pr/12`, records the number and the sha in the Goal, and takes the description from the title of the first commit when none is given. `apos package submit <goal> WP-MAIN --from-pr` gates exactly that sha: if the remote moved the pull request since, it says so and asks for `--commit <sha>`. A pull request that does not contain the plan's base commit is refused, as any commit is (`rebase the change onto it`); plan on the pull request's own base with `apos lead propose --maintenance --goal <id> --base <sha>` if that is what you mean. The table's `Nguồn` line says `từ PR #12 <sha>`.

`npm run demo:maint` runs the story on `examples/ts-maint` (no network: the dependency is a folder in `vendor/`); see [docs/demo.md](demo.md).

### Removing a feature (a `removed` criterion)

Taking a feature out is an ordinary Goal whose criterion says "the feature is gone", and whose approval carries the list of old tests that go with it. Nothing else may disappear:

```json
{
  "id": "AC-1",
  "text": "Coupons are gone: total() takes no coupon and the cart has no apply_coupon",
  "requirementIds": ["R-1"],
  "checkIds": ["CHK-1"],
  "proof": "removed",
  "removesTests": [
    "app.L1::tests.test_coupons::test_ten_percent_coupon_takes_off_a_tenth",
    "app.L1::tests.test_coupons::test_an_unknown_coupon_is_refused"
  ]
}
```

A `removesTests` entry is `<part>.<layer>::<test id as the layer's report gives it>`, or `<part>.<layer>::<file>` for every test of that file (for pytest `tests.test_coupons`, the classname; for vitest the file path). A repeated id (`#2`) and a parametrized one (`name[...]`) belong to their test. The list is the **Goal's**, not the plan's: the Human approves it, so the Lead cannot add a test to it. The proof has two halves:

1. **A test of absence.** The Tester writes a test that is red on the code as it is because the feature is there, and green once it is gone: it calls the public entry and asserts the absence (the route answers 404, the command says it does not exist, the argument is refused, the attribute is not on a module that imports fine). It is locked by `tests submit` like any red-green test, with two more rules. It must fail on an **assertion**: a test that errors, or that raises an exception that is not an assertion (an `ImportError` of the code that is going away, an `AttributeError`, a `TypeError`, "not implemented"; pytest reports an exception raised in a test body as a failure, so APOS reads the first line of the message, roughly) proves nothing about the feature, and is refused. And in a Goal whose test-proved criteria are all `removed`, the Tester changes tests and `tests.json` and nothing else (no stub, no code), so the test is red on the code as it is.
2. **The old tests go, exactly.** `goal approve` runs the declared layers on the repo as it is, prints the tests that will be removed (so the Human sees them before confirming) and refuses an entry no test matches. At every gate (submit, integrate, close) the inventory then allows the loss of the declared tests and of no other: a test that vanished and was not declared is red and named (locked or not); a declared test the delivery still runs (or skips) is red (`declared removed but still there`); an entry that matches nothing on the base is red. Only a Goal with a `removed` criterion may lose tests: every other Goal keeps the old rule. A Multi-WP Goal's package answers for the entries of its own criterion (and of the green packages it builds on, whose removals its delivery contains); the integration commit and the close stage for all of them. The plan's `paths` must include the files of the old tests, or the scope check is red.

The declared tests may be the locked tests of another Goal, a characterize Goal's included: the Human approved the list. The table says whose (`xoá đúng 2 test đã khai (1 test đã khoá của GOAL-003)`), and a later `refactor` no longer requires them (it holds the file as the removal Goal left it). The table's line is `Xoá tính năng: AC-1: test <id> đỏ trên <lock commit>, xanh trên <commit>; xoá đúng n test đã khai (k test đã khoá của GOAL-…)`. `npm run demo:remove` runs the story on `examples/py-remove` with pytest; see [docs/demo.md](demo.md).

### An old repo with few tests

A repo with no tests (or few) does not need tests first; it needs an honest label and a way to get a safety net before anything is restructured. Three steps, each a Goal or a decision with its own rule:

1. **Approve the setup as low assurance.** `apos setup probe` reads a test layer whose tool says "no tests" (pytest exit 5, vitest "No test files found", declared in the catalog) as `no-tests` and not as a failure. `apos setup approve --commit <sha>` is refused until the Human adds `--baseline-missing`; the approval then carries `assurance: baseline-missing`, and every Goal on that setup opens its assurance table with `BẢO ĐẢM THẤP: repo chưa có test nền (app.L1, app.L2)`. The label adds a warning and removes no check (a layer with no tests is still red at the gate: keep only the layers that have tests in the setup, as `examples/py-legacy` does). It goes only when a new setup version is approved on a probe that finds tests ([docs/setup.md](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md)).
2. **Capture the behaviour: a `characterize` Goal.** It writes down what the code does *today*, odd behaviour included. `apos goal create --file goal.json --source brief.md --kind characterize --covers <glob>` (or `"kind": "characterize", "covers": [...]` in the file): `covers` is the code it captures, and the Human approves it with the Goal at `goal approve`. Every criterion is `stays-green` (another proof is refused at creation). The Tester's commit may change tests and `tests.json` and nothing else, **in any commit of the Goal** (code changed in one commit and put back in the next is refused too), and a test that is red on the code as it is is refused: `chụp hành vi phải xanh trên code như hiện tại`. A behaviour that looks like a defect is written down as it is, with a note in the criterion; the defect is a separate `apos bug` later. There is no code to write: `apos lead propose --characterize --goal <id>` writes the Solo plan (the package may change test files only), and once `tests submit` has locked the tests the Lead submits that same commit (`apos package submit <id> WP-MAIN --commit <lock commit>`); the gate, the close-stage layers and `outcome close` are the usual ones.
3. **Refactor only what is captured: a `refactor` Goal.** `"kind": "refactor", "paths": [...]` (or `--kind refactor --paths <glob>`). `goal approve` refuses, naming the files, when a file that `paths` matches in the repo today is not matched by the `covers` of a **closed** characterize Goal (a glob that matches no file is refused too: a typo is not "nothing to cover"); `lead commit` checks the same on the plan's base commit, that the base contains the commits that locked the tests, and that the plan's `paths` stay inside the Goal's. The tests those Goals locked become required evidence: the gate (at `package submit`, and again at the close stage) runs them as the check `APOS-CHARACTERIZED`: each must be green on the base (the behaviour was captured as it was), still be there byte for byte and green on the delivery. A refactor that turns one red, edits it or deletes it is red, like any locked test. Its scope is the Goal's `paths` whatever the plan says: `APOS-REFACTOR-SCOPE` is red for a changed file outside them (`lead commit` also refuses a plan whose `paths`, `stubPaths` or a package's reach past them), and a characterize Goal's package gets `APOS-CHARACTERIZE` (every commit since the lock changed tests only). A refactor needs no criterion of its own (if it has any they are `stays-green`); the inventory check and the `mutation` flag work as for any Goal. Its assurance table says `giữ nguyên hành vi: <n> test chụp từ <GOAL-…>, xanh trước trên <base>, xanh sau trên <commit>`.

`npm run demo:legacy` runs the whole story on `examples/py-legacy` with pytest; see [docs/demo.md](demo.md).

### Multi-WP

Chosen by the Lead when one session is too small. `lead propose` then `package add --file <json> --reason <text>` for each package (at least two, acyclic, versioned interfaces `name@vN`, acceptance with the `checkIds` its gate runs), then `lead commit`. APOS notifies the Human.

Before `lead commit`, correct a package with `package revise <goalId> --file <json> --reason <text>` (increase its version), or remove it with `package remove <goalId> <WP-ID> --reason <text>`. Draft edits may temporarily leave an incomplete graph or change acceptance coverage; `lead commit` checks the complete plan. After commit, acceptance mappings remain locked and changes to the active graph must validate immediately.

- Each package is submitted with `package submit <goalId> <WP-ID> --commit <sha>`. A package with dependencies is submitted only after they are green, on a commit that contains theirs.
- When every package is green: build one integration commit that has every package commit as an ancestor, run `apos integration gate <goalId> --commit <sha> --reason <text>` (it runs the layers of the **integrate** stage on that commit: L1, L2 and L3 by default, so a broken integration test is red and named; it also runs the package checks on that commit: `APOS-LOCKED` (no locked test edited or deleted, all passing), `APOS-INFRA`, `APOS-INVENTORY`, and `APOS-SCOPE` against the union of the green packages' `paths` plus the plan's own `paths` for integration files, naming any file outside; for a refactor, `APOS-CHARACTERIZED` too), and when it is green `apos integration complete <goalId> --commit <sha> [--conflict-resolution <text>]`. That verifies the Goal. A review is not required.
- `package revise` / `add` / `remove` change the plan; a revised package and everything built on it goes back to `pending`.

  Active revisions must retain the package's existing `checkIds` set. The Lead may add known Goal checks or move them between local criteria, and may still change paths, interfaces and dependencies with a reason and a newer version. Dropping a check or transferring it out is refused even if another green package runs it; retain the checks and re-gate, or escalate a contract impediment. Draft plans remain editable. See [package check coverage policy and recovery](design/package-check-coverage.md).

### Closing

`outcome close` needs the Goal `verified` **and** its verified commit to be the commit of the last green gate (the `WP-MAIN` gate for Solo, the integration gate for Multi-WP). A different commit, a red or missing gate: refused, `--on-behalf` included. For a Goal pinned to a setup, `outcome close` first runs the layers of the **close** stage on the verified commit (L0 to L5 by default, plus the benchmark and scan criteria) and closes only when they are green, or when every layer that is not green was cut by an approved `floor-reduced` exception. A verified commit that cannot pass cannot be fixed in place: without a test lock, `outcome revise` sends the Goal back; with a lock or pending test revision it is refused until a safe revision workflow exists, so retain the lock and escalate. `--merge-to <branch>` authorizes one merge of exactly that commit and reruns the gate on the merge; if that gate is red the Goal stays `verified`.

If close is interrupted, inspect the recorded state before retrying. With no merge authorization recorded, retry with `--merge-to <branch>` if a merge is still wanted. With authorization but no recorded merge, inspect Git and the authorized target branch first: the Git merge may already have happened, or the branch may have moved; then retry with the same `--merge-to <branch>` only when the current target is appropriate. A plain close is refused in that state. Once the merge is recorded, retry plain `outcome close <id>` without `--merge-to` to rerun the post-merge gate; a red or unverifiable gate keeps the Goal open.

## Locked tests

For a Goal pinned to a setup whose parts say where their tests are (`tests.paths`, copied from the catalogue at draft time) and that has at least one criterion proved by a test, `lead commit` puts the Goal in **`testing`** instead of `executing`. A Goal without such a setup skips this stage and runs as in phases 1 and 2; `apos goal show <id>` then says `không có khoá test`.

1. **The tester** (an agent that does not write the code) commits, on top of the plan's `baseCommit`, tests for every criterion that needs one, empty **stubs** for the public entries (the plan's `stubPaths`) that raise "not implemented", and `.apos/goals/<id>/tests.json` (`[{acceptanceId, part, layer: L2|L3|L4, testIds}]`, ids as the layer's report gives them). A criterion has a `proof`: `red-green` (default), `stays-green` (refactors) or `manual`; optional `given`, `when`, `then` describe it.
2. **`apos tests submit <goalId> --commit <sha>`** runs the layers of the mapped tests at that commit, twice, and checks in order, reporting every problem: the commit contains the plan base; the diff touches only test files, declared stubs and `tests.json`; every criterion that needs a test has one; every mapped test is in the report; a `red-green` test **fails** (or errors with the stack's "not implemented" pattern) and does not match the stack's load-error patterns (a test that is already green, or red because it never loaded, is refused and named); a `stays-green` test passes; two runs agree. If everything holds it records `tests-locked` (commit, sha256 of every test file, a count of assertions per file, the map). If not, nothing is written.
3. **Packages** are now gated on top of the locked commit (a commit that does not contain it is refused with "rebase onto it"), and the gate adds: **`APOS-LOCKED`** (no locked file differs by a byte, deleted included, and the package's mapped tests pass on a full run of their layer), **`APOS-INVENTORY`** (every test that ran at the base, L1 included, is still there and not skipped; no `forbid` pattern in an added line) and **`APOS-SCOPE`** (no file changed outside the package's `paths` and stubs; a file that matches the setup's `needsHuman` makes the package **`needs-human`**, exit 3, instead of red).
4. **Test infrastructure.** `tests.infra` in the setup lists files such as `conftest.py` or `vitest.config.*`; `tests submit` hashes them, and a package that changes, adds or deletes one gets `needs-human` (`APOS-INFRA`, `hạ tầng test bị sửa: <path>`), because such a file can turn a locked red test green without touching it. Approve with `--kind tests-infra`.
5. **Exceptions.** `apos exception approve <goalId> --kind needs-human|tests-infra|tests-weakened --ref <package|commit> --reason <text> (--by agent:<name> | --human)`. An agent may approve on the Human's behalf (logged as `agent:<name>`); `--human` needs a terminal or `--on-behalf`. A `needs-human` exception for a package and commit makes the same commit green on submit without running the gate again; it waits in `apos inbox` until then. `floor-reduced` cuts one floor layer (see [Layers by stage](#layers-by-stage)): `--ref <package>:<stage>:<layer>` (`<goalId>:<stage>:<layer>` at integrate and close); it counts for every gate that runs after it is recorded. `review-overridden` waives one review block (`--ref <package>:<review commit>`, see [Reviews](#reviews)).
6. **Changing locked tests.** `apos tests revise <goalId> --commit <sha> --reason <text>`: the commit contains the locked one and is checked like a submission (so it is red again on the old code). It must keep every locked test id (a rename is a deletion), at least as many tests for each criterion and at least as many assertions in each file. A test revision or Solo HOW activation refuses added, changed or deleted test infrastructure; a historical lock without a recorded infrastructure baseline is also refused until a safe recovery workflow exists. Package-gate `tests-infra` approvals do not authorize changing this baseline. If it does, it re-locks (`revisionOf`) and every package goes back to `pending`. If it does not, it waits as `tests-revision-pending` until a `tests-weakened` exception names the commit; then the same command locks it.

   Once tests are locked or a test revision is pending, APOS refuses a new execution proposal to preserve that protection. For Multi-WP, use `package revise` for a package scope or interface change. An executing Solo Goal can change its HOW, including paths and entries, through `lead preview-how`, `lead stage-how` and `lead activate-how`: activation rechecks the candidate and atomically replaces the plan and test lock against the Goal history. A weaker candidate requires a `tests-weakened` approval naming that candidate; activation invalidates prior package evidence and requires a new gate. Use `lead show-how` to inspect a staged candidate and `lead discard-how` to discard it.

   APOS also refuses `goal revise` and `outcome revise` while a lock or test revision is pending, including changes to WHAT. To reopen a verified Solo Goal with locked tests, the Human may use `apos outcome reopen <id>`: this preserves the Goal, test lock, budget and review obligations, clears the prior delivery evidence, and requires a fresh package gate. A pending test revision or HOW candidate, merge authorization or recorded merge prevents reopening; resolve those states separately. The Human confirmation uses the same terminal or `--on-behalf` convention as other outcome decisions, and the Goal history must remain unchanged during confirmation. A close decision is checked against the confirmed execution, its gates and the latest Goal history when it is recorded; a concurrent reopen requires a new decision even if the same commit is verified again. Historical events replay as recorded. `--on-behalf` records a claimed authorization; it cannot verify that the Human actually gave it. The wider design and remaining work are described in [Solo HOW revision](design/solo-how-revision.md).

`apos tests show <goalId>` prints the locked commit, tests per layer and which tests prove which criterion.

7. **Tests go through the declared entries.** For a stack whose catalogue has an `entryRule` (Python and TypeScript), `tests submit` and `tests revise` refuse an acceptance (L2) test that imports an internal module of the repo that is not a declared stub or part of the tests, naming the file and line. A stack with no rule is not checked and the assurance table says "chưa kiểm". Libraries and the standard library are never judged.

### Historical lock byte integrity

Locks from earlier Goals protect their recorded test files and test infrastructure whenever the lock commit is an ancestor of the candidate, regardless of the origin Goal's status or the later Goal's setup. Within one Goal's `revisionOf` lineage the latest ancestor revision applies. Different Goals can protect the same path; conflicting hashes fail closed until the Human authorizes each conflicting origin lock for the same candidate. Setup manifest and lockfile paths are excluded. The check reads committed bytes, runs at test submission and revision, HOW activation, package and integration gates, close and the actual post-merge commit, and starts no inherited test tools.

Use `apos tests audit-history [--commit <sha>] [--json]` to report drift without writing to the journal. It defaults to HEAD; exit 0 is clean, 1 is drift or conflict, and 3 means a shallow history cannot decide: fetch the full history. Missing lock objects in a complete repository are reported as unreachable. Restore the protected bytes or ask the Human for the exact replacement or deletion:

A package submit refused during the shallow-history preflight does not record a gate result or use an authorization; fetch the full history and submit again.

```sh
apos tests authorize-history GOAL-2 --origin-goal GOAL-1 --lock <full-lock-sha> --path <path> --old <sha256> --new <sha256-or-none> --commit <full-candidate-sha> --reason "<why>" --on-behalf "<where the Human agreed>"
```

The authorization binds the consumer Goal and version, origin lock, path, hashes and exact commit. The Human confirms in a terminal or gives `--on-behalf`; this flag records a claim of approval, not authentication. A green gate using the authorization carries the new bytes to descendants; an unused authorization is void after the consumer is revised or stopped. A `tests-weakened` exception does not replace it. Inspect recorded authorizations with `goal show --json`.

Use `--new none` only when retiring a path permanently in that lineage. Its protected value becomes `none`, and the current command requires a SHA-256 for `--old`, so it cannot authorize restoring that same path on a descendant. Use a new path if the file is needed again.

This is byte integrity, not assurance that inherited tests execute or report the same IDs. It cannot detect runtime-generated test names or skips, external test selection, environment or runner changes, runner exclusions, or new and unlisted configuration files. An external squash or rebase merge drops the ancestry that carries protection; use merge commits when this guarantee is needed. Testers should add new test files instead of editing locked ones, and put acceptance oracles in the locked acceptance layer. Older APOS builds do not enforce historical byte integrity and cannot safely write Goals containing events they do not understand; use an updated build.

**Counting assertions is rough.** It counts lines that match a regular expression of the stack (`assertPatterns`), so a test can be weakened without the count falling, or the count can fall for a harmless reason. It is a tripwire, not a proof; mutation testing is the second net (see [Mutation](#mutation)).

## Project setup

A project can carry a YAML setup (`.apos/project.yaml`, schema version 2): the tools the gate may run, per part of the repo and per layer, with a strict floor. Existing JSON setup files remain readable. The Lead drafts it from the YAML tool catalogue (`catalog/`: Python, Java with Gradle or Maven, TypeScript), APOS probes every command in clean worktrees, the Human approves it, and each Goal pins the approved version when it is approved. Tools report in one of four standard formats (JUnit XML, SARIF, a metric, APOS JSON) or by exit code alone. See [docs/setup.md](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md) and [docs/catalog.md](https://github.com/Kaiser1308/APOS/blob/main/docs/catalog.md). A repo without a setup still works: guarantees that depend on a setup are off.

## Layers by stage

A Goal pinned to a setup is gated by layers (spec 6.2), not only by its own checks. What runs at each stage is one pure function, `planLayers`, of the pinned setup, the package, the Goal and the files changed; the plan is recorded with the gate.

| Stage | When | Floor (default) |
| --- | --- | --- |
| `submit` | `package submit`, on the parts with a changed file | L0, L1, L2 |
| `integrate` | `integration gate` and `complete`, Multi-WP, every part and `system` | L1, L2, L3 |
| `close` | `outcome close`, on the verified commit | L0, L1, L2, L3, L4, L5 |

A layer is what the setup's tools say it is. L6 is a manual check, not a tool. On top of the floor, a layer runs because:

- **the Lead added it** for a package (`layers: { submit: ["L3"] }` in the proposal or the package). The setup must have it for the package's parts or for `system`, or `lead commit` refuses and names the layer. The Lead can only add;
- **a trigger fired** (a changed file matches the setup's glob, or the Goal has the flag): `src/ui/**` pulls e2e into `submit`;
- **a criterion names the tool** (`proof: benchmark` or `scan`): the tool runs at `close`, and earlier if the Lead adds its layer.

Dropping a floor layer needs `apos exception approve --kind floor-reduced`. An agent may approve it; the table shows who. A trigger, the Lead or a criterion that also names the layer still runs it.

Each tool becomes one check, `<part>.<layer>.<tool>`, read by its format: `junit` and `apos-json` are green when no test fails that did not fail at the base and every **locked** test passes; `exit` is green on exit 0; `sarif` is red from `failOn` (default `error`) up and the lower findings are counted on the table; `metric` is judged against thresholds. A layer in which no test ran is `unverifiable` and named, never green. `runs` (setup, per tool: default 1 for tests, 3 for a metric) repeats the run: results that disagree are `unverifiable`, never the best of them.

### Non-functional criteria

An acceptance criterion may have `proof: "benchmark"` with `benchmark: { tool: "<part>.<layer>.<id>", metric: "p95_ms", op: "<", value: 200 }` or `proof: "scan"` with `scan: { tool: "...", failOn: "warning" }`. The threshold is the **Goal's**, so the Human approved it; the setup's own threshold can only add to it, never loosen it. Such a criterion needs no Goal check and no locked test; `goal approve` refuses a tool the pinned setup does not have or has with the wrong format.

## The assurance table

`apos goal show <id>`, the Overview tab of `apos ui` and `.apos/goals/<id>/assurance.md` (committed with the Goal record at each milestone) show what the Goal's guarantees rest on, derived from the log:

```
GOAL-001  setup v1  (app: python)
  Tiêu chí           3   máy chứng minh 3 · anh xác nhận tay 0
  Test đã khoá       L2 1
  Kiểm kê / phạm vi  bật
  Lớp khâu submit    WP-MAIN: L1 pytest ✓ · L2 pytest-acceptance bớt · L3 pytest-integration (Lead thêm) ✓ ...
  Lớp khâu đóng      L1 pytest ✓ · L2 pytest-acceptance ✓ · ... · L5 bench (tiêu chí) ✓ (p95_ms 150)
  Ngoại lệ           floor-reduced WP-MAIN:submit:L2 (agent:lead): ...
  Agent duyệt thay   1 chỗ: floor-reduced WP-MAIN:submit:L2 (agent:lead)
  Tắt / chưa kiểm    L0 không chạy ở khâu submit: setup không có công cụ cho lớp này
  Giới hạn           xác nhận Human chỉ chống duyệt nhầm, chưa phải ranh giới bảo mật; --by agent:<x> là tự khai; APOS chứng minh code đạt tiêu chí đã duyệt, không chứng minh tiêu chí hay bộ test là đủ (README.md, mục "What the evidence does not prove")
```

A Goal on a setup approved with no baseline opens with a first line, `BẢO ĐẢM THẤP: repo chưa có test nền (app.L1, app.L2)`. A hotfix Goal adds `Hotfix` (who let the commit through, the test red before and green with it, or `chưa có bằng chứng, hạn …`) and `Gate trên hotfix` (L0 and L1 on the hotfix commit, recorded only). A characterize Goal adds `Chụp hành vi` (the code it captures, the tests locked), and a refactor adds `Giữ hành vi` (`giữ nguyên hành vi: <n> test chụp từ <GOAL-…>, xanh trước trên <base>, xanh sau trên <commit>`, or that it is not proved yet).

The last line, `Giới hạn`, is the same on every table: what the evidence above does not prove ([What the evidence does not prove](#what-the-evidence-does-not-prove)).

It says what the machine proved, what you confirm by hand, which layers were cut and by whom (`human`, `on-behalf:<where>`, `agent:<name>`), tools whose only evidence is an exit code, and what is off (a flag-gated tool, a floor layer with no tool, the entry check for a stack with no rule, no setup at all).

## Web UI

`apos ui [--port 4343]` serves a **read-only** web view of one project on `127.0.0.1`. It never writes controller state.

- **Needs you:** gate A and B waiting, blocked Goals, notices (including gate warnings), and verified Goals awaiting an outcome. The list matches `apos inbox`.
- **Goals by who holds them:** Human, Lead, Done. A Goal from an older APOS is labelled **"chỉ đọc – APOS cũ"** (read-only, old APOS).
- **Per Goal:** the story (what the Human gave, what the Lead decided and why), lifecycle, the package graph, gate results with their logs and warnings, findings, reviews, budget use, and the full event timeline.
- There is no login. It binds to loopback, checks the `Host` header, accepts only GET and HEAD, and resolves requests by id rather than path, but anything running as your OS user can read it. A torn final line in a log is ignored; a Goal whose hash chain is broken is flagged while the others still show.

Design: [`docs/design/apos-ui.md`](design/apos-ui.md).

## Configuration and state

Controller state lives **outside the repo**, in `~/.apos/projects/<repo>-<hash>/`:

| Path | Contents |
| --- | --- |
| `events/<GOAL>.jsonl` | Append-only, fsync'd, hash-chained event log. The source of truth. |
| `state.sqlite` | An index, rebuildable from the log. |
| `sources/<GOAL>/v<n>.md` | Verbatim source snapshots. |
| `artifacts/` | Gate logs. |

The repo gets readable Goal documents (`.apos/goals/<id>/`) committed only at milestones: Goal approved, plan accepted, verified, merged, outcome. Events committed into the repo by anyone else are ignored. `apos migrate` imports APOS v1 histories that still fit the contract.

| Environment variable | Effect |
| --- | --- |
| `APOS_HOME` | Move the controller home. |
| `APOS_SKILLS` / `APOS_DEV_SKILLS` | Skills source for `init` / for `skills:check` and `skills:promote`. |
| `APOS_ARTIFACTS` | Move the gate-log folder. |

### Controller state recovery

APOS now identifies a repo by its real filesystem path, so different case-sensitive paths get different homes and a symlink normally resolves to the same home as its target. It does not move old state automatically. If APOS detects a possible old home, it stops and prints that path and the new destination; it cannot determine whether the old home contains one repo's history or mixed history from case-colliding repos.

Stop all APOS processes, including older versions, and back up every relevant controller home before investigating. Inspect the event logs, source snapshots and setup history and establish their ownership independently. If ownership is uncertain or histories are mixed, preserve the originals and resolve them manually; do not assign the entire directory to either repo. If you have verified a complete backup belongs to this repo and the printed destination does not already exist, move the old home out of `projects` to a safe backup location and copy the verified backup to the printed destination. Never overwrite or merge an existing destination; investigate it separately. Restart APOS only after checking the restored files.

APOS checks old homes derived from the path supplied and its current real path. Old homes created through other symlink names, renamed or moved paths, or aliases that no longer exist cannot be discovered reliably; inspect any such paths and backups yourself before starting a new history. Concurrent old versions can still write the old location, so they must remain stopped during recovery. Filesystems and path aliases differ by platform; the Windows case-insensitive and junction behavior is covered by CI where available, but unusual network filesystems or changes to symlinks during use are not guaranteed.

### Mixed APOS versions

An event log written by a newer APOS can contain event types an older build does not know. A build with this check neither shows nor changes a Goal whose log holds such an event, because the state it could rebuild may be stale (the newer build may have reopened it, for example): `goal show` refuses it, `goal list` shows it as `unreadable` (and `--json` refuses rather than return a partial list), the UI shows it as unreadable, the inbox names it as not shown, and the check runs again just before a Git merge. Commands that need every Goal (approval, planning, gates, new bug, hotfix and maintenance Goals) are refused until APOS is upgraded; reading and writing other Goals one at a time still works. It cannot protect against older builds: builds from before the check ignore unknown events on replay and keep writing from incomplete state, and some even older builds fail to rebuild the index. Older builds can also fail to replay a newer log outright, for example after a closed or stopped Goal, and then cannot open the project at all.

The merge check is not atomic with the merge: another process can add an event after the check and before the merge is recorded, leaving the target branch merged while the journal refuses to record it. Only a build that knows that event can record the merge afterwards.

Before any APOS version that writes a new event type is used on a project, stop every APOS process for that project on every machine, rebuild and relink each installation (`npm run build && npm link`), and only then resume. Git operations outside APOS and direct edits to the controller files are not covered.

**Which build is running.** `npm run build` (and `npm pack`) records the commit it built and when in `dist/build-info.json`, and `apos --version` prints it, for example `0.1.0-beta.3 (commit 5f0551eb3d08, built 2026-12-08T12:41:23Z)`. When the build runs from a Git checkout whose HEAD has moved past that commit with changes to what the build is made from (`src/`, the package files, `tsconfig*.json`, `skills/`, `catalog/`; a `git pull` or merge without a rebuild), every command warns, and every command that would write an event refuses with `Rebuild first`; reading still works. A commit that changes none of those (docs, or the `.apos/` milestone commits APOS makes when it manages the checkout it was built from) leaves the build current. The check reads Git's files in the checkout the bin lives in, never the project's, so an installed package (no `.git` next to its `dist/`) is never flagged; it starts `git diff` only once HEAD has moved. Uncommitted edits to `src/` are not detected, and a build made by a bare `tsc` has no record and prints `(build not recorded)`.

**Controller home v3.** Builds from this version keep state in a `v3-` controller home, so builds that read the `v2-` home and ignore unknown events no longer find the Goals once it is moved. Upgrading is explicit: APOS refuses to run while the project's `v2-` home exists, until an operator stops every APOS process for the project on every machine (older versions, the UI and `inbox --wait` included), backs up the `v2-` home, and runs `apos home migrate --processes-stopped`. The move is one rename in the same folder, done holding the `v2-` lock; it refuses rather than overwrite an existing `v3-` home, follow a link or cross a device, and a failure before the rename moves nothing. If releasing the lock or syncing the folder fails after the rename, the move is reported as done with what remains unconfirmed (exit 1): do not move it back; a lock left behind is reclaimed once its owner process has exited, and after a restart `apos home check` shows which home to keep (back up first). It does not make mixed versions safe on its own:

- An older build run after the move finds no Goals and recreates a `v2-` home (even for a read-only command), where it can record new Goals. This build then refuses to run until an operator inspects both homes and keeps one; APOS never merges or deletes them. `apos home check` shows what each holds.
- A process that opened the journal before the move can still read the old state until it exits; its next write fails.
- On Linux and macOS the move first claims the `v3-` name by creating it, and refuses if the claim is not its own just before the rename. A process that ignores the lock and swaps in an empty folder at the very instant between that check and the rename would have its empty folder replaced (nothing in it is lost); Node offers no rename-if-absent to rule that out. On Windows the rename itself refuses an existing target (checked by CI only).
- A journal already open on the `v3-` home checks for a reappeared `v2-` home, or a pre-v2 home created by an even older build, before each read and write (and before a merge) and stops. Read-only views (UI, `inbox --wait`) check the same when they know the repo path; a reader given only the controller folder can see a `v2-` home but not a pre-v2 one, whose name comes from the repo path. Between that check and its next step an older build can still write to `v2-`: the two homes take separate locks, so this is detection per step, not exclusion.
- The lock only excludes locked steps; read-only views (the UI, `inbox --json`) do not take it.
- Gate logs keep the absolute path recorded in the event log (events are never rewritten), so `apos events` and Goal state still show the old `v2-` path after the move. The UI reads such a path from the same place in `v3-` and serves it only if its sha256 matches the recorded digest; other consumers must resolve it the same way (see [JSON integration](json-integration.md)) and treat a missing file as unavailable. Logs kept outside the home (`APOS_ARTIFACTS`) are not touched by the move.
- `apos home check` reports `fresh` when no controller state exists at all; for a project that had history (for example after a crash during the move), restore the home from a backup before running other commands, which would start an empty history.
- `apos home check` and the move treat any error other than "not found" (a permission or I/O error) as "cannot verify" and stop, rather than report a home as absent.
- Homes on network filesystems or shared between machines are not covered. Windows behaviour (a rename fails while a file in the home is open; symlink tests need the symlink privilege) is checked only by CI on Windows, not by the Linux tests.
- Rolling back to an older build means renaming `v3-` back to `v2-` by hand, and is only safe while no event of a newer type was written.

## Trust model

- **The log is tamper-evident, not a security boundary.** Each event carries the hash of its predecessor, so an edit breaks the chain and is detected; a process running as the same OS user can still read or delete files. APOS assumes a single host operated by a trusted developer.
- **The Human decides through a person, not through a process.** Human commands need the Goal id typed back in a terminal, or an explicit `--on-behalf "<why>"` that is written to the log. A script or agent without a terminal cannot do either by accident. This stops a mistake or a prompt-injected agent, not a process determined to pass `--on-behalf`; the log shows when it did. It is not a security boundary: see [What the evidence does not prove](#what-the-evidence-does-not-prove).
- **Lead commands are not authenticated.** `lead *`, `package *` and `integration gate` take `--by <name>` (default `lead`) for the log only. They can only describe a plan and submit commits; the gate, not the caller, decides. A name (`--by agent:<x>`) is the caller's own word: APOS does not authenticate it.
- **An LLM's word is never evidence.** Verification needs a green gate APOS ran on the exact commit. Owner-submitted evidence is a report. A review (a person, a model or an AI tool) is advice, and blocks only through a test that APOS runs and finds red: see [Reviews](#reviews).
- **The gate protects its own rules.** A delivery that rewrites APOS-managed files (`.apos/`: skills, Goal documents, sources) is red (`APOS-PROTECTED`); only the Goal's own `reviews/` and `evidence/` folders may change. Source snapshots are hashed with line endings normalized; a changed or missing snapshot refuses approval and gating.
- **Closing is tied to a gate.** Nothing, `--on-behalf` included, closes a Goal on a commit that is not the last green gate.

## CLI reference

Global option: `--repo <path>` (managed Git project; default: the current directory). Human commands (**H**) also take `--on-behalf <text>`.

| Command | Purpose |
| --- | --- |
| `skills-check [--skills <dir>]` | Compare installed entrypoints with the selected source without writing files. |
| `init [--skills <dir>] [--no-agents-md]` | Initialize `.apos` in a Git project, and tell its agents (`AGENTS.md`, `CLAUDE.md`) that it uses APOS. |
| `migrate` | Import APOS v1 Goal histories into the controller log. |
| `setup draft [--part <name>=<dir>[:<stack>]]... [--force]` | Write a draft `.apos/project.yaml` from the tool catalog (not committed). |
| `setup probe [--commit <rev>]` | Run every tool of the committed setup in clean worktrees and record the result. |
| `setup approve --commit <sha> [--baseline-missing]` | **H.** Approve the probed setup as the next version. A probe that found a layer with no tests (`no-tests`) is approved only with `--baseline-missing`: every Goal on that setup is then labelled low assurance. |
| `setup show` | Print the latest approved setup version. |
| `wait start <goal> --wait-id <uuid> --scope <scope> --reason <reason> --by <name> --note <text>` | Record the start of an explicit wait. |
| `wait end <goal> --wait-id <uuid> --resolution <resolution> --by <name> --note <text>` | Record the resolution or cancellation of a wait. |
| `goal create --file <json> --source <path> [--origin <text>] [--kind <kind>] [--covers <glob>]... [--paths <glob>]...` | Draft a Goal bound to a source snapshot. `--kind characterize --covers <glob>` captures the current behaviour of that code; `--kind refactor --paths <glob>` restructures code that is already captured (the flags win over the same fields in the file). |
| `goal list [--json]` | List Goals, their status and the setup version they are pinned to. |
| `plan [--source <path>] [--json]` | Show the multi-Goal plan (including sketch and deferred Goals) and requirement coverage (`covered`, `planned`, `deferred`, `orphan`, `out-of-scope`). |
| `goal approve <id> --size <S\|M\|L> --max-minutes <n> --max-attempts <n> [--overrun <stop\|ask>] [--setup-version <n\|latest>] [--no-setup --reason <text>] [--flag <name>]...` | **Gate A (H).** Pins the latest approved legacy setup (or the version given). When the newest approved setup is a risk setup (v3), name the version: the v3 number opts into the risk policy, a v2 number keeps the legacy one. `--flag mutation` switches the setup's mutation tool on for this Goal (see [Mutation](#mutation)). With no setup to pin it is refused, unless the Human opts out on purpose with `--no-setup --reason "<why>"`: the reason is recorded in the approval (`noSetup.reason`), the command says which guarantees are off (locked acceptance tests, test inventory, close floor, layer tools, risk policy), and `--no-setup` is refused when a setup could be pinned. |
| `goal appetite <id> --reason <text> [--size <S\|M\|L>] [--max-minutes <n>] [--max-attempts <n>] [--overrun <stop\|ask>]` | **H.** Change the budget, not the scope. |
| `goal select <id>` | **Gate B (H).** Records the choice; starts nothing. |
| `bug open "<description>" --given <text> --when <text> --then <text> [--repro-hint <path>] [--part <part>] [--check <command>]` | Draft a Solo `bugfix` Goal (`GOAL-BUG-<n>`): one criterion proved by a red-green test, the description and flags as its hashed source. The check comes from the approved setup; `--check` is only for a project with none. |
| `bug approve <id> [--appetite <S\|M\|L>] [--minutes <n>] [--attempts <n>] [--setup-version <n\|latest>] [--no-setup --reason <text>] [--flag <name>]...` | **Gates A and B (H).** Approve, appetite (default S, 60 min, 3 attempts) and select in one go, with one confirmation. Refuses a Goal that is not a `bugfix`. `--setup-version` and `--no-setup --reason "<why>"` work as for `goal approve`. |
| `hotfix "<description>" --commit <sha> [--before <sha>] [--due <90m\|24h\|2d>] [--given <text> --when <text> --then <text>] [--part <part>] [--repro-hint <path>] [--check <command>] [--no-setup --reason <text>]` | **Human (H).** Let a fix through now: write `hotfix-accepted`, run L0 and L1 on the commit (recorded, never a gate), open the `bugfix` Goal that owes the evidence, with a deadline (`--due`, default `24h`). With `--given/--when/--then` the Goal is approved and selected with the same confirmation (`via: hotfix`); without, it waits for the PM. A merge or root commit needs `--before`. With `--given/--when/--then` and no setup to pin, the whole hotfix is refused before anything is written unless `--no-setup --reason "<why>"` is given, as for `bug approve`. |
| `hotfix list` | Every hotfix: `có bằng chứng`, `đang chờ`, `quá hạn` or `bỏ dở`, its deadline and Goal, and `hotfix chưa có bằng chứng: n`. |
| `maintenance open ["<description>"] [--security <finding>]... [--paths <glob>]... [--part <part>] [--from-pr <n> [--remote <name>]]` | Draft a Solo `maintenance` Goal (`GOAL-MAINT-<n>`): no criterion, the gate holds it to the base. `--security` names a finding of the base scan (a fingerprint, or a `ruleId` one finding has) that the delivery must remove; the base scan is recorded in the Goal. `--paths` adds paths the change may touch besides the manifests and lockfiles. `--from-pr` fetches `pull/<n>/head` with git (no `gh`) and records the number and the sha; the description defaults to the title of the first commit. |
| `maintenance approve <id> [--appetite <S\|M\|L>] [--minutes <n>] [--attempts <n>] [--no-setup --reason <text>] [--flag <name>]...` | **Gates A and B (H).** The same one-go approval as `bug approve` (default S, 60 min, 3 attempts); refuses a Goal that is not `maintenance`, and a security Goal whose setup has no scan tool or whose finding the recorded base scan does not show. With no setup it is refused unless `--no-setup --reason "<why>"` is given, as for `goal approve`. |
| `goal revise --file <json> --source <path> [--origin <text>]` | New Goal version; needs re-approval, and is refused while tests are locked or a revision is pending. |
| `lead propose (--file <json> \| --bugfix --goal <id> [--base <sha>] [--stub <path>]... \| --characterize --goal <id> [--base <sha>] \| --maintenance --goal <id> [--base <sha>]) [--by <name>]` | Submit an execution proposal (`baseCommit` required). `--maintenance` writes the Solo plan of a maintenance Goal: `paths` are the manifests and lockfiles of its part plus the Goal's `paths`; no Tester. `--bugfix` writes the Solo plan of a bug Goal from the Goal and its setup: the Tester reproduces, the Worker fixes (for a hotfix Goal the base is the commit before the hotfix, `paths` the files the hotfix changed, and another `--base` is refused). `--characterize` writes the Solo plan of a characterize Goal: the Tester captures the behaviour in tests, no code changes. |
| `lead preview-how <id> --file <json> --commit <sha>` | Inspect a candidate Solo HOW and test commit against the active lock without approving or activating it. Runs test commands and may create artifacts and worktrees; the Goal and journal are not changed by the preview. |
| `lead stage-how <id> --file <json> --commit <sha> --reason <text> [--by <name>]` | Inspect and stage a Solo HOW candidate without activating it; weaker tests are listed and not approved. Test commands may create artifacts and worktrees. |
| `lead show-how <id> [--json]` | Show the staged candidate identity, proposal, test commit, weakening, approval and unchecked entry rules; JSON is `null` when none is staged. Staging does not approve or activate it. |
| `lead activate-how <id> --candidate <sha256> [--by <name>]` | Recheck and atomically activate the staged Solo HOW and test lock on an executing Goal; a weaker candidate needs its own approval. A new package gate is required. |
| `lead discard-how <id> --candidate <sha256> [--by <name>]` | Discard the exact staged candidate without changing the active plan or test lock. |
| `lead commit <id> [--by <name>]` | Accept the plan. Solo gets `WP-MAIN`. A Goal pinned to a setup with test paths goes to `testing` first. |
| `tests submit <goalId> --commit <sha> [--by <name>] [--json]` | Tester: check the tests are red for the right reason and lock them. Exit 0 locked, 1 refused. |
| `tests revise <goalId> --commit <sha> --reason <text> [--by <name>]` | Replace the lock. Exit 0 locked, 1 refused, 3 weaker than the lock and waiting for an exception. |
| `tests audit-history [--commit <sha>] [--json]` | Read-only historical-byte audit: exit 0 clean, 1 drift or conflict, 3 incomplete shallow history. |
| `tests authorize-history <goalId> --origin-goal <id> --lock <sha> --path <path> --old <sha256> --new <sha256\|none> --commit <sha> --reason <text> [--goal-version <n>] [--on-behalf <text>] [--json]` | **H.** Authorize one exact historical replacement or deletion for this Goal version and candidate. |
| `tests show <goalId>` | The locked commit, tests per layer, the criterion-to-test map. |
| `exception approve <goalId> --kind <kind> --ref <ref> --reason <text> (--by agent:<name> \| --human)` | An agent, or the Human (**H** with `--human`), approves a sensitive-file change, weakened locked tests, a change to test infrastructure, cutting a floor layer, or overriding a review block (`review-overridden`, `--ref <package>:<review commit>`). For a staged Solo HOW with weaker tests, use its full candidate identity as `--ref`; approval records the decision but does not activate the candidate; run `lead activate-how` to recheck and activate it. If Goal history changed after staging, discard and inspect again. |
| `goal show <id> [--json]` | Status, pinned setup, locked tests and the [assurance table](#the-assurance-table) of one Goal. |
| `package add --file <json> --reason <text> [--by <name>]`, `package revise <goalId> --file <json> --reason <text> [--by <name>]`, `package remove <goalId> <packageId> --reason <text> [--by <name>]`, `package list <goalId>` | Plan the packages of a Multi-WP Goal. |
| `package submit <goalId> <packageId> (--commit <sha> \| --from-pr) [--by <name>] [--json]` | Gate a commit now. Exit 0 green, 1 red, 3 needs-human or unverifiable. `--from-pr` (a maintenance Goal opened with `--from-pr`) fetches the pull request again and gates the sha recorded when the Goal was opened; if the remote moved it, it refuses and asks for `--commit`. |
| `integration gate <goalId> --commit <sha> --reason <text> [--by <name>] [--json]` | Gate the integration commit. |
| `integration prepare <goalId>`, `integration complete <goalId> --commit <sha> [--conflict-resolution <text>]`, `integration merge <goalId> --source <commit> --target <branch>` | Multi-WP integration: check, record, merge. |
| `gate run <goalId> --commit <sha> [--base <sha>]` | Run the Goal-level gate on a specific commit (`--base` is **H**). |
| `gate confirm <goalId> <checkId> --commit <sha> --by <name> --note <text>` | **H.** Confirm a manual check. |
| `evidence add <id> --file <json>`, `evidence show <id>` | Owner-reported evidence (a report, not proof). |
| `decision record <id> --note <text>`, `blocker report <id> --kind <kind> --note <text>`, `blocker resolve <id> --note <text>` | Decisions and blockers (`resolve` is **H**). |
| `finding record <id> --kind <intent_gap\|bad_plan\|patch\|defer> --note <text> [--by <name>]` | Record a finding. |
| `review block <goalId> [<packageId>] --commit <sha> --by <name> [--integration] [--note <text>]` | Run the tests a review added on top of the delivery. Red for a reason in the code: the package is red and the tests are locked into its next delivery (exit 1). Green: advice, nothing blocked. |
| `review note <goalId> [<packageId>] --by <name> --note <text>` | A remark with no test: advice only. |
| `outcome close <id> [--merge-to <branch>] [--by <name>] [--json]`, `outcome revise <id>`, `outcome reopen <id>`, `outcome stop <id>` | **Gate D (H).** `close` needs the last green gate's commit; `reopen` returns a verified Solo Goal with locked tests to execution for a fresh gate. |
| `inbox [--wait] [--timeout <dur>] [--since <cursor>] [--json]` | What needs the Human: blocked Goals, verified Goals, gate A/B waiting, notices and gate warnings (`--since` takes the cursor printed last time; `--wait` blocks read-only and exits 2 on timeout). |
| `events --since <seq> --json [--initialize] [--generation <id>] [--anchor <hash>]` | Read the resumable event stream; see [JSON integration](json-integration.md). |
| `gate log <goalId> <logSha256> [--path]` | Print a gate log found by the digest the gate recorded, after checking that digest; works after `apos home migrate`. Exit 1 when the log is unknown, gone (unavailable evidence) or changed. |
| `home check` | Read-only: which controller homes exist (current `v3-`, older `v2-`). Exit 1 when a migration or an operator decision is needed. |
| `home migrate --processes-stopped` | Move this project's `v2-` controller home to its `v3-` name in one rename, holding its lock. Refuses when a `v3-` home exists, the `v2-` home is a link or on another device, or the lock is held. |
| `ui [--port <n>]` | Read-only local web view. |
| `metrics show <goalId>` | Submits per package, red gates and minutes. |

Run `apos <command> --help` for the exact options of any command.

## Reviews

A review gives advice; it blocks a delivery only with a test. The reviewer (a person, a model, an AI tool) writes tests in **one commit whose only parent is the delivery commit** the gate last ran on, and adds test files only: a changed or deleted test, or any file that is not a test of the setup, is refused. Then:

```sh
apos review block <goalId> <packageId> --commit <review sha> --by <reviewer> [--note <text>]
```

APOS runs the tests the commit adds, in the layers of their part:

- **Red for a reason in the code**: the package goes back to red (it spends an attempt), the Goal to `executing`, and the reviewer's tests are locked into the package's next delivery: it must contain the review commit, the files unchanged, and every test passing (`APOS-REVIEW`). The message says `blocked by review: <ids>`. APOS also runs the tests laid over the plan's base commit; when they are red there too, the message adds `also red before the Goal: may be an existing defect`, and the package is blocked all the same.
- **A test that cannot load** (an import or syntax error) proves nothing: refused, nothing recorded.
- **Every test green**: advice, nothing is blocked.

`apos review note` records a remark with no test; it is advice. For a Multi-WP Goal, `apos review block <goalId> --integration --commit <sha>` does the same to the integration commit. A Lead who does not accept a block approves `apos exception approve <goalId> --kind review-overridden --ref <package>:<review sha> --reason <text> --by agent:<name>`; the delivery that was blocked can then be submitted again, and the assurance table says `review bị bỏ qua: <ids>, duyệt bởi <by>`.

### QA reviews

As an operating practice, every Goal gets two reviews, as deep as its risk: **pre-approval** (does the Goal say what the source brief says) and **post-build** (does the build at an exact commit behave that way). In pre-approval QA also writes a Proposed Goal patch (extra criteria, boundary examples, journeys, each citing its source span or marked as a question); the PM merges or rejects it, the Human approves the final Goal, and the Tester writes tests only from that approved Goal. The `apos-qa` skill describes both (QA is a separate role from the code reviewer, `apos-reviewer`, and from the Tester); use the [QA review template](https://github.com/Kaiser1308/APOS/blob/main/docs/templates/qa-review.md). Reports go in `.apos/goals/<id>/reviews/` (`qa-pre-<contractDigest>.md`, `qa-post-<artifactDigest>.md`) and attachments in `.apos/goals/<id>/evidence/`; milestone commits leave both folders alone. No state, gate or verdict depends on the reports. `apos goal show` reads only line 1 of the pre-approval report at the path it derives from the Goal (`qa-pre-<first 12 hex of contractDigest>.md`) and prints its status (`current`, `missing`, `stale`, `incomplete` or `invalid`), both digests and the path to save at; `--json` has the same under `qa`. `apos goal approve` prints the same advice on stderr before the Human confirms, and approves exactly as before whatever it says. A `current` report is marked `tự khai (self-reported)`: APOS checked that it names this Goal, not what it says. Copy the digests from `goal show` on the draft; the template shows line 1.

## Mutation

Mutation testing is the second net under the assertion count: it changes the code a delivery added and checks that the tests notice. It runs only for a Goal approved with `--flag mutation`, at the **close** stage (a Lead can pull it into `submit` with `layers`). The catalog ships a tool for TypeScript (Stryker) and Python (mutmut), each a `metric` tool in L5 with `when: flag:mutation`; `goal approve --flag mutation` is refused when the pinned setup has no such tool.

- `{changed}` in the tool's command is the source files the delivery changed from the plan's base, comma-separated, tests left out: only new code is mutated. With no source file changed there is nothing to mutate, and the layer is `unverifiable`.
- The floor is `mutation.minScore` in the setup (70 when the setup says nothing). A `benchmark` criterion of the Goal on the same tool can only raise it: every threshold must hold.
- The tool runs twice. Two scores that differ by more than one point, or a run that fails or leaves no report, make the layer `unverifiable`: neither red nor green.
- The assurance table shows the score (`mutationScore 82`), or `mutation tắt (Goal không gắn cờ)` when the setup has the tool and the Goal has no flag.

## Demo

`npm run demo:ts`, `npm run demo:py`, `npm run demo:bug`, `npm run demo:maint`, `npm run demo:legacy` and `npm run demo:remove` run an example (`examples/ts-orders`, `examples/py-parking`, `examples/ts-bug`, `examples/ts-maint`, `examples/py-legacy`, `examples/py-remove`) through the whole flow with the real binary and a real test runner, and print the assurance table. The output of all of them is in [docs/demo.md](demo.md).

## Old logs (legacy Goals)

Logs written by APOS v2, which started, woke and watched agents itself, still replay and still verify their hash chain. Any Goal that holds one of those events becomes **`legacy`**: it is shown (as read-only in the UI, `legacy` in `goal list`), counts as closed or stopped for plan and dependency purposes when it ended so, and refuses every write, `outcome stop` included. Draft a new Goal to continue the work. `ProjectJournal` also refuses to append an event type v3 does not use. The legacy event names live in `src/domain/legacy-events.ts`; the replay fixtures in `src/store/fixtures/replay/` are real v2 logs. v2 documents are kept in [`docs/archive/`](archive/).

## Development

```bash
npm ci
npm run check         # format, lint, deps, typecheck, test, benchmark checks
npm test              # vitest; covers the safety cases in docs/fault-injection.md
npm run build         # tsc -> dist/
npm run skills:check  # bundled skills intact
```

Run checks appropriate to the change locally; rely on CI to verify the checks before merging.

```text
src/
  domain/    contracts (zod), state machine (transitions), gate, packages, plan, legacy-events; imports nothing else
  ports/     interfaces the app depends on (goal repository, commit inspector)
  store/     event log, journal, SQLite index, read-only journal, gate lease
  app/       gate-service, package-service (plan and submit), integration, verification, merge, registry, inbox, metrics
  cli/       context, human-confirm, options and commands/ (one module per group); entry point is src/cli.ts
  ui/        read model, story, HTTP server, single-page UI
  e2e/       whole-Goal flows through the CLI
skills/      stable role skills (apos-core, apos-pm, apos-lead, apos-worker, apos-reviewer, apos-tester, apos-qa)
docs/        architecture/, design/, fault-injection.md, superpowers/ (v3 spec and plans), archive/ (v2)
scripts/     skills promotion
```

Conventions and the dependency rules: [`AGENTS.md`](../AGENTS.md), [`docs/architecture/conventions.md`](architecture/conventions.md).

## Limits

- **Test locking needs a setup that names the tests.** Only a Goal pinned to a setup with `tests.paths` on its parts, and with a criterion proved by a test, has locked tests. Any other Goal still runs without them, and a delivery can change or delete the tests that gate it (the gate only warns). `goal show` says which kind of Goal it is.
- **The assertion count is rough** (a regex per line, see [Locked tests](#locked-tests)). **Whether the tests call the code only through the declared entries is checked only for the stacks whose catalogue has an `entryRule`** (Python, TypeScript; not Java yet); the assurance table says "chưa kiểm" for the others. The check reads import lines, so a dynamic import or a call through a re-export is not seen.
- **Test ids are the layer report's ids.** A runner that changes how it names tests (for example renaming a `describe`) looks like a deleted test.
- **The gate runs the Goal's own checks.** What it proves is only as good as the checks the Goal names, the tests locked from them and the layers the setup defines; the assurance table says which of these ran.
- **A characterize Goal captures behaviour, not correctness.** Its tests pass because they describe what the code does today; APOS cannot tell a wanted behaviour from a defect, nor whether the tests reach every path of the code in `covers` (the assertion count is rough, there is no coverage). A refactor is as safe as the captured tests are complete. The `mutation` flag on the refactor Goal is how to see how much they would catch.
- **The low-assurance label judges nothing differently.** A layer whose tool finds no test is red or `unverifiable` at the gate and at close, labelled or not: a legacy setup lists only the layers that have tests to run (L2 for the captured tests), or cuts one with a `floor-reduced` exception. Goals keep the label until a new setup version is approved on a probe that finds tests.
- **Single host, trusted user** (see the trust model and [What the evidence does not prove](#what-the-evidence-does-not-prove)). Windows and Linux; Node 24+.
- **Event log compatibility.** Controller-published document milestones are `documents-published` events with commit and file hashes. Do not roll back to a build older than v3 once a log holds v3 events: such a build does not know them.
- **A Goal is one repo.** A Goal spanning several repos is out of scope for now.
- **Submissions are on the Lead's word.** APOS does not watch a branch for new commits; the Lead runs `package submit`.

### What the evidence does not prove

Three limits that the assurance table of every Goal repeats in its last line (`Giới hạn`), so nobody reads a green table as more than it is:

1. **The Human confirmation prevents a mistake; it is not a security boundary.** A Human command asks for the Goal id typed at a terminal, or for `--on-behalf "<where the Human agreed>"`, which is written to the log. That stops an agent or a script that approves by accident, and shows who said what. It does not stop a process that is determined to: any process that can run `apos` can pass `--on-behalf`, with any text. The log shows that it did; nothing prevents it.
2. **A name given by `--by` is the caller's own word.** `--by agent:lead`, `--by agent:<x>` and the `by` of a test lock or an exception are written to the log as they are passed. APOS does not authenticate who calls, so the table's "agent duyệt thay" lists what was *claimed*, not what was proved.
3. **APOS proves that the code meets the criteria the Human approved; it does not prove that the criteria, or the tests locked from them, are enough.** A criterion that misses a case, a test that asserts too little (the assertion count is a rough regex line count), a characterize test that captures a defect, a `removesTests` list that leaves a stale test behind: all of them give a green gate. Reading the criteria, and the list of tests a removal deletes, is the Human's job at `goal approve`.

## Roadmap

The v3 design was built in five steps, all in this version:

1. ~~Removing the orchestration layer~~ (`package submit`, the confirmation on Human commands, close on a green gate).
2. ~~Result formats, a tool catalogue and a project setup with draft, probe and approve~~ (done: see [Project setup](#project-setup)).
3. ~~Locking the acceptance tests before the code is written, red-for-the-right-reason checks, test inventory and scope guards~~ (done: see [Locked tests](#locked-tests)).
4. ~~Test layers L0 to L6 per stage, non-functional proofs and a per-Goal table of what the machine proves and what you confirmed by hand~~ (done: see [Layers by stage](#layers-by-stage) and [The assurance table](#the-assurance-table)).
5. Reviews and AI tools that can block only with a red test (done: see [Reviews](#reviews)) and mutation testing (done: see [Mutation](#mutation)).


### Ghi nhận thời gian chờ

Appetite vẫn tính theo đồng hồ kể từ khi chọn Goal. Trước khi bật ghi nhận cho một project, người vận hành kiểm kê các bản APOS đọc chung journal và các consumer stream dùng danh sách loại event cố định; chỉ tiếp tục khi tất cả hỗ trợ `wait-started` và `wait-ended`. Cấu trúc stream v1 và cursor không đổi, nhưng hai loại event mới sẽ xuất hiện; bản đọc cũ có thể từ chối Goal sau khi event mới được ghi.

Mặc định writer tắt. Sau khi kiểm kê xong, người vận hành đặt `wait-writer.json` trong controller home của project với nội dung `{ "enabled": true }`; thiếu, sai định dạng hoặc `false` đều tắt ghi. Ví dụ với UUID do caller tạo và giữ lại trước lần gọi đầu:

```sh
apos wait start GOAL-001 --wait-id 11111111-1111-4111-8111-111111111111 --scope goal --reason external-grant --by lead --note "account approval"
apos wait end GOAL-001 --wait-id 11111111-1111-4111-8111-111111111111 --resolution resolved --by lead --note "granted"
```

Scope có thể là `goal` hoặc `package:<id>`; reason có thể là `human-decision` hoặc `external-grant`; kết thúc `cancelled` ghi nhận việc không còn chờ. Retry cùng ID và cùng dữ liệu không tạo biên thứ hai. Ghi nhận không thay thế quyết định Human, và note được hiển thị trong lịch sử nên không chứa bí mật.

Sau khi đã ghi event mới, rollback bằng cách tắt writer và giữ reader mới, journal cùng cursor; không xóa event để chạy reader cũ. Xem `goal show` hoặc Goal detail: số chờ chỉ là khoảng đã ghi, không bao phủ toàn bộ lịch sử và không suy ra thời gian làm việc.
