import { z } from 'zod';
import type { GoalEvent } from './transitions.js';

const run = z.object({
  commit: z.string().min(1),
  logRef: z.string().min(1),
  logSha256: z.string().regex(/^[0-9a-f]{64}$/),
});
const report = z.object({
  gateId: z.string().min(1),
  goalId: z.string().min(1),
  checks: z.array(z.object({ checkId: z.string().min(1), base: z.array(run), delivery: z.array(run) })),
});

/**
 * The check runs a gate recorded in `event`. Only the controller's gate events count: other events (evidence, notices,
 * decisions) carry free-form data from callers, which must never be taken for a gate log. A report of another shape,
 * or for another Goal, records none.
 */
export function gateLogRuns(event: GoalEvent): z.infer<typeof run>[] {
  let data: unknown;
  if (event.type === 'gate-recorded' || event.type === 'close-gate-recorded') data = event.data;
  else if (event.type === 'package-gate-recorded') data = (event.data as { report?: unknown } | undefined)?.report;
  else return [];
  const parsed = report.safeParse(data);
  if (!parsed.success || parsed.data.goalId !== event.goalId) return [];
  return parsed.data.checks.flatMap(check => [...check.base, ...check.delivery]);
}
