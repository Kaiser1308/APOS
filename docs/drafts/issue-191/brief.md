# Source A: GitHub issue 191, verbatim body

## Context

APOS 0.1.0-beta.2. Each gate check runs in an isolated clone with no installed dependencies, and only npm is auto-prepared. For a pnpm workspace, checks fail red for missing tooling even though CI and local runs are green, until every check script self-installs pnpm + dependencies.

Observed (FactoryMesh GOAL-012, gate attempt 1): two light checks (CHK-2/CHK-3) went red because they assumed CHK-1's `pnpm install` persisted across checks. Fixed in code by making each script self-install — which every project must now duplicate, and which makes each check slower (install repeated per isolated clone).

#70 (closed) documented that checks must be self-contained. This issue is the remaining tooling gap behind it: the self-install burden itself.

## Ask

One of:

- Auto-prepare based on the lockfile present (`pnpm-lock.yaml` → corepack/pnpm, `yarn.lock` → yarn, `package-lock.json` → npm), or
- Run a project-declared prepare step once per gate and share its result across checks.

Either removes per-check install duplication and a class of environment-red gates that say nothing about the code.

## Evidence

FactoryMesh intervention 4 environment note + acceptance report: https://github.com/jayer1308/factorymesh/blob/main/docs/interventions.md and https://github.com/jayer1308/factorymesh/blob/main/docs/acceptance-report.md (public repo).


# Source B: dispatch, verbatim task

Continue the investigation you completed for https://github.com/Kaiser1308/APOS/issues/191. Draft the proposed APOS Goal and Human brief from your real gate evidence and recommended scope. Stay in your existing worktree. Verify the supported Goal/plan draft syntax and current APOS repo setup through read-only inspection; distinguish what is committed on the main branch from what is confirmed approved in APOS. Do not create a new approval or simulate authority on the real project. The deliverable is a Human-ready Goal draft (brief, structured file where supported, pre-approval QA-style self-check, and instructions with exact next approval/pinning inputs), not a runtime change. Do not push, open a PR, or execute APOS Human commands.

Use the smallest useful first scope: a declared preparation for pnpm workspace checks with pinned manager and frozen lock, and npm compatibility. Consider separating the basic dependency preparation contract from reuse of prepared artifacts if safe materialization cannot be proven in that first scope. Capture the exact boundary and explain which of #191's outcomes it delivers. Include Yarn's separate observed reproduction and specify any deferred support rather than labelling the whole issue fixed. Write observable acceptance criteria for real gate, exact base/delivery isolation, retry after failure, independent final locked tests, and measured whole-gate costs. Keep existing tool-result sharing rules. Respect existing journal/setup and test locks. Give independent Tester a clear acceptance brief and propose timing protocol (no threshold based on noisy measurements). Identify the setup version/hash candidate and command to confirm it through existing commands; if no authoritative setup state is accessible, state exactly which evidence is missing and the smallest non-Human step to collect it. Report the absolute paths, baseline, scoped decision and open questions via worker_done. Do not poll or send repeated unchanged status.

# Source C: Owner decision and Lead follow-up

Owner chose “Làm pnpm trước” on item 106, event e2397.

Update the existing brief, structured Goal and acceptance evidence plan to resolve the recorded scope decision: approved declared pnpm preparation in each isolated workspace, frozen lock, clear failure if the exact approved manager is unavailable, no implicit manager download or lifecycle scripts in the first scope. Treat the latter operating defaults as Lead recommendations to include explicitly in the final Goal, not as separately clicked decisions. Preserve network behavior required to fetch frozen dependencies without expanding setup trust, disclose any platform assumption, keep npm and locked gate semantics, and leave Yarn and cross-check prepared artifact reuse outside this first Goal. Correct unrealistic or dangling exclusions without inventing a follow-up Goal that exists; use the current schema's appropriate disposition and keep issue #191 open beyond this scope. Keep real package-gate acceptance and the before/after measurement protocol, with exact stage and checks in approved setup v1, and distinguish independent acceptance execution from tool result sharing. Remove the resolved scope blocker, validate ready-for-PM-draft with production parser and relevant checks, and supply a brief QA review can use. Do not self-certify as independent QA.
Lead verified in the authoritative APOS controller using `apos --repo /home/kaiser/Projects/APOS setup show`: approved setup v1, SHA-256 929386167e4845fd09cb727c3e250b35ab9dc40e79f50d1174d073aae5fb9add, approval commit 0c7ed0a8a248181aba54c07ad2f267e08558a2ef. Current GitHub main after PR #193 is 6438fffab118f5802f4407b15612095a383e2a52. Use it as the proposed code base; fetch/read origin/main in your existing worktree if necessary, preserve or copy drafts to scratch before any checkout update. Do not edit the owner checkout or write to the real APOS journal. No Human commands, source code, acceptance test code, push or PR in this drafting handoff. Report via worker_done with absolute draft file paths, schema-validation evidence, any actual remaining decision, and the recommended exact subsequent Lead commands.

# Source D: Lead PM dispositions for QA F1–F5 and P1–P6

Owner decision item 106 e2397 is “Làm pnpm trước”; the exact operating defaults below are Lead recommendations for Human approval of the Goal, not additional owner clicks. Keep first-scope no lifecycle scripts and no implicit manager installation, explicitly limit automatic preparation to packages whose necessary artifacts are available without install-time scripts, and show an actionable limitation in preparation diagnostics/docs without claiming reliable detection of every dependency that needs a script; existing explicit check-managed workflows stay available outside this approved declaration. Require exactly one valid pnpm declaration when opted in; absence preserves existing behavior; malformed/empty/duplicate/conflicting declaration or missing frozen lock rejected clearly, no implicit selection. Keep shape a Lead design detail. For offline/denial/unavailable frozen dependency on a cache miss, non-green preparation diagnostic, no dependent checks, retry clean after access restored, under existing network/registry authorization. Bind paired whole-package evidence, separate final-close timing/count and applicable setup-v1 stage check sets to AC-6/check, no speed threshold. Separate new preparation-specific assertions from existing npm and gate invariants with proof labels, as QA requested. Keep no artifact reuse and no Yarn in this Goal.
