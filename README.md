# APOS

> [!WARNING]
> **Development is paused as of 2026-12-14.** (Vi: *APOS tạm dừng phát triển từ 2026-12-14.*)
>
> - **Status:** no new features. Open issues and PRs are left as they are; no response is guaranteed.
> - **Why:** real benchmarks (docmost; gitea-v2, 3 Go stages) showed the current gate workflow is much slower (about 5–8x wall time, ~2x quota) than a lightweight workflow (Superpowers) without proportionally better quality. A gate can also go green on a repo that does not compile when the setup scope is narrow ([#200](https://github.com/Kaiser1308/APOS/issues/200), see also [#201](https://github.com/Kaiser1308/APOS/issues/201), [#202](https://github.com/Kaiser1308/APOS/issues/202)).
> - **Worth keeping:** QA before code, independently written and locked acceptance tests, and blind review by a different model. The multi-layer Goal/gate engine is the expensive part.
> - **Using it now:** `main` still runs as before, at your own risk. If you use it, add a repo-wide build/typecheck step to your setup yourself.

<picture>
  <source media="(prefers-reduced-motion: reduce) and (max-width: 600px)" srcset="https://raw.githubusercontent.com/Kaiser1308/APOS/14e1c6b610c7c3c9c79052471a9826aa80844041/docs/assets/hero-b/mobile.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/Kaiser1308/APOS/14e1c6b610c7c3c9c79052471a9826aa80844041/docs/assets/hero-b/desktop.png">
  <source media="(max-width: 600px)" srcset="https://raw.githubusercontent.com/Kaiser1308/APOS/14e1c6b610c7c3c9c79052471a9826aa80844041/docs/assets/hero-b/mobile.gif">
  <img src="https://raw.githubusercontent.com/Kaiser1308/APOS/14e1c6b610c7c3c9c79052471a9826aa80844041/docs/assets/hero-b/desktop.gif" alt="APOS — Proof. Before trust. An illustrated evidence press: fixture commit 60713440b8 is blocked for a boundary defect; corrected commit e5bdbca45b is bound to checks and logs. Configured checks pass. The separate Human decision remains pending.">
</picture>

APOS runs configured checks on the exact commits your agents deliver, records the evidence, and leaves scope and closure decisions with the Human. Use your own agents and orchestrator; APOS does not start, wake or watch agents.

The press is a physical metaphor: APOS binds recorded evidence to the exact revision, ready for Human judgment. Green means the configured checks passed, not complete coverage or automatic closure.

[Static hero](https://raw.githubusercontent.com/Kaiser1308/APOS/14e1c6b610c7c3c9c79052471a9826aa80844041/docs/assets/hero-b/desktop.png) · [Mobile static hero](https://raw.githubusercontent.com/Kaiser1308/APOS/14e1c6b610c7c3c9c79052471a9826aa80844041/docs/assets/hero-b/mobile.png) · [Artwork source and export](https://github.com/Kaiser1308/APOS/blob/14e1c6b610c7c3c9c79052471a9826aa80844041/docs/assets/hero-b/README.md)

[Get started](#get-started) · [See the evidence](#inspect-the-evidence) · [How it works](#how-it-works) · [Operating guide](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md) · [CLI reference](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#cli-reference)

## See it catch a bug

An order placed **exactly 30 days ago** should still be cancellable. An agent delivers `>=` where the rule needs `>`. The configured checks catch it.

![A 16.5-second real CLI capture, with edited timing: an illustrative agent says done; APOS checks fixture commit 60713440b8 and returns red because locked test AC-2 rejects the exactly-30-days boundary; the comparison changes from greater-than-or-equal to greater-than; new commit e5bdbca45b passes the configured checks. The final frame retains both full hashes for Human inspection; the Goal is verified, not closed.](https://raw.githubusercontent.com/Kaiser1308/APOS/6ac584284f70aa54ddcbd5ffe3a05ca8bfe34858/docs/assets/proof.gif)

**Red → fix → green:** `60713440b8` fails the locked boundary test (1 failed, 7 passed); `e5bdbca45b` passes all 8 tests in that check. Both verdicts retain exact commits and logs. This is an isolated, reproducible `ts-orders` fixture, not owner project state. The agent claim is illustrative; commands and results are real excerpts with edited timing.

[Static final frame](https://raw.githubusercontent.com/Kaiser1308/APOS/6ac584284f70aa54ddcbd5ffe3a05ca8bfe34858/docs/assets/proof-static.png) · [Full commands, hashes and reproduction](https://github.com/Kaiser1308/APOS/blob/6ac584284f70aa54ddcbd5ffe3a05ca8bfe34858/docs/assets/proof/README.md) · [Red log](https://github.com/Kaiser1308/APOS/blob/6ac584284f70aa54ddcbd5ffe3a05ca8bfe34858/docs/assets/proof/red.txt) · [Green log](https://github.com/Kaiser1308/APOS/blob/6ac584284f70aa54ddcbd5ffe3a05ca8bfe34858/docs/assets/proof/green.txt)

## Inspect the evidence

![Current APOS read-only UI with synthetic records: a compact requirement list remains on the left while selected criterion and check evidence appears on the right, with log/source links and a return action. A passing boundary check, missing shipped-order evidence and pending Human acceptance are shown separately.](https://raw.githubusercontent.com/Kaiser1308/APOS/b5ae69a6b700970e818946618272ca705da2707d/docs/assets/beta2-ui/evidence.png)

Start with the compact requirement list, select a requirement, read its acceptance criterion and scoped check evidence, then follow the exact recorded log or source and return to the same requirement. Technical details stay available when needed. Missing, stale and unknown evidence remains visible rather than becoming a pass.

This is an **actual capture of the merged UI with synthetic API records**, not the execution record of the proof demo above. [Requirement overview and capture recipe](https://github.com/Kaiser1308/APOS/blob/b5ae69a6b700970e818946618272ca705da2707d/docs/assets/beta2-ui/README.md) · [Full overview image](https://raw.githubusercontent.com/Kaiser1308/APOS/b5ae69a6b700970e818946618272ca705da2707d/docs/assets/beta2-ui/requirements.png). The original demo's [recorded gate reports](https://github.com/Kaiser1308/APOS/blob/6ac584284f70aa54ddcbd5ffe3a05ca8bfe34858/docs/assets/proof/gates.json) and [historical UI capture](https://raw.githubusercontent.com/Kaiser1308/APOS/6ac584284f70aa54ddcbd5ffe3a05ca8bfe34858/docs/assets/proof-ui.png) remain available.

A mapped requirement is not proof of coverage; a passing check is not complete coverage; a verified Goal is not Human acceptance or closure. The UI reads recorded evidence and makes no decisions or controller changes.

## Get started

Documentation links require network access and follow GitHub `main` unless pinned to a commit; they may differ from an installed build. The operating guide and visual assets are pinned so they remain available with this README, including in a locally packed installation.

Requires **Linux, Node.js 24+, Git and npm** for the prerelease. The npm package is private; runtime dependencies need npm cache or registry access. **[0.1.0-beta.3 is available as a Linux prerelease](https://github.com/Kaiser1308/APOS/releases/tag/v0.1.0-beta.3).** Download the [tarball](https://github.com/Kaiser1308/APOS/releases/download/v0.1.0-beta.3/apos-0.1.0-beta.3.tgz) and [SHA256SUMS](https://github.com/Kaiser1308/APOS/releases/download/v0.1.0-beta.3/SHA256SUMS), or browse [GitHub Releases](https://github.com/Kaiser1308/APOS/releases). Windows product support is deferred.

Download both beta.3 assets into one directory, then run:

```bash
sha256sum -c SHA256SUMS
npm install --prefix /path/to/apos-install ./apos-0.1.0-beta.3.tgz
/path/to/apos-install/node_modules/.bin/apos --version
/path/to/apos-install/node_modules/.bin/apos --help
```

Compare the digest with a separately trusted value when authenticity matters; checksums are not signatures. To update, stop APOS processes, back up project/controller state, and install the new tarball at the same prefix. Reinstalling older binaries does not reverse migrations or journal events. See the [installation guide](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#install) and [release verification procedure](https://github.com/Kaiser1308/APOS/blob/main/docs/release-beta.md).

To build from source:

```bash
git clone https://github.com/Kaiser1308/APOS.git
cd APOS
npm ci
npm run build
node dist/cli.js --help
```

Initialize an existing Git project, using its actual path:

```bash
node dist/cli.js --repo /path/to/project init
node dist/cli.js --repo /path/to/project skills-check
```

`init` creates the project configuration, installs role skills, and adds managed instructions to `AGENTS.md` and `CLAUDE.md`. It commits the APOS setup and eligible instruction files; files with your existing uncommitted edits are left for you to commit. `skills-check` compares installed agent entrypoints with the selected skills without changing them.

For a shared `apos` command, run `npm link` from this built checkout. Then draft the target project's checks:

```bash
apos --repo /path/to/project setup draft
```

To inspect an initialized project, serve its read-only UI on an available loopback port and open the URL printed by the CLI:

```bash
apos --repo /path/to/project ui --port 0
```

Use the installed package's full CLI path instead of `apos` if it is not on PATH. Press Ctrl+C to stop the server.

The draft is a starting point, not an approved gate. Follow the [setup guide](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md) to edit and commit it, probe the tools, and have the Human approve that exact setup. For the first delivery, use the [Solo walkthrough](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#quick-start), including its Goal and plan examples. Human approval, selection and closure are explicit decisions.

### Bring your agent

Assign a role explicitly and give the agent the Goal ID and relevant paths. For example:

> You are the APOS Lead for this project. Read `AGENTS.md`, `.apos/skills/lead.md` and `.apos/skills/_core/execute.md`, then the selected Goal's `source.md`, `goal.md`, and execution and package documents when present. Report missing context before acting. Leave Human decisions to the Human.

Use the matching `pm`, `tester`, `worker` or `reviewer` instructions for other roles. A handoff prompt does not prove an agent read or followed it. See [agent onboarding](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md#starting-an-agent-session) for the full handoff contract.

## How it works

| Responsibility                                  | What happens                                                                                                                                       |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Human + PM: define the outcome**              | Preserve the source brief, map requirements to acceptance criteria, approve scope and budget, and select the Goal.                                 |
| **Lead: choose the approach**                   | Plan Solo or Multi-WP delivery and name the base commit. The Human does not approve the technical plan.                                            |
| **Tester + Worker: build against the contract** | When configured, lock acceptance tests that fail for the right reason before implementation. Deliver commits containing the test lock.             |
| **APOS: run the gate**                          | Run configured command checks in fresh detached worktrees of the submitted commit, compare with the base where applicable, and record the verdict. |
| **Human: decide closure**                       | Inspect the evidence and close only on the last green gate's commit, optionally merging it.                                                        |

The gate reports **green**, **red**, **needs-human** or **unverifiable**. An agent saying “done” is not a gate result. Human approval and selection precede delivery; Human closure follows inspection of green evidence. See the [green-path workflow diagram](https://raw.githubusercontent.com/Kaiser1308/APOS/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/assets/workflow.gif). Test locking requires a setup that declares tests.

## What you can verify

- **Delivery evidence:** checks tied to exact commits, stored logs, and an assurance table showing what ran and what was confirmed manually.
- **Acceptance protection:** configured test locks, scope guards and test infrastructure checks; exceptions remain visible in the record.
- **Review feedback:** remarks are advice; a review can block a delivery with a test that fails for a reason in the code.
- **Project workflows:** Solo and Multi-WP deliveries, bug fixes, hotfixes, removals, dependency maintenance and characterization of existing behavior.
- **Local visibility:** `apos ui` serves a read-only project view; `apos inbox` lists Human decisions and notices. An append-only, hash-chained event log supports replay and integrity checks.

Explore [delivery flows](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#delivery-flows), [reviews](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#reviews), [mutation testing](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#mutation), [the web UI](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#web-ui) and [worked demos](https://github.com/Kaiser1308/APOS/blob/main/docs/demo.md).

## Read the evidence honestly

### What the evidence does not prove

A green gate establishes that the configured checks passed. It does not establish that the criteria or tests cover every requirement or defect. Test locking depends on the pinned setup; unsupported checks can remain unverified. Characterization captures existing behavior, including possible defects.

APOS assumes a **single host and a trusted user**. Human confirmations prevent accidental decisions; they are not authentication. Caller names and delegated approval explanations are recorded claims. A hash chain detects log inconsistency; it does not authenticate who wrote the events or prevent a trusted local process from rewriting history.

See the [trust model](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#trust-model), [assurance table](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#the-assurance-table), [limits](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#limits) and [what the evidence does not prove](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#what-the-evidence-does-not-prove). Before changing versions, read the [state and compatibility guidance](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#configuration-and-state); reinstalling an older package does not undo newer events or migrations.

### Mixed APOS versions

For diagnostics that direct you here, follow [Mixed APOS versions and controller-home migration](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#mixed-apos-versions).

### Controller state recovery

For legacy controller-state diagnostics, follow [Controller state recovery](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#controller-state-recovery).

## Documentation

| Start here                    | Reference                                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install, onboard and deliver  | [Operating guide](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md) · [Project setup](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md) · [Tool catalog](https://github.com/Kaiser1308/APOS/blob/main/docs/catalog.md)                                                    |
| Inspect results and integrate | [Demos](https://github.com/Kaiser1308/APOS/blob/main/docs/demo.md) · [JSON integration](https://github.com/Kaiser1308/APOS/blob/main/docs/json-integration.md) · [Gate environment](https://github.com/Kaiser1308/APOS/blob/main/docs/gate-environment.md)                                                                        |
| Understand the design         | [v3 design (Vietnamese)](https://github.com/Kaiser1308/APOS/blob/main/docs/superpowers/specs/2026-11-22-apos-v3-design.md) · [Safety cases](https://github.com/Kaiser1308/APOS/blob/main/docs/fault-injection.md) · [Legacy archive](https://github.com/Kaiser1308/APOS/blob/main/docs/archive/)                                  |
| Contribute                    | [Development commands and layout](https://github.com/Kaiser1308/APOS/blob/6d6d699204dd8762a63d4e1bf1ca2c04225ef057/docs/guide.md#development) · [Conventions](https://github.com/Kaiser1308/APOS/blob/main/AGENTS.md) · [Architecture conventions](https://github.com/Kaiser1308/APOS/blob/main/docs/architecture/conventions.md) |

For local development, run `npm ci` and the checks appropriate to your change; CI verifies the required checks before merge. `npm run check` runs the full quality suite.
