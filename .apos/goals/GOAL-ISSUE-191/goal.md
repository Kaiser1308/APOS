# GOAL-ISSUE-191 v2: A project can declare pinned pnpm workspace preparation once in its approved setup and run isolated gate checks without duplicating installation commands.

Status: approved

```json
{
  "id": "GOAL-ISSUE-191",
  "version": 2,
  "outcome": "A project can declare pinned pnpm workspace preparation once in its approved setup and run isolated gate checks without duplicating installation commands.",
  "source": {
    "path": "/home/kaiser/orca/workspaces/APOS/apos-issue-191/docs/drafts/issue-191/brief.md",
    "sha256": "c5cbea5f1e9328b4c51a75a946ac98867413db77f6ec275a833ad6fa1dc2272d",
    "capturedAt": "2026-12-10T05:17:42.764Z",
    "origin": "Independent QA and PM refinement for issue 191, item 106"
  },
  "requirements": [
    {
      "id": "R-1",
      "sourceSpan": "Source A: Ask, first bullet; Source B: second paragraph, first two sentences; Source D: Lead PM dispositions",
      "text": "Project-declared pnpm preparation with pinned manager and frozen lock removes duplicated self-install from checks.",
      "disposition": "acceptance"
    },
    {
      "id": "R-2",
      "sourceSpan": "Source B: second paragraph, sentences 2 and 6; Source D: Lead PM dispositions",
      "text": "Exact commit and per-check isolation, safe retry, and independent locked final tests with existing result sharing.",
      "disposition": "acceptance"
    },
    {
      "id": "R-3",
      "sourceSpan": "Source B: second paragraph, first and sixth sentences; Source D: Lead PM dispositions",
      "text": "Preserve npm compatibility and measure whole-gate costs without a noisy threshold.",
      "disposition": "acceptance"
    },
    {
      "id": "R-4",
      "sourceSpan": "Source A: Ask, second bullet; Source B: second paragraph, sentences 2 and 3",
      "text": "Prepare once per gate and share prepared result to avoid repeated installation.",
      "disposition": "excluded",
      "exclusion": {
        "kind": "out-of-scope"
      },
      "exclusionReason": "Outside this first pnpm Goal; issue 191 remains open and no successor Goal is assumed."
    },
    {
      "id": "R-5",
      "sourceSpan": "Source A: Ask, first bullet; Source B: second paragraph, fourth sentence",
      "text": "Yarn workspace automatic or declared support.",
      "disposition": "excluded",
      "exclusion": {
        "kind": "out-of-scope"
      },
      "exclusionReason": "Outside this first pnpm Goal; issue 191 remains open and no successor Goal is assumed."
    },
    {
      "id": "R-6",
      "sourceSpan": "Source C: Lead follow-up, first paragraph; Source D: Lead PM dispositions",
      "text": "Use the exact approved pnpm version without implicit manager download or lifecycle scripts, retaining normal frozen dependency fetching under existing trust.",
      "disposition": "acceptance"
    },
    {
      "id": "R-7",
      "sourceSpan": "Source D: Lead PM dispositions, sentences 2–5",
      "text": "Restrict preparation to script-independent artifacts, reject invalid or ambiguous declarations and recover safely from denied frozen dependency fetches.",
      "disposition": "acceptance"
    }
  ],
  "scope": [
    "Declared pnpm preparation and per-execution isolated check workspaces",
    "Regression protection for existing npm preparation",
    "Evidence of real gate behavior and costs",
    "Existing registry and network configuration for frozen dependency fetch; no expanded setup trust"
  ],
  "exclusions": [
    "Cross-check or cross-gate reuse of prepared artifacts and once-per-gate installation are outside this Goal; issue 191 remains open",
    "Yarn support and lockfile auto-detection are outside this Goal",
    "Changes to tool-result sharing or authority are outside this Goal"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "For a script-independent pnpm workspace with exactly one valid approved declaration, each isolated gate execution prepares its checkout without per-check self-install.",
      "requirementIds": [
        "R-1",
        "R-6",
        "R-7"
      ],
      "examples": [
        {
          "input": "valid matching lock and manager",
          "expected": "checks run and report"
        },
        {
          "input": "missing manager or invalid frozen lock",
          "expected": "non-green, actionable preparation diagnostic"
        },
        {
          "input": "exact approved manager missing or version mismatched",
          "expected": "clear non-green preparation failure without downloading a manager"
        },
        {
          "input": "frozen registry dependency not cached",
          "expected": "fetch under existing project network and registry configuration"
        },
        {
          "input": "empty, malformed, duplicate or conflicting declaration, or absent frozen lock",
          "expected": "clear rejection with no implicit manager selection"
        },
        {
          "input": "required binary depends on postinstall",
          "expected": "no script executes; documented limitation and check-managed alternative, and missing binary is non-green"
        }
      ],
      "boundaries": [
        "The approved exact pnpm executable must already be available; missing or mismatched version produces a clear non-green preparation diagnostic.",
        "Frozen dependency retrieval may use the existing project registry and network configuration; no new credentials, trust overrides, manager bootstrap, or broadened network authority are introduced.",
        "Acceptance evidence targets Linux; other platforms are not claimed until separately tested.",
        "Automatic preparation is limited to packages whose required artifacts do not need install-time scripts; preparation diagnostics and docs state this limitation and point to existing explicit check-managed workflows outside the declaration.",
        "Do not promise detection of every dependency needing a script; missing script-generated artifacts may fail a check and must not be reported as a successful check.",
        "Opted-in setup accepts exactly one valid pnpm declaration with a frozen lock; malformed, empty, duplicate or conflicting declarations and missing lock are rejected clearly without implicit selection. Absence of the declaration retains current behavior."
      ],
      "prohibited": [
        "Do not run lifecycle scripts, implicitly download a package manager, silently change lockfiles, or treat preparation failure as success."
      ],
      "checkIds": [
        "CHK-1"
      ],
      "given": "A project setup approved and pinned for its Goal declares exact pnpm version and frozen lock preparation",
      "when": "a real package gate runs two checks and locked acceptance",
      "then": "For packages whose needed artifacts are available without install-time scripts, each check prepares its exact checkout with the approved available manager and frozen lock, without scripts or implicit manager download, and runs without self-install commands."
    },
    {
      "id": "AC-2",
      "text": "The new pnpm preparation uses the target commit and preserves isolation between check invocations.",
      "requirementIds": [
        "R-2"
      ],
      "examples": [
        {
          "input": "base says BASE; delivery says DELIVERY",
          "expected": "each check reads its own marker"
        },
        {
          "input": "first check mutates generated files",
          "expected": "second check does not see mutation"
        }
      ],
      "boundaries": [
        "Workspace links resolve within the recipient checkout; unmaterializable external links fail safely.",
        "The mapped test must require the new declaration to prepare the workspace and fail on the base specifically because declared pnpm preparation is unavailable."
      ],
      "prohibited": [
        "No shared mutable prepared tree or cross-commit result."
      ],
      "checkIds": [
        "CHK-1"
      ],
      "proof": "red-green",
      "given": "a pnpm-declared fixture with distinct base and delivery workspace package markers and two checks",
      "when": "the real gate runs both sides and repetitions",
      "then": "each sees its own commit and private changes from another check never appear"
    },
    {
      "id": "AC-3",
      "text": "Failed pnpm preparation prevents dependent checks and a later attempt retries cleanly.",
      "requirementIds": [
        "R-2",
        "R-7"
      ],
      "examples": [
        {
          "input": "failed first install, corrected next attempt",
          "expected": "fresh install then green"
        },
        {
          "input": "uncached frozen package is denied or unavailable",
          "expected": "non-green preparation diagnostic with useful phase and cause, no dependent check, fresh success after access is restored"
        }
      ],
      "boundaries": [
        "Timeout and exit failure are both reported.",
        "Allowed uncached fetch uses existing registry/network authorization; no new trust or credentials.",
        "Mapped new-behavior tests must fail on base for missing declared pnpm preparation rather than rely on a pre-existing generic timeout invariant."
      ],
      "prohibited": [
        "No reuse of partial or failed preparation; no retained reuse across gates."
      ],
      "checkIds": [
        "CHK-1"
      ],
      "proof": "red-green",
      "given": "an opted-in pnpm preparation encounters a partial install, timeout, offline registry, authorization denial or unavailable frozen dependency on a cache miss",
      "when": "a gate is run and later retried with the fault removed",
      "then": "first gate is non-green with phase and cause; retry performs fresh preparation and can pass"
    },
    {
      "id": "AC-4",
      "text": "A pnpm-prepared fixture retains locked acceptance execution and eligible sharing rules at package and close stages.",
      "requirementIds": [
        "R-2"
      ],
      "examples": [
        {
          "input": "one independent locked acceptance invocation fails",
          "expected": "gate is non-green"
        },
        {
          "input": "eligible same-input full-layer read",
          "expected": "existing eligible sharing applies only in its existing slot"
        }
      ],
      "boundaries": [
        "Locked acceptance independent sample executes as required even if another eligible consumer reuses a result; close stage follows its own floor.",
        "No claim that every tool invocation must be independent when existing sharing permits reuse.",
        "Mapped new-behavior test requires pnpm declaration and fails on base due to missing pnpm preparation; independently existing gate invariants are separately mapped to AC-7."
      ],
      "prohibited": [
        "Do not weaken locked test integrity or existing sample isolation."
      ],
      "checkIds": [
        "CHK-1"
      ],
      "proof": "red-green",
      "given": "a pnpm-declared fixture has locked acceptance and eligible or ineligible shareInGate tools",
      "when": "package submit and the final close gate run with the new preparation",
      "then": "The gate preserves required independent locked executions and existing independent sample slots; only previously eligible tool results share under existing keys and rules."
    },
    {
      "id": "AC-5",
      "text": "Existing npm preparation and isolation remain compatible.",
      "requirementIds": [
        "R-3"
      ],
      "examples": [
        {
          "input": "identical npm lock and safe modules",
          "expected": "isolated copy works"
        },
        {
          "input": "workspace link or changed lock",
          "expected": "fresh npm ci rather than stale copied dependencies"
        }
      ],
      "boundaries": [
        "Install scripts and unsafe links preserve current safeguards."
      ],
      "prohibited": [
        "No pnpm declaration silently changes npm projects."
      ],
      "checkIds": [
        "CHK-1"
      ],
      "proof": "stays-green",
      "given": "npm lockfile projects cover safe copied modules and fresh-install cases",
      "when": "real gate checks run with no pnpm declaration",
      "then": "existing safe copy, npm ci fallback, errors and sharing attestation remain effective"
    },
    {
      "id": "AC-6",
      "text": "Record comparable whole-gate costs and install/tool counts without imposing a timing threshold.",
      "requirementIds": [
        "R-3"
      ],
      "examples": [
        {
          "input": "three ABBA blocks on a warm cache",
          "expected": "six package-submit observations per mode with individual values, median and range, plus separate final-close time and counts"
        }
      ],
      "boundaries": [
        "Report cold-cache measurements separately if collected; no speed threshold or once-per-gate claim.",
        "Record setup v1 package-submit L0/L1/L2, final-close L0/L1/L2/L3, assurance and Goal checks and all applicable risk/path triggers as actually run.",
        "The Human brief specifies the detailed protocol; failure samples and separate cold-cache experiments are disclosed."
      ],
      "prohibited": [
        "Do not compare incomparable checkout commits or hide failures."
      ],
      "checkIds": [
        "CHK-2"
      ],
      "proof": "manual",
      "given": "matching fixture and exact controller, package-manager, machine and commit versions are recorded",
      "when": "baseline self-install and declared-preparation gates are each measured over repeated paired runs",
      "then": "Evidence records three ABBA blocks of comparable successful complete package-submit gates, six per mode, with wall time, install/tool counts, stages, verdicts, logs, cache and full input versions; separately records complete final-close stage time and counts and applicable setup-v1 checks, including triggers."
    },
    {
      "id": "AC-7",
      "text": "Existing independent locked gate execution, isolation and tool-result sharing remain unchanged without the pnpm declaration.",
      "requirementIds": [
        "R-2"
      ],
      "examples": [
        {
          "input": "an independent locked acceptance sample fails",
          "expected": "the applicable gate is non-green"
        },
        {
          "input": "eligible full-layer result in an existing eligible slot",
          "expected": "existing sharing rules and attribution remain unchanged"
        }
      ],
      "boundaries": [
        "Each mapped test exercises existing public behavior and must pass twice on base and delivery under setup v1."
      ],
      "prohibited": [
        "Do not weaken independent locked execution, existing isolation, or tool-result sharing restrictions."
      ],
      "checkIds": [
        "CHK-1"
      ],
      "proof": "stays-green",
      "given": "an existing setup without the pnpm declaration and a locked acceptance with eligible and ineligible shared samples",
      "when": "package and close stages execute",
      "then": "the same required independent samples, locked-test verdicts and existing sharing eligibility and isolation hold on base and delivery"
    }
  ],
  "checks": [
    {
      "id": "CHK-1",
      "kind": "command",
      "command": "npx vitest run src/e2e/issue-191-preparation.acceptance.test.ts",
      "expect": "pass",
      "runs": 1,
      "timeoutMs": 600000,
      "env": {}
    },
    {
      "id": "CHK-2",
      "kind": "manual",
      "procedure": "Review three ABBA blocks of comparable complete package-submit gates and separately measured final-close gate evidence, with exact setup-v1 stage checks and applicable triggers, against the protocol in the Human brief.",
      "expectedResult": "Six successful observations per mode with individual wall times, median and range, install/tool counts, inputs, caches, logs, verdicts and exact stage checks; separate final-close timing and counts; no speed threshold."
    }
  ],
  "dependencies": [],
  "priority": 1,
  "risk": {
    "level": "high",
    "reason": "Preparation changes affect the evidence and isolation of gate execution.",
    "tags": [
      "gate-rules",
      "setup-schema"
    ]
  }
}
```
