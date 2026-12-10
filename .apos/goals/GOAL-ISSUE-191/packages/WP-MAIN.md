# WP-MAIN v1: A project can declare pinned pnpm workspace preparation once in its approved setup and run isolated gate checks without duplicating installation commands.

```json
{
  "id": "WP-MAIN",
  "goalId": "GOAL-ISSUE-191",
  "goalVersion": 2,
  "version": 1,
  "owner": "lead",
  "outcome": "A project can declare pinned pnpm workspace preparation once in its approved setup and run isolated gate checks without duplicating installation commands.",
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
  "dependencies": [],
  "interfaces": [
    "EXEC-ISSUE-191@v2"
  ],
  "acceptance": [
    {
      "id": "AC-1",
      "text": "For a script-independent pnpm workspace with exactly one valid approved declaration, each isolated gate execution prepares its checkout without per-check self-install.",
      "goalAcceptanceId": "AC-1",
      "checkIds": [
        "CHK-1"
      ]
    },
    {
      "id": "AC-2",
      "text": "The new pnpm preparation uses the target commit and preserves isolation between check invocations.",
      "goalAcceptanceId": "AC-2",
      "checkIds": [
        "CHK-1"
      ]
    },
    {
      "id": "AC-3",
      "text": "Failed pnpm preparation prevents dependent checks and a later attempt retries cleanly.",
      "goalAcceptanceId": "AC-3",
      "checkIds": [
        "CHK-1"
      ]
    },
    {
      "id": "AC-4",
      "text": "A pnpm-prepared fixture retains locked acceptance execution and eligible sharing rules at package and close stages.",
      "goalAcceptanceId": "AC-4",
      "checkIds": [
        "CHK-1"
      ]
    },
    {
      "id": "AC-5",
      "text": "Existing npm preparation and isolation remain compatible.",
      "goalAcceptanceId": "AC-5",
      "checkIds": [
        "CHK-1"
      ]
    },
    {
      "id": "AC-6",
      "text": "Record comparable whole-gate costs and install/tool counts without imposing a timing threshold.",
      "goalAcceptanceId": "AC-6",
      "checkIds": [
        "CHK-2"
      ]
    },
    {
      "id": "AC-7",
      "text": "Existing independent locked gate execution, isolation and tool-result sharing remain unchanged without the pnpm declaration.",
      "goalAcceptanceId": "AC-7",
      "checkIds": [
        "CHK-1"
      ]
    }
  ],
  "integration": "Solo: the package is the whole Goal",
  "paths": [
    "src/cli.ts",
    "src/domain/project-setup*.ts",
    "src/domain/setup-*.ts",
    "src/app/gate-workspace*.ts",
    "src/app/gate-command-runner*.ts",
    "src/app/gate-service*.ts",
    "src/app/layer-runner*.ts",
    "src/app/pinned-setup*.ts",
    "src/app/setup-probe*.ts",
    "src/app/setup-draft*.ts",
    "src/app/*prepar*.ts",
    "src/cli/commands/setup-flow.ts",
    "src/cli/test-lock-wiring.ts",
    "src/e2e/issue-191*.ts",
    ".apos/goals/GOAL-ISSUE-191/tests.json",
    "docs/setup.md",
    "src/cli/context.ts",
    "src/store/journal.ts"
  ],
  "stubPaths": [
    "src/cli.ts",
    "src/app/gate-service.ts",
    "src/cli/context.ts",
    "src/cli/test-lock-wiring.ts",
    "src/store/journal.ts"
  ]
}
```
