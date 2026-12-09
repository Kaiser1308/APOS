# Gate sharing over copied node_modules: paired measurement

Code measured: `be4e4392cf04d89cb53ef2ee92140520bac9790d` (the copied-modules change rebased on #174).
Machine: Linux x64, AMD Ryzen 7 4800H (16 threads), Node v24.23.0 on PATH, ext4 (no reflink, so every copy is a full
copy). Other work ran on the machine at the same time. Each number is one run.
Raw rows: [`gate-sharing-copied-modules-be4e439.json`](gate-sharing-copied-modules-be4e439.json).

## Real APOS repo

[`real-gate-copied-modules.mjs`](real-gate-copied-modules.mjs) runs the real `.apos/project.yaml` tools of this repo
(`apos.L1.vitest`, 1494–1509 tests, and `apos.L2.acceptance`, 47 tests) through `ToolRunner.layerTests`. It uses the
eight full-layer reads of a package submit, in gate order:

- inventory reads base L1 and L2, delivery L1, and delivery L2 at slot 1 (the locked layer);
- the layer gate then reads base L1 and L2 and delivery L1 and L2 at slot 0.

The repo is a fresh clone with `npm ci`, so every read copies that clone's `node_modules` (156 MB, 6401 files). Base is
`3050b80`, delivery is the measured commit. The only difference between sides is `shareInGate` on both tools. It is not
a full `GateService` run: the Goal check, locked-test bookkeeping and verdicts are not included.

| side             | tool processes | wall      |
| ---------------- | -------------- | --------- |
| off              | 8              | 1100 s    |
| on               | 5              | 638 s     |
| on − off         | −3             | −462 s (−42%) |

- **Shared reads:** base L1, base L2 and delivery L1, each `same full-layer execution inputs and sample`.
- **Independent reads:** delivery L2 at slot 0 stays an independent sample, as required for locked tests.
- **Cost of a shared read:** about 1.06 s. That is checkout, copy, the dependency fingerprint and the npm probe, then
  dispose.
- **Variance:** one tool run varies from 139 s to 237 s for L1 and from 72 s to 203 s for L2 across the runs on this
  loaded machine. So the 462 s is one sample. The process count is the stable result: 8 → 5.
- **Discarded run:** an earlier `on` run passed the delivery commit as a short SHA. Sharing requires a full SHA, as a
  real gate passes, so its delivery reads could not share (6 processes, 755 s). It is kept in the JSON, marked unused.

## Fixture benchmark

`npm run build && node benchmark/gate-sharing.mjs`, ABBA (A = off, B = on), 2 samples per side. It was measured on
`488ec03`, the same change before the rebase onto #174; #174 changes no path that this benchmark times.

| case                            | mode   | verdict | processes off → on | wall ms off → on | process ms off → on |
| ------------------------------- | ------ | ------- | ------------------ | ---------------- | ------------------- |
| two layers green                | traced | green   | 8 → 5              | 885 → 686        | 538 → 334           |
| two layers green                | wall   | green   | 8 → 5              | 818 → 654        | 478 → 299           |
| two layers with a new failure   | traced | red     | 8 → 5              | 878 → 703        | 535 → 339           |
| two layers with a new failure   | wall   | red     | 8 → 5              | 829 → 700        | 480 → 320           |
| two tools in one layer          | traced | green   | 12 → 7             | 1258 → 948       | 812 → 476           |
| two tools in one layer          | wall   | green   | 12 → 7             | 1195 → 948       | 741 → 440           |
| APOS benchmark suite (green)    | wall   | green   | 8 → 5              | 1399 → 982       | 1023 → 593          |
| APOS benchmark suite (red)      | wall   | red     | 8 → 5              | 1435 → 1021      | 1064 → 622          |
| APOS Vitest with copied modules | wall   | green   | 8 → 5              | 8199 → 13937     | 4360 → 3252         |

The script asserts the same plan, verdicts and check reasons between sides, and now asserts 8 → 5 for the
copied-modules case (it was 8 → 8 before this change).

**The copied-modules fixture is slower with sharing on.** Its two Vitest files run in well under a second, while every
eligible read now:

- checks out and copies `node_modules` before the lookup;
- fingerprints the tree: 244–258 ms for 156 MB;
- probes `npm --version`: 239–244 ms.

A shared read therefore costs more than the run it replaces. Sharing pays off only when a tool runs longer than about
1 s, as in the real repo above, where it saves about 3 minutes per shared read.

## Vitest and node_modules/.vite

- **Where it writes.** Vitest 4.1.12, the version in this repo, writes its results cache to
  `<cacheDir>/vitest/<hash>`, and Vite's `cacheDir` defaults to `node_modules/.vite`. `vitest.config.ts` does not set
  it.
- **Inside the gate it does not break sharing.** Each run writes only into its own copy, after that copy was
  fingerprinted. The measurement above shows this: the second reads matched the first.
- **In the main checkout it does.** Running Vitest there while a gate runs (or `npm install`) changes the source tree
  between consumers. Later consumers then get a different fingerprint and run independently. That is safe, but it saves
  nothing.
- **How a setup avoids it.** Move the cache out of `node_modules` with a top-level `cacheDir` in `vitest.config.ts`
  (for example `cacheDir: '.vitest-cache'`, ignored by Git), or turn the results cache off with `test.cache: false`.
  This repo does not change its config here; that is a separate decision.
