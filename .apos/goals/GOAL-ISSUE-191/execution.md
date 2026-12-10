# EXEC-ISSUE-191 v2: solo-direct

One owner delivers declared pinned pnpm preparation per isolated workspace, in coordinated stages after independent Tester lock: validate pinned setup, thread its declared configuration to probe, command and layer workspaces, execute only the exact available manager with frozen lock and no scripts, report failure before dependent commands, and preserve npm and existing sample sharing. Network access remains within existing project authority; prepared artifacts never cross checks. Independently review and run the real package and close evidence before Human outcome. The approved setup has one optional root dependencyPreparation mapping with manager: pnpm and version: an exact installed version. Use the same contract in CLI, probe, and isolated gate fixtures. Existing src/cli.ts remains byte-identical in the Tester commit. For independent close-stage coverage use the existing exported GateService.runClose with the real assurance wiring and isolated journal, without calling outcome close; declared preexisting entry paths remain unchanged in the Tester commit.

```json
{
  "id": "EXEC-ISSUE-191",
  "version": 2,
  "goalId": "GOAL-ISSUE-191",
  "goalVersion": 2,
  "mode": "solo-direct",
  "approach": "One owner delivers declared pinned pnpm preparation per isolated workspace, in coordinated stages after independent Tester lock: validate pinned setup, thread its declared configuration to probe, command and layer workspaces, execute only the exact available manager with frozen lock and no scripts, report failure before dependent commands, and preserve npm and existing sample sharing. Network access remains within existing project authority; prepared artifacts never cross checks. Independently review and run the real package and close evidence before Human outcome. The approved setup has one optional root dependencyPreparation mapping with manager: pnpm and version: an exact installed version. Use the same contract in CLI, probe, and isolated gate fixtures. Existing src/cli.ts remains byte-identical in the Tester commit. For independent close-stage coverage use the existing exported GateService.runClose with the real assurance wiring and isolated journal, without calling outcome close; declared preexisting entry paths remain unchanged in the Tester commit.",
  "risks": [
    "Setup pinning and preparation failure must apply to Goal command checks, setup probe and layer tools without reading mutable delivery setup.",
    "Workspace links, Windows process behavior and npm fallback may compromise isolation or mistakenly alter old behavior.",
    "No implicit manager download, no scripts, no expanded trust, and no cross-check preparation or new tool-result sharing.",
    "Preexisting Goal locks and test-infrastructure baselines are protected; any intersection must be resolved through existing authority.",
    "Potential shared setup/risk files with issue 192 require fresh scope and ancestry reconciliation before proposing and locking.",
    "The application close-stage seam is an exported internal module declared by HOW, not a documented stable public package API; its fixture must wire real assurance and pinning, not a fake verdict."
  ],
  "baseCommit": "6438fffab118f5802f4407b15612095a383e2a52",
  "sourceSha256": "c5cbea5f1e9328b4c51a75a946ac98867413db77f6ec275a833ad6fa1dc2272d",
  "estimatedCost": {
    "wallMinutes": 200
  },
  "rationale": "One accountable implementation slice spans setup contract, workspace preparation and gate wiring with a single shared isolation boundary; splitting these dependent changes would multiply integration risk without an independent deliverable.",
  "sharedPaths": [
    "src/domain/project-setup.ts",
    "src/domain/setup-codec.ts",
    "src/app/setup-probe.ts",
    "src/app/gate-workspace.ts"
  ],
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
  ],
  "entries": [
    "src/cli.ts",
    "src/app/gate-service.ts",
    "src/cli/context.ts",
    "src/cli/test-lock-wiring.ts",
    "src/store/journal.ts"
  ],
  "acceptanceMapping": [
    {
      "acceptanceId": "AC-1",
      "verification": "CHK-1; independently locked public CLI L2: declaration, manager, frozen lock, script and trust boundaries; real Linux pnpm gate evidence."
    },
    {
      "acceptanceId": "AC-2",
      "verification": "CHK-1; independently locked L2 public CLI gate proves exact base/delivery and per-check isolation for declared pnpm."
    },
    {
      "acceptanceId": "AC-3",
      "verification": "CHK-1; independently locked L2 public CLI gate proves preparation failure, no dependent execution, and fresh recovery."
    },
    {
      "acceptanceId": "AC-4",
      "verification": "CHK-1; independently locked L2 real package/close pnpm journey preserves required independent locked samples and existing result sharing."
    },
    {
      "acceptanceId": "AC-5",
      "verification": "CHK-1; independently locked L2 stays-green public CLI npm copy, fresh install and failure regression."
    },
    {
      "acceptanceId": "AC-6",
      "verification": "CHK-2 manual review: three ABBA blocks whole package-submit and separate final-close costs, counts, setup-v1 stage checks, logs, exact inputs; no speed threshold."
    },
    {
      "acceptanceId": "AC-7",
      "verification": "CHK-1; independently locked L2 stays-green public CLI locked acceptance, isolation and existing sharing rules."
    }
  ],
  "verificationStrategy": "Independent Tester commits only new isolated L2 acceptance tests and tests.json before any implementation; src/cli.ts is the existing public entry, never altered as a stub. Confirm twice the right base failures and stays-green invariants, then lock. Deliver on the locked commit; run targeted checks, setup-v1 full package gate and separate final close with locked tests, followed by independent review and Human manual timing confirmation. Preserve preexisting locks and test-infrastructure baselines; no waiver of floors, risk or proof."
}
```
