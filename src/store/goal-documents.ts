import { buildAssuranceReport, renderAssuranceText } from '../domain/assurance-report.js';
import type { GoalEvent, GoalState } from '../domain/transitions.js';
import type { DocumentUpdate } from './project-history.js';

/** The readable Goal record committed to the repo at milestones, rendered from controller state. Appetite never leaves the controller. */
export function goalDocuments(
  goalId: string,
  state: GoalState,
  events: readonly GoalEvent[],
  sourceText: string | undefined,
): DocumentUpdate[] {
  const docs: DocumentUpdate[] = [];
  const json = (value: unknown) => `\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`;
  docs.push({
    path: 'goal.md',
    content: `# ${goalId} v${state.spec.version}: ${state.spec.outcome}\n\nStatus: ${state.status}\n\n${json(state.spec)}`,
  });
  if (sourceText !== undefined) docs.push({ path: 'source.md', content: sourceText });
  if (state.proposal)
    docs.push({
      path: 'execution.md',
      content: `# ${state.proposal.id} v${state.proposal.version}: ${state.proposal.mode}\n\n${state.proposal.approach}\n\n${json(state.proposal)}`,
    });
  for (const item of Object.values(state.packages ?? {}))
    docs.push({
      path: `packages/${item.spec.id}.md`,
      content: `# ${item.spec.id} v${item.spec.version}: ${item.spec.outcome}\n\n${json(item.spec)}`,
    });
  const decisions = events
    .filter(item => item.type === 'decision-logged')
    .map(item => `- ${item.at} ${(item.data as { note: string }).note}`);
  if (decisions.length)
    docs.push({ path: 'decisions.md', content: `# Decisions for ${goalId}\n\n${decisions.join('\n')}\n` });
  if (state.reviews.length)
    docs.push({
      path: 'reviews.md',
      content: `# Reviews for ${goalId}\n\n${state.reviews.map(review => `- ${review.subject}${review.packageId ? ` ${review.packageId} v${review.packageVersion}` : ''}: **${review.result}** by ${review.reviewer} on ${review.commitRef} — ${review.note}`).join('\n')}\n`,
    });
  if (state.gate) {
    const gate = state.gate;
    docs.push({
      path: 'verification.md',
      content: `# ${goalId}: controller gate ${gate.result}\n\nBase ${gate.baseCommit} → delivery ${gate.deliveryCommit} (${gate.environment.shell}, ${gate.environment.node})\n\n${gate.checks.map(item => `- ${item.checkId}: **${item.status}** — ${item.reason}${item.newFailures.length ? ` (new: ${item.newFailures.join(', ')})` : ''}`).join('\n')}\n`,
    });
  }
  // The assurance table of a Goal pinned to a setup is part of its record, refreshed at every milestone.
  if (state.setupVersion !== undefined)
    docs.push({
      path: 'assurance.md',
      content: `# ${goalId}: mức bảo đảm\n\n\`\`\`\n${renderAssuranceText(buildAssuranceReport(state))}\n\`\`\`\n`,
    });
  return docs;
}
