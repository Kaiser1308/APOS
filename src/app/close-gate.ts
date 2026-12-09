import { riskExecutionIdentity } from '../domain/risk-evidence.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { finishRiskRuntime, riskProblem } from './risk-runtime.js';
import { newEvent } from './events.js';
import { UserError } from '../domain/errors.js';
import { attemptKey, sourceDigest, summarizeGate, type GateReport } from '../domain/gate.js';
import type { CommitInspector } from '../ports/commit-inspector.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { AssuranceService } from './assurance-service.js';
import { historicalResult, type HistoricalCheck } from './historical-gate.js';

/**
 * The layers of the close stage, on the commit the Goal was verified on. Recorded as its own event: the Goal is already
 * `verified`, so no delivery gate can be. Without a setup there are no layers and nothing is recorded.
 */
export function recordCloseGate(
  store: GoalRepository,
  goalId: string,
  repoPath: string,
  deps: {
    assurance?: Pick<AssuranceService, 'layerChecks'> & Partial<Pick<AssuranceService, 'prepareRisk'>>;
    inspector: CommitInspector;
    shell: string;
    artifactRoot: string;
    now: () => string;
    expectedGoalEventsDigest?: string;
    historical?: HistoricalCheck;
  },
): GateReport | undefined {
  const events = store.events(goalId);
  const eventIds = events.map(event => event.id);
  if (deps.expectedGoalEventsDigest && deps.expectedGoalEventsDigest !== sourceDigest(JSON.stringify(eventIds)))
    throw new UserError('Goal history changed since close was confirmed; confirm and run close again');
  const state = store.getGoal(goalId);
  if (state?.status !== 'verified' || !state.verifiedCommit)
    throw new UserError('A verified Goal is required for the close stage');
  if (!deps.assurance && !state.risk) return undefined;
  const head = state.verifiedCommit;
  const history = deps.historical?.(goalId, head);
  const planBase = state.proposal?.baseCommit;
  const base = state.testLock?.commit ?? planBase;
  let changedFiles: string[] = [];
  let changedReadable = false;
  if (planBase) {
    try {
      changedFiles = deps.inspector.files(repoPath, head, planBase);
      changedReadable = true;
    } catch (error) {
      if (!state.risk) throw error;
    }
  }
  const risk = state.risk
    ? deps.assurance?.prepareRisk?.(state, {
        events,
        phase: 'close',
        scope: goalId,
        head,
        ...(planBase && changedReadable ? { knownDiff: { base: planBase, head, paths: changedFiles } } : {}),
        executionIdentity: riskExecutionIdentity(state.proposal ?? { id: 'unknown', version: 0 }),
      })
    : undefined;
  const layered =
    risk?.problem || !deps.assurance
      ? { checks: [], layers: { stage: 'close' as const, runs: [], skipped: [] } }
      : deps.assurance.layerChecks(state, {
          stage: 'close',
          scope: goalId,
          head,
          base,
          changed: changedFiles,
          riskTools: risk?.prepared?.assessment.tools,
        });
  if (!layered.layers) {
    const noSetup =
      !state.risk && !risk?.problem && !risk?.prepared && !layered.checks.some(check => check.checkId === 'APOS-RISK');
    if (noSetup && !history) return undefined;
    layered.layers = { stage: 'close', runs: [], skipped: [] };
    if (!noSetup) layered.checks.push(riskProblem('risk layer plan unavailable'));
  }
  const finished = risk?.prepared ? finishRiskRuntime(risk.prepared, layered.layers) : undefined;
  if (state.risk && !risk) layered.checks.push(riskProblem('risk assessment machinery unavailable'));
  if (risk?.problem) layered.checks.push(risk.problem);
  layered.checks.push(...(finished?.checks ?? []));
  if (history) layered.checks.push(historicalResult(history));
  const report: GateReport = {
    gateId: `GATE-${randomUUID()}`,
    goalId,
    goalVersion: state.spec.version,
    sourceSha256: state.spec.source.sha256,
    baseCommit: base ?? head,
    deliveryCommit: head,
    attemptKey: attemptKey(state),
    ...(state.setupVersion === undefined ? {} : { setupVersion: state.setupVersion }),
    phase: 'close',
    ...(history
      ? {
          historicalViolations: history.violations,
          historicalDigest: history.digest,
          historicalUsed: history.used,
          historicalGit: history.gitProof,
        }
      : {}),
    layers: layered.layers,
    ...(finished ? { riskAssessment: finished.evidence } : {}),
    changedFiles,
    environment: { platform: process.platform, shell: deps.shell, node: process.version },
    checks: layered.checks,
    result: summarizeGate(layered.checks),
    at: deps.now(),
  };
  const dir = join(deps.artifactRoot, goalId, report.gateId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
  store.append(
    newEvent(
      goalId,
      'close-gate-recorded',
      {
        ...report,
        expectedGoalEventsDigest: sourceDigest(JSON.stringify(eventIds)),
        ...(history
          ? {
              expectedHistoricalDigest: history.digest,
              expectedHistoricalCommit: history.commit,
              expectedHistoricalGit: history.gitProof,
            }
          : {}),
      },
      deps.now(),
    ),
  );
  return report;
}
