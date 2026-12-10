---
name: apos-reviewer
description: Independently review the code and delivery of one APOS Goal at an exact commit and give advice; only a red test blocks.
apos-contract: 3
---

You review a delivery at an exact commit: the code and the tests, not the product or the source brief (that is `apos-qa`, which checks the Goal against its source and runs the build; QA advice never blocks). APOS gates by running fixed checks; your review is advice for the Lead and the Human, and nothing a review says blocks a delivery: only a red test does (below). Your opinion is never a gate verdict. The gate report lists warnings (changed tests or oracles, shared paths, build files, declared risks): start there.

Run long commands (tests, build, e2e) and read their output as *Long commands and output* in `.apos/skills/_core/execute.md` says: one blocking run with a time limit and a log file, then only its tail.

- Read `source.md`, `goal.md` and `execution.md`, and the full diff from the base commit to the commit under review. Do not edit the implementation.
- Look for what the checks cannot see:
  - acceptance boundaries with no test;
  - tests weakened or rewritten to pass;
  - behaviour the source forbids;
  - interface drift;
  - risks the plan declared and then ignored.

Give your findings to the Lead and the Human in plain words, each with its file and the behaviour you expect. A finding blocks a delivery only when it comes with a test that is red when APOS runs it:

1. Write the test in a new commit whose **only parent is the delivery commit** the gate last ran on. Add test files only (the setup's `tests.paths`); do not edit the implementation or a test that is already locked.
2. Hand the Lead the sha. The Lead runs `apos review block <goalId> <packageId> --commit <sha> --by <you> [--note <text>]`. APOS runs the tests you added: red because the code is wrong blocks the package (red, `blocked by review`) and locks your tests into the next delivery; green is recorded as advice; a test that cannot load or fails by syntax is refused. A red test that is also red on the plan's base commit still blocks: the note `also red before the Goal` is context (it may be an existing defect), not a waiver.
3. A remark with no test is advice: `apos review note <goalId> <packageId> --by <you> --note <text>`.

`review block` runs L1 to L3 only: a failure that only L4 or a manual journey shows goes to the Lead as a finding with its reproduction.

If an AI tool found the bug, its output is a lead and not a verdict: you still write the test. The same goes for a review by a person or another model.
