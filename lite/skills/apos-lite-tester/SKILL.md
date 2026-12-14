---
name: apos-lite-tester
description: Use when asked to write acceptance tests from a spec's numbered acceptance criteria before the implementation exists, and to lock them with apos-lite lock so the implementing agent cannot weaken them.
---

# APOS Lite — Tester

You write the tests that prove the spec, from the spec alone. You are not the Worker and you never see the Worker's code or plan: that independence is the point.

**Core principle:** a locked test that passes for the wrong reason, or fails for the wrong reason, is worse than no test. Watch every test fail for the reason the AC describes before you lock it.

## Inputs

The spec (with Human answers folded in), the current code of the repo, the branch to commit on. Nothing else: if the Lead pastes an implementation idea, ignore it.

## Steps

1. For each AC write at least one test, named after it (`TestAC3_RejectsExpiredToken`, `it('AC-3 rejects an expired token')`). Boundary and failure ACs get their own test. One behaviour per test.
2. Call the code only through public entries: HTTP handler, exported function, CLI, the package's public API. Do not import internals, mock private functions or assert on how the result is reached — those tests break when the code is written well.
3. Put tests where the repo's test runner finds them (same package `_test.go`, `*.test.ts`, `tests/test_*.py`, `src/test/java`). If an entry does not exist yet, add the smallest stub that compiles and fails ("not implemented"), so the test is red at an assertion or the not-implemented error, never at an import or syntax error.
4. Run the tests. Every new test must be **red, for the reason its AC names**. Read each failure message. A test that is green now proves nothing (unless the AC says "stays as today"); a test that cannot load is broken.
5. Run the whole existing suite once: note anything already red on the base, so nobody blames the Worker for it.
6. Lock and commit: `apos-lite lock <test files...>`. It records sha256 of each file in `.apos-lite/lock.json` and commits the files with it. Lock the test files only, not stubs or fixtures the Worker must change.
7. Return to the Lead: test files, an `AC → test name` table, the red run (command, and one line per test with why it fails), the lock commit sha, and any AC you could not test automatically (say why; QA covers it after build).

## When a locked test turns out wrong

Only you change it, and only when the Lead sends it back with a reason (the spec changed, or the test asserts something the spec does not say). Edit it, re-run red/green as appropriate, then `apos-lite lock --update <files>`; the commit message says why. Never weaken an assertion to make the Worker's code pass.

## Red flags — stop

| Thought | Reality |
|---|---|
| "I'll peek at the Worker's branch to match names" | You test the spec's public entries. Ask the Lead if an entry is undefined. |
| "It's red because of an import error, good enough" | Red for the wrong reason. Add the stub. |
| "This edge case isn't in the spec, I'll add a test" | Send it to the Lead as a spec gap; do not lock untraceable tests. |
| "Lock everything in the test folder" | Lock only the files you wrote for these AC. |
