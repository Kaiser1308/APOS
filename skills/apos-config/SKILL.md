---
name: apos-config
description: Configure APOS for a project - write, edit, probe and hand over for approval the setup file (.apos/project.yaml) that decides what every APOS gate runs. Use when bringing a repo into APOS, adding or changing a tool or layer, or deciding whether a tool may set shareInGate.
apos-contract: 3
---

# Configuring APOS for a project

The setup (`.apos/project.yaml`) is the only thing that decides what the gate runs. You may draft, edit, commit and probe it. **Approving it is the Human's decision** (`apos setup approve`): never run it, and never pass `--on-behalf` unless the Human agreed to exactly that approval somewhere you can cite.

Wherever this says `apos ...`, run the APOS command you were given (`node "<path>/cli.js" --repo "<repo>"`) in its place. Read the [setup guide](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md) for the full schema and the [tool table](https://github.com/Kaiser1308/APOS/blob/main/docs/catalog.md#a-tool) for tool fields. These links follow GitHub `main`, so check them against the installed version when it matters.

## The flow

1. `apos init`, once per repo. It creates an empty setup and installs the role skills.
2. `apos setup draft [--part <name>=<dir>[:<stack>]]...` writes an uncommitted draft from the stack catalog. Read every printed note:
   - a part whose stack it could not name stays empty and says so;
   - each tool gets a `shareInGate` line, explained below.
3. Edit the draft, then **commit** it. The setup is judged from a commit, never from the working tree.
4. `apos setup probe --commit <sha>` runs every tool in a clean worktree at that commit. Fix every `FAIL` and probe again.
   - A layer reported `none` (no tests) is approvable only as low assurance, and only by the Human (`--baseline-missing`).
5. Hand the Human the probed commit sha and the probe output. They run `apos setup approve --commit <sha>`.
   - Editing the setup after its probe means a new commit and a new probe.
6. Goals pin the latest approved version at `goal approve`. A running Goal keeps its version; see [changing the setup between Goals](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md#changing-the-setup-between-goals).

## The file, in short

- **`parts`**: one per technology, each with a distinct `root` and its own `layers`.
- **`system`**: layers that span parts.
- **`floor`**: the layers per stage (`submit`, `integrate`, `close`).
- **`triggers`**: pull a layer to an earlier stage, on a changed path or a Goal flag.
- **`needsHuman` and `forbid`**: path patterns, relative to the part's root, that the package gate holds or refuses.
- **`tests`**: where tests live and how a failure or a load error reads. Keep what the draft copied from the catalog, and add your test infrastructure files to `infra`.
- **A tool**: `id`, `command`, and `format` (`junit`, `apos-json`, `sarif`, `metric`, `exit`), plus optional:
  - `{report}` in the command, or `report`;
  - `runOne`, which proves a single test can run alone; the probe checks it;
  - `when: flag:<name>`;
  - `runs` (1–5): delivery runs before a test layer is judged;
  - `failOn` and `reportExitCodes` for `sarif`;
  - `threshold` for `metric`;
  - `shareInGate`.
- **Timeouts** are not a setup field: a tool gets the runner's limit (10 minutes by default). Make slow tools faster or split them; don't count on a long limit.

## shareInGate: when it is safe

`shareInGate: true` lets later reads of the same tool, commit and side **within one gate** reuse one run instead of starting it again. APOS still checks, for every read, that the effective environment, runtime, spawned command and dependency tree match. When anything differs, the read runs independently. A wrong `shareInGate` can cost time, but it cannot make a gate pass on a run it did not prove.

Turn it on only when all of these hold. The draft does this for you, and both `draft` and `probe` print why each tool qualifies or not:

- **Format**: `junit` or `apos-json`.
- **Command**: plain words, quoted words and paths inside the checkout. No `&&`, pipes, braces such as `"**/*.{a,b}.ts"`, `$VARIABLES`, or absolute or `../` paths.
- **Dependencies**: none, committed, or `node_modules` copied from the main checkout. Projects prepared with `npm ci` never share.
- **External state**: the tool must not read files outside the checkout and its dependencies that can change during a gate, such as `~/.npmrc`, global caches or `/tmp`. APOS cannot see those. If it does, leave the field off.

Removing the field turns sharing off. Details are in [the setup guide's shareInGate section](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md).

## Common mistakes

- Probing or approving an uncommitted edit. The probe and the approval read the commit you name.
- A tool that depends on an earlier tool's output, such as `dist/`. Each tool runs in its own fresh worktree, so chain them in one command (`npm run build && node dist/x.js`). That chained tool cannot share.
- A tool that only works in your shell: a missing PATH entry, an environment variable it needs, or a service that isn't running. The probe's clean worktree shows it, so fix it there rather than in your terminal.
- A `runOne` that runs more than one test, or a different test: the probe fails it. Vitest needs the anchored `-t "^{name|spaced|regex}$"` form from the catalog.
- A broad `tests.paths` without `infra`. A package could then add a `conftest.py` or a Vitest setup file that hides a failing locked test.
- Running Vitest or `npm install` in the main checkout while a gate runs. This changes the copied tree (`node_modules/.vite`) and stops sharing. Setting Vite's `cacheDir` outside `node_modules` avoids it.
- Editing `.apos/project.yaml` inside a delivery. The gate refuses it (`APOS-PROTECTED`). Setup changes go through draft, probe and approve between Goals.
