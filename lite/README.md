# APOS Lite

Three gates and one command around [Superpowers](https://github.com/obra/superpowers), for work where "the tests are green" is not enough. Experimental; the full APOS (engine gate, Goal state machine) is untouched and frozen.

Why: in the gitea-v2 benchmark, full APOS was 5–8x slower, used 2x the quota and still passed its gate on code that did not compile; Superpowers alone was fast but let 5 Blockers through. What earned its keep: QA before code, an independent Tester who locks acceptance tests, and a blind review by another model. APOS Lite keeps those and drops the rest.

## The flow on one page

```
            ┌──────── Small (no risk item applies) ────────► Superpowers only
request ─► classify
            └──── Medium / Large ────┐
                                      ▼
  1. QA           spec with AC-1..n, risk checklist, one batch of questions ─► Human answers
  2. Tester       acceptance tests from the spec, red for the right reason ─► apos-lite lock
  3. Worker       Superpowers (plan, TDD, verification); may add tests, never edits locked ones;
                  self-runs whole-repo build + tests and pastes the results
  4. Reviewer     other model, sees spec + diff + checklist only ─► Blocker/High back to Worker
  5. Lead         apos-lite check, once, on the final HEAD ─► paste summary into the PR
  6. (Large)      QA runs the real product against the AC
```

| Class | When | Gates |
|---|---|---|
| Small | a few lines, nothing in the risk checklist applies | none (Superpowers only) |
| Medium | feature or bugfix with behaviour to pin down | QA, Tester lock, blind review, `apos-lite check` |
| Large / risky | migration, concurrency, permissions, money, public API | Medium + QA on the running product |

Roles are skills: [`apos-lite-lead`](skills/apos-lite-lead/SKILL.md), [`apos-lite-qa`](skills/apos-lite-qa/SKILL.md), [`apos-lite-tester`](skills/apos-lite-tester/SKILL.md), [`apos-lite-reviewer`](skills/apos-lite-reviewer/SKILL.md). The risk checklist is [`checklists/risk.md`](checklists/risk.md).

Not in APOS Lite: Goal state machine, Human approve/select/appetite commands, multi-package plans, path scoping (paths, entryRule, stubPaths, SCOPE), per-commit or post-merge gates, manual confirmations.

## Install

Needs Node ≥ 20 and git. Point `~/.apos-lite` at this folder once; the skills refer to the checklist and CLI there.

```sh
git clone https://github.com/Kaiser1308/APOS.git ~/src/APOS        # or use your checkout
ln -s ~/src/APOS/lite ~/.apos-lite
alias apos-lite='node ~/.apos-lite/bin/apos-lite.mjs'              # add to your shell profile
```

On Windows use a junction (`mklink /J %USERPROFILE%\.apos-lite C:\src\APOS\lite`) and run `node %USERPROFILE%\.apos-lite\bin\apos-lite.mjs`.

Then link the four skills (`apos-lite-lead`, `apos-lite-qa`, `apos-lite-tester`, `apos-lite-reviewer`) where your agent looks for them. Superpowers must be installed too.

| Agent | Skills folder | Command |
|---|---|---|
| Claude Code | `~/.claude/skills/` | `for s in ~/.apos-lite/skills/*; do ln -s "$s" ~/.claude/skills/; done` |
| Codex | `~/.agents/skills/` (also read: `~/.codex/skills/`) | `for s in ~/.apos-lite/skills/*; do ln -s "$s" ~/.agents/skills/; done` |
| agy (Antigravity) | `~/.gemini/config/skills/` | `for s in ~/.apos-lite/skills/*; do ln -s "$s" ~/.gemini/config/skills/; done` |

Start a task by telling the lead agent: "Use apos-lite-lead for this: <request>".

## The CLI

One file, no dependencies: `bin/apos-lite.mjs` (`bin/apos-lite` is a shim for `PATH`).

| Command | What it does |
|---|---|
| `apos-lite init` | Detects the stacks at the repo root (Go, Node/TypeScript with npm/pnpm/yarn/bun, Python, Maven, Gradle), writes `.apos-lite/config.json` and `.apos-lite/.gitignore`, prints every command `check` will run. Review it, commit `.apos-lite/`. |
| `apos-lite lock <files…>` | Records the sha256 of each test file (line endings normalised to LF) in `.apos-lite/lock.json` and commits the files with it. Changing an already locked hash needs `--update` (Tester only). `check` reads the history of `lock.json` and shows a warning row naming any locked file re-hashed or dropped after it was first locked, with the commit. `--no-commit` skips the commit. |
| `apos-lite check` | Runs, at the git root: the whole-repo build/typecheck of every detected stack, the lock hash check, the locked tests, and the declared test suites. Writes `.apos-lite/results/<HEAD sha>.json` (with a `dirty` flag) and a full log next to it, prints a markdown summary for the PR, exits 1 if any step is red, 2 on a usage error. |

The whole-repo build is fixed per stack and cannot be narrowed by config:

| Stack | Build/typecheck (always) | Default test suite | Locked tests run with |
|---|---|---|---|
| Go | `go build ./...`, `go vet -atomic ./...` (typechecks `_test.go` too) | `go test ./...` | `go test {packages}` |
| Node/TS | `tsc --noEmit -p tsconfig.json` (or every `tsconfig.json` found when the root has none), `<pm> run build` if the script exists | `<pm> test` | vitest / jest / `node --test` with `{files}` |
| Python | `python -m compileall` (syntax only); `mypy` / `pyright` when the project configures them | `pytest` or `unittest discover` | `pytest {files}` |
| Maven | `mvn -q test-compile` (`./mvnw` if present) | `mvn -q test` | the test suite |
| Gradle | `gradle testClasses` (`./gradlew` if present) | `gradle test` | the test suite |

`config.json` keys: `stacks` (add a stack detection missed), `build` (extra build commands, e.g. for a stack not listed — they add to the fixed ones), `test` (suites to run; add integration suites here), `lockedTest` (per stack, a command with `{files}` or `{packages}`), `timeoutSeconds` (per command, default 1800). Any other key, such as a path list, makes `check` red.

In CI, run `node lite/bin/apos-lite.mjs check` (or your installed path) after installing dependencies; the exit code is the verdict, and the markdown on stdout can go into the job summary (`>> $GITHUB_STEP_SUMMARY`).

Known limits: TypeScript project references are typechecked per listed `tsconfig.json`, not with `tsc -b`; Python without mypy/pyright only gets a syntax check; a stack whose marker file is not at the repo root needs `stacks` or `build` in the config.

## Tests

`lite/test/apos-lite.test.mjs` runs under the repo's vitest (`npx vitest run lite/`). It builds Go and TypeScript fixtures in temp dirs and covers: a parent package that does not compile while the locked child test is green (red), a `_test.go` that does not compile in another package (red), a modified or deleted locked file (red), a new test added by the worker (green), a config that tries to narrow the build (still red), CRLF checkouts, and stack detection.
