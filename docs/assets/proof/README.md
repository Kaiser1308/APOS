# Proof in Motion: source and reproduction

This is a disposable `examples/ts-orders` project, captured using APOS source
`c689e4cbe44bd92bdd608be44470b26404981915` on Linux with Node 24.23.0,
Git, and the repository's locked Vitest 4.1.12 dependencies. No owner project,
owner Goal, or owner controller home was read or changed.

## Inspect the captured evidence

| Record | Exact commit | Result |
| --- | --- | --- |
| Locked tests and stub | `7bcf540d947382ae6b051c2067e0528d796e5552` | Three acceptance tests locked |
| Buggy delivery | `60713440b878c642887af414bbf4b5d1392127c4` | Red, exit 1; exactly-30-days cancellation rejected |
| Corrected delivery | `e5bdbca45b75a4364d32dbaf87924b68044b5d9b` | Green, exit 0; Goal verified, not closed |

- [Full command transcript](transcript.json): actual arguments, exit codes, stdout and stderr. The original demo's path normalization replaces disposable and APOS checkout paths with `<tmp>`, `<repo>` and `<apos>` in stdout. Arguments retain original paths and full hashes.
- [Gate reports](gates.json): configured checks, layer selection, warnings, log references and SHA-256 digests.
- [Red terminal log](red.txt) and [green terminal log](green.txt): byte-for-byte copies of the gate's `CHK-1` logs, including real test runner output and exact delivery hashes. Their SHA-256 values are in the reports.
- [Event journal](events.ndjson): original hash-chained Goal events, including test locking and both gate reports. Absolute paths refer to the disposable capture on this machine; this is not a portable controller backup.
- [Git bundle](fixture.bundle): all fixture branches and commits, including the locked tests. [Actual fix diff](fix.diff): one boundary comparison changes from `>=` to `>`.

The submit gate runs `CHK-1` (`npx vitest run`), the locked-test, inventory,
infrastructure and scope checks, plus configured L1/L2 layers. Eight tests pass
in the green `CHK-1` log. L0 is absent from the setup. Close-stage checks,
including the benchmark, have **not** run. The visible warning says the old
shipped-order rule has no test. Green does not prove complete coverage.

## Reproduce the run

From this checkout, with Node.js 24+ and Git:

```bash
npm ci
npm run build
node scripts/capture-readme-proof.mjs
```

The last line prints `kept: /tmp/apos-demo-ts-orders-...`. Substitute that actual
directory below (the exporter deliberately accepts only disposable `/tmp`
ts-orders captures):

```bash
node scripts/export-readme-proof.mjs /tmp/apos-demo-ts-orders-REPLACE
python3 scripts/render-readme-proof.py
```

The capture wrapper derives a temporary module from the existing checked demo,
asserts the expected source markers, skips the test-tampering and later review
branches, and stops after the first green submission and `goal show`. It removes
the temporary module even on failure. Fixture setup/Goal approval and selection
use the demo's explicit `--on-behalf demo` attribution inside isolated
`APOS_HOME` and `APOS_ARTIFACTS`. It never calls `outcome close`.

Reruns produce new commit hashes (setup timestamps), UUIDs, paths, timings and
log digests. Those differences are expected; the exporter and renderer use the
new run's actual values. To inspect the **captured** commits without rerunning:

```bash
git clone docs/assets/proof/fixture.bundle /tmp/apos-proof-inspect
git -C /tmp/apos-proof-inspect show 60713440b878c642887af414bbf4b5d1392127c4:src/cancel.ts
git -C /tmp/apos-proof-inspect diff 60713440b878c642887af414bbf4b5d1392127c4 e5bdbca45b75a4364d32dbaf87924b68044b5d9b
```

## Capture the existing UI

Use the capture's actual temp path, then open the printed localhost URL with
Orca's browser. Select `GOAL-001`, then its existing **gates** tab:

```bash
APOS_HOME=/tmp/apos-demo-ts-orders-REPLACE/home node dist/cli.js --repo /tmp/apos-demo-ts-orders-REPLACE/repo ui --port 4317
```

`../proof-ui.png` is an unaltered Orca browser screenshot at 1100×620 CSS pixels,
with the UI's existing dark theme. It shows the actual awaiting-outcome notice,
verified Goal, exact green commit, passing checks, log links and coverage warning.
The existing UI includes Vietnamese labels; these are preserved, not translated
or replaced with invented controls. The surrounding README is English.
Use `orca viewport --page PAGE --width 1100 --height 620` followed by
`orca screenshot --page PAGE` and copy that PNG to `docs/assets/proof-ui.png`.
The relative-age clock will differ. Stop the local UI process after capture.

## Render the motion and static identity

Optional authoring dependencies: Python 3, Pillow 12.1.1 and DejaVu Sans/Mono
fonts in `/usr/share/fonts/truetype/dejavu`. Install Pillow in a separate authoring
environment if needed; no runtime/package dependencies were added.

The GIF is a typeset terminal capture: command and verdict/test-log excerpts are
drawn from the real run, wrapped for readability. The one-word agent claim is
explicitly illustrative. The code change is excerpted from the real diff, with
its trailing `throw` omitted. Captions are editorial, not CLI output. Durations
are edited: 2 / 2.5 / 4 / 2 / 3 / 3 seconds, **16.5 seconds total**, six frames,
640×560, one play, no loop extension, flashing or moving text. It rests on an
evidence summary; `../proof-static.png` provides that frame separately. The
README supplies equivalent prose and complete alt text. GitHub accessibility
settings can disable animated-image autoplay; the content does not rely on it.

`scripts/render-readme-proof.py` also writes the static SVG hero. Its motif pairs
the same real delivery hashes and recorded verdicts. No JavaScript, CSS animation,
external font request or image generation is needed by the README.
