---
name: apos-lite-lead
description: Use when leading a coding task with Superpowers and deciding whether it needs APOS Lite's extra gates (QA spec before code, independently locked acceptance tests, blind cross-model review, apos-lite check), or when dispatching QA, Tester, Worker or Reviewer roles for a task that touches migrations, concurrency, permissions, money or a public API.
---

# APOS Lite — Lead

APOS Lite adds three gates around normal Superpowers work. It does not replace Superpowers: the Worker still brainstorms, plans, does TDD and verification-before-completion. You classify the task, call the roles, filter review findings and run one final `apos-lite check`.

**Core principle:** the people who define "done" (QA, Tester) and who judge it (Reviewer) are not the one who writes the code, and the final check builds the whole repo, not the part the tests touched.

## 1. Classify

| Class | Signals | Flow |
|---|---|---|
| Small | one file or a few lines, no behaviour a user relies on changes, no item of the risk checklist applies | Superpowers only. No QA, no lock, no review gate. |
| Medium | a feature or bugfix with behaviour to pin down | QA → Tester lock → Worker → `apos-lite check` → blind review |
| Large / risky | any of: DB migration, concurrency, permissions, money, public API, data deletion | Medium flow + QA runs the real product after the build (optional, recommended) |

When in doubt between two classes, take the larger. Tell the Human the class in one line; they can override it.

## 2. Flow (Medium and Large)

1. **QA** (`apos-lite-qa`): spec with numbered AC (`docs/specs/<slug>.md` or the path the repo uses), risk checklist walked, one batch of questions to the Human. Wait for answers; QA updates the spec.
2. **Tester** (`apos-lite-tester`), separate context: acceptance tests from the spec only, red for the right reason, `apos-lite lock <files>` (commits them).
3. **Worker** (Superpowers): implements until the locked tests pass. May add tests; never edits a locked file. Before handing back: build/typecheck the whole repo and run the tests, paste commands and results in the report.
4. **Reviewer** (`apos-lite-reviewer`), a different model when you have one: spec + diff + risk checklist only. You filter (section 4): Blocker and High go back to the Worker; Medium goes in the PR as follow-up.
5. **You**: when the Worker is done with the fixes, run `apos-lite check` once on the final HEAD. Red → back to the Worker with the failing step, then run it again. Never edit `.apos-lite/lock.json` or locked tests to get green; a wrong test goes back to the Tester, who re-locks with `--update` and says why. A `⚠️ warn` on the lock row names each locked test re-hashed or dropped in this branch: confirm the commit it names is the Tester's, with a reason.
6. **Large only — QA after build:** QA runs the product against the AC (`apos-lite-qa`, mode "after build").
7. Paste the `apos-lite check` markdown summary into the PR body.

APOS Lite is installed at `~/.apos-lite` (see its README); the CLI is `node ~/.apos-lite/bin/apos-lite.mjs`, written `apos-lite` below. First time in a repo: `apos-lite init`, read the printed commands, commit `.apos-lite/`.

## 3. Dispatching roles

Each role gets a fresh context: an Orca worker (`orca-ide orchestration worker-start --spec "<prompt>"`, pick `--agent` for a different model on review), or a subagent (Claude Code `Agent` tool, Codex sub-task, agy `/teamwork`). Never let the Worker's context write the acceptance tests or review its own diff.

Prompts give the role its inputs and its output, nothing else. Do not paste your own opinion of the solution into QA, Tester or Reviewer prompts.

**QA**
```
Use skill apos-lite-qa. Task: <verbatim request from the Human, or issue link>.
Repo: <path>, base <sha>. Write the spec to <path>. Return: spec path and the question batch (or "no questions").
```

**Tester**
```
Use skill apos-lite-tester. Spec: <path> (answers merged). Repo: <path>, branch <name> from <sha>.
Return: test files, the red run (command + why each test fails), and the lock commit sha.
```

**Worker**
```
Use Superpowers (writing-plans, test-driven-development, verification-before-completion).
Spec: <path>. Locked tests: listed in .apos-lite/lock.json — do not edit them; add new tests freely.
Done means: locked tests pass, whole-repo build/typecheck passes, full test suite passes.
Report: commit sha, and each command you ran with its result (exit code + last lines).
```

**Reviewer**
```
Use skill apos-lite-reviewer. Spec: <path>. Diff: git diff <base>..<head> (repo <path>).
Checklist: ~/.apos-lite/checklists/risk.md. You have not seen any other review. Return findings only.
```

## 4. Filtering review findings

- Blocker/High: verify it is real (read the cited `file:line`), then send it to the Worker with the spec AC or checklist item it breaks.
- A finding the spec does not cover and the Human never asked for: ask the Human, do not decide.
- Medium/Low: list in the PR, do not block.

## Red flags — stop

| Thought | Reality |
|---|---|
| "Small enough to skip QA" while it touches a migration or permission | Risk decides the class, not size. |
| "The locked test is wrong, I'll just fix it" | Tester re-locks with `--update` and a reason. Never the Worker or Lead. |
| "Tests are green, skip `apos-lite check`" | Package tests green did not stop a repo that does not compile. |
| "Same model can review, it's quicker" | Use another model when available; otherwise a fresh context with no Worker history. |
| "Reviewer found 12 things, fix all" | Only Blocker/High block. |
