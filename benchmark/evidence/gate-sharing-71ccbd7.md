# GOAL-PERF-001 gate run sharing: paired measurement

Code measured: `71ccbd72ad0ddfa6f20fe08f0deccbdc7de74b03` (the commit that adds this report changes no code).
Machine: Linux x64, AMD Ryzen 7 4800H (16 threads), Node v24.23.0 on PATH.
Command: `npm run build && node benchmark/gate-sharing.mjs`, run three times one after another.
Raw rows: [`gate-sharing-71ccbd7.json`](gate-sharing-71ccbd7.json) (all three repetitions, plus the execution sources of run 1).

## Method

Each case is one real `GateService.runPackage` (package submit: Goal check, locked tests, inventory, layer gate) on the
same project, setup, head and base SHA, environment and runner. The only difference between sides is `shareInGate` on
every tool. Sides run in ABBA order (A = off, B = on), so each case gives 2 samples per side per repetition, 6 in total.
`benchmark/gate-sharing.mjs` asserts that both sides have the same layer plan and the same check verdicts and reasons,
and that the processes it times are exactly the `runId`s named in the checks' `executions`.

- `traced` rows run through the acceptance trace harness, which counts every tool process.
- `wall` rows run without that harness.
- Processes: distinct tool processes in the gate. Wall: `runPackage` wall time. Process: time inside the shell boundary.

## Results (median of 6 per side)

| case                            | mode   | verdict | processes off → on | wall ms off → on | process ms off → on |
| ------------------------------- | ------ | ------- | ------------------ | ---------------- | ------------------- |
| two layers green                | traced | green   | 8 → 5              | 850 → 616        | 521 → 332           |
| two layers green                | wall   | green   | 8 → 5              | 802 → 565        | 471 → 289           |
| two layers with a new failure   | traced | red     | 8 → 5              | 872 → 605        | 529 → 327           |
| two layers with a new failure   | wall   | red     | 8 → 5              | 780 → 559        | 454 → 285           |
| two tools in one layer          | traced | green   | 12 → 7             | 1194 → 782       | 777 → 449           |
| two tools in one layer          | wall   | green   | 12 → 7             | 1101 → 733       | 680 → 399           |
| APOS benchmark suite (green)    | wall   | green   | 8 → 5              | 1271 → 805       | 930 → 520           |
| APOS benchmark suite (red)      | wall   | red     | 8 → 5              | 1278 → 812       | 937 → 525           |
| APOS Vitest with copied modules | wall   | green   | 8 → 8              | 7124 → 7113      | 3723 → 3717         |

Process counts were identical in every sample of a side. Verdicts, plans and check reasons were identical between sides
in every pair (asserted by the script).

## Reading

- The saving is the inventory and layer gate no longer running the same tool twice on the same commit and side. A
  layer that holds locked tests still gets two independent delivery samples (inventory slot 1, layer gate slot 0); in
  run 1 the `app.L2.acceptance` delivery sample is `independent tool attempt` on both consumers while L1 and the base
  samples are shared.
- The representative suite is five real `benchmark/*.test.mjs` files run by `node --test` with a JUnit report, green and
  with an introduced failure.
- **No saving when dependencies are prepared from outside the commit.** When APOS copies `node_modules` from the main
  checkout or runs `npm ci`, the workspace is marked `externalPreparation` and every sample runs independently (the
  copied-modules Vitest row, 8 → 8; the difference is noise). This is the conservative reading of AC-2 (an outside
  input that is not identified runs independently), so an ordinary Node project such as APOS itself sees no reduction
  in its own gate until that preparation can be attested.
- The timings come from one machine and small fixtures; they show the direction and size of the saving, not an
  estimate for other projects.
