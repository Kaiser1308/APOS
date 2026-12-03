# APOS

**Let agents build. Keep the evidence.**

APOS is an assurance layer for AI-built software. It runs configured checks on the exact commits a Lead submits, records the results, and leaves scope and closure decisions with the Human.

Use your own agents and orchestrator. APOS checks their deliveries; it does not start, wake or watch agents.

[Get started](#get-started) · [How it works](#how-it-works) · [Operating guide](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md) · [CLI reference](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#cli-reference)

![APOS workflow: Human approves and selects a Goal; Lead plans, Tester locks tests when configured, agents deliver commits; APOS gates the exact commit; Human decides whether to close after a green gate.](https://raw.githubusercontent.com/Kaiser1308/APOS/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/assets/workflow.gif)

Human approves and selects → Lead plans → tests and code → APOS checks the commit → Human decides whether to close. A failed check sends the work back for revision; this diagram shows the green path. Test locking requires a setup that declares tests.

## Get started

Documentation links require network access and follow GitHub `main` unless pinned to a commit; they may differ from an installed build. The operating guide and workflow image are pinned so they remain available with this README.

Requires **Node.js 24+ and Git**. APOS is an early beta; the npm package is private. Start from source, or use a locally built tarball as described in the [installation guide](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#install). The [release guide](https://github.com/Kaiser1308/APOS/blob/main/docs/release-beta.md) describes a proposed public prerelease, not a published download.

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

The draft is a starting point, not an approved gate. Follow the [setup guide](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md) to edit and commit it, probe the tools, and have the Human approve that exact setup. For the first delivery, use the [Solo walkthrough](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#quick-start), including its Goal and plan examples. Human approval, selection and closure are explicit decisions.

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

The gate reports **green**, **red**, **needs-human** or **unverifiable**. An agent saying “done” is not a gate result.

## What you can verify

- **Delivery evidence:** checks tied to exact commits, stored logs, and an assurance table showing what ran and what was confirmed manually.
- **Acceptance protection:** configured test locks, scope guards and test infrastructure checks; exceptions remain visible in the record.
- **Review feedback:** remarks are advice; a review can block a delivery with a test that fails for a reason in the code.
- **Project workflows:** Solo and Multi-WP deliveries, bug fixes, hotfixes, removals, dependency maintenance and characterization of existing behavior.
- **Local visibility:** `apos ui` opens a read-only project view; `apos inbox` lists Human decisions and notices. An append-only, hash-chained event log supports replay and integrity checks.

Explore [delivery flows](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#delivery-flows), [reviews](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#reviews), [mutation testing](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#mutation), [the web UI](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#web-ui) and [worked demos](https://github.com/Kaiser1308/APOS/blob/main/docs/demo.md).

## Read the evidence honestly

### What the evidence does not prove

A green gate establishes that the configured checks passed. It does not establish that the criteria or tests cover every requirement or defect. Test locking depends on the pinned setup; unsupported checks can remain unverified. Characterization captures existing behavior, including possible defects.

APOS assumes a **single host and a trusted user**. Human confirmations prevent accidental decisions; they are not authentication. Caller names and delegated approval explanations are recorded claims. A hash chain detects log inconsistency; it does not authenticate who wrote the events or prevent a trusted local process from rewriting history.

See the [trust model](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#trust-model), [assurance table](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#the-assurance-table), [limits](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#limits) and [what the evidence does not prove](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#what-the-evidence-does-not-prove). Before changing versions, read the [state and compatibility guidance](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#configuration-and-state); reinstalling an older package does not undo newer events or migrations.

### Mixed APOS versions

For diagnostics that direct you here, follow [Mixed APOS versions and controller-home migration](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#mixed-apos-versions).

### Controller state recovery

For legacy controller-state diagnostics, follow [Controller state recovery](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#controller-state-recovery).

## Documentation

| Start here                    | Reference                                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install, onboard and deliver  | [Operating guide](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md) · [Project setup](https://github.com/Kaiser1308/APOS/blob/main/docs/setup.md) · [Tool catalog](https://github.com/Kaiser1308/APOS/blob/main/docs/catalog.md)                                                    |
| Inspect results and integrate | [Demos](https://github.com/Kaiser1308/APOS/blob/main/docs/demo.md) · [JSON integration](https://github.com/Kaiser1308/APOS/blob/main/docs/json-integration.md) · [Gate environment](https://github.com/Kaiser1308/APOS/blob/main/docs/gate-environment.md)                                                                        |
| Understand the design         | [v3 design (Vietnamese)](https://github.com/Kaiser1308/APOS/blob/main/docs/superpowers/specs/2026-11-22-apos-v3-design.md) · [Safety cases](https://github.com/Kaiser1308/APOS/blob/main/docs/fault-injection.md) · [Legacy archive](https://github.com/Kaiser1308/APOS/blob/main/docs/archive/)                                  |
| Contribute                    | [Development commands and layout](https://github.com/Kaiser1308/APOS/blob/a58f16ac77ab89f9ec664570e5da03595d827d8e/docs/guide.md#development) · [Conventions](https://github.com/Kaiser1308/APOS/blob/main/AGENTS.md) · [Architecture conventions](https://github.com/Kaiser1308/APOS/blob/main/docs/architecture/conventions.md) |

For local development, run `npm ci` and the checks appropriate to your change; CI verifies the required checks before merge. `npm run check` runs the full quality suite.
