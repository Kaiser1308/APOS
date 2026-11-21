import { newEvent } from './events.js';
import type { GoalState } from '../domain/transitions.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { RuntimeAdapter } from '../ports/runtime.js';
import type { Role, RuntimeProfile } from '../domain/runtime-refs.js';

/** Minutes an unsettled dispatch may sit idle before the Human is told (the same quiet spell as the controller's idle watchdog). */
export const OWNER_IDLE_MINUTES = 15;

/** The agent a dispatch runs: the profile APOS asked for, else what Orca says it launched; undefined when neither says. */
export async function dispatchAgent(
  runtime: RuntimeAdapter,
  dispatchId: string,
  requested?: { agent?: string },
): Promise<string | undefined> {
  if (requested?.agent) return requested.agent;
  try {
    return (await runtime.launchReceipt?.(dispatchId))?.agent ?? undefined;
  } catch {
    return undefined;
  }
}

/** Compatibility for planning Lead supervision: quota is now reported by the controller from escalation mail. */
export async function exhaustedAgent(
  runtime: RuntimeAdapter,
  input: { dispatchId: string; terminal?: string; requested?: { agent?: string }; idleMinutes?: number },
): Promise<{ agent?: string; message: string } | undefined> {
  void runtime;
  void input;
  return undefined;
}

export const exhaustedNote = (role: Role, agent: string | undefined, message: string, handoffHint: string) =>
  `the ${role} agent${agent ? ` (${agent})` : ''} has stopped on an error: "${message}". Move its work to another agent on the same worktree: \`${handoffHint}\` (this also makes that agent the ${role} profile; or omit \`--agent\` for a fresh session with the same agent).`;

/**
 * Orca reports an agent that ran out of quota itself, as an escalation on the Run (seen live 2026-11-14: subject
 * "Agent hit an error: Codex hit its usage limit.", body with "Details from the agent: You’ve hit your usage limit…").
 * Returns the agent's own line, else the subject; undefined for any other message.
 */
export function quotaEscalation(message: { type?: string; subject?: string; body?: string }): string | undefined {
  // Orca's own shape only: agents send their own escalations too, and may well talk about rate limits.
  if (message.type !== 'escalation' || !/^Agent hit an error: .*\b(usage limit|quota)\b/i.test(message.subject ?? ''))
    return undefined;
  const details = /Details from the agent:\s*(.+)/.exec(message.body ?? '')?.[1]?.trim();
  return details || (message.subject ?? '').replace(/^Agent hit an error:\s*/, '').trim();
}

/** The owner a dispatch belongs to in this Goal, and the handoff that moves it; undefined when it is none of them. */
export function ownerOf(
  state: GoalState,
  dispatchId: string,
): { role: Role; requested?: { agent?: string; model?: string }; packageId?: string; handoffHint: string } | undefined {
  const goalId = state.spec.id;
  const runtimeRef = state.runtimeRef;
  if (runtimeRef?.dispatchId === dispatchId || state.lead?.current === dispatchId)
    return {
      role: 'lead',
      requested: runtimeRef?.dispatchId === dispatchId ? runtimeRef.requested : state.lead?.ref.requested,
      handoffHint: `apos handoff ${goalId} --agent <other>`,
    };
  for (const item of Object.values(state.packages ?? {})) {
    const ref = item.runtimeRef;
    if (ref?.dispatchId === dispatchId)
      return {
        role: 'worker',
        requested: ref.requested,
        packageId: item.spec.id,
        handoffHint: `apos handoff ${goalId} --package ${item.spec.id} --agent <other>`,
      };
  }
  if (state.reviewDispatch?.dispatchId === dispatchId)
    return {
      role: 'reviewer',
      requested: state.reviewDispatch.requested,
      handoffHint: `apos handoff ${goalId} --reviewer --agent <other>`,
    };
  return undefined;
}

/** Records one agent-exhausted notice per dispatch; false when it was already recorded. */
export function recordExhausted(
  store: GoalRepository,
  now: () => number,
  input: {
    goalId: string;
    dispatchId: string;
    role: Role;
    agent?: string;
    model?: string;
    packageId?: string;
    message: string;
    handoffHint: string;
  },
): boolean {
  const seen = store
    .events(input.goalId)
    .some(
      item =>
        item.type === 'human-notified' &&
        (item.data as { kind?: string }).kind === 'agent-exhausted' &&
        (item.data as { dispatchId?: string }).dispatchId === input.dispatchId,
    );
  if (seen) return false;
  store.append(
    newEvent(
      input.goalId,
      'human-notified',
      {
        kind: 'agent-exhausted',
        goalId: input.goalId,
        dispatchId: input.dispatchId,
        role: input.role,
        ...(input.packageId ? { packageId: input.packageId } : {}),
        agent: input.agent,
        model: input.model,
        message: input.message,
        note: exhaustedNote(input.role, input.agent, input.message, input.handoffHint),
      },
      new Date(now()).toISOString(),
    ),
  );
  return true;
}

/**
 * Observe official signals and report each condition once; retain the idle watchdog as a fallback.
 */
export async function watchDispatch(
  store: GoalRepository,
  runtime: RuntimeAdapter,
  now: () => number,
  input: {
    goalId: string;
    dispatchId: string;
    runId: string;
    repoPath: string;
    terminal?: string;
    role: Role;
    requested?: RuntimeProfile | { agent?: string; model?: string };
    packageId?: string;
    /** Default OWNER_IDLE_MINUTES; null leaves idle reporting to the caller. */
    idleNoticeMinutes?: number | null;
    handoffHint: string;
    since?: string;
  },
): Promise<string[]> {
  let observation: Awaited<ReturnType<RuntimeAdapter['inspect']>>;
  try {
    const messages = await runtime.checkRun?.(input.runId).catch(() => undefined);
    observation = await runtime.inspect(
      {
        runId: input.runId,
        taskId: '',
        dispatchId: input.dispatchId,
        owner: 'lead',
        repoPath: input.repoPath,
      },
      messages?.messages,
    );
  } catch {
    return [];
  }
  const idleMinutes = observation.idleMinutes;
  const signals = observation.agentSignals;
  const seen = (kind: string) =>
    store
      .events(input.goalId)
      .some(
        item =>
          item.type === 'human-notified' &&
          (item.data as { kind?: string }).kind === kind &&
          (item.data as { dispatchId?: string }).dispatchId === input.dispatchId,
      );
  const record = (data: Record<string, unknown>) =>
    store.append(
      newEvent(
        input.goalId,
        'human-notified',
        {
          goalId: input.goalId,
          dispatchId: input.dispatchId,
          role: input.role,
          ...(input.packageId ? { packageId: input.packageId } : {}),
          ...data,
        },
        new Date(now()).toISOString(),
      ),
    );
  if (signals?.quotaExhausted && !seen('agent-exhausted')) {
    const agent = await dispatchAgent(runtime, input.dispatchId, input.requested);
    recordExhausted(store, now, {
      ...input,
      agent,
      model: input.requested?.model,
      message: 'Orca reported usage limit reached',
    });
    return [`${input.role} ${input.dispatchId} out of quota; Human notified`];
  }
  if (signals?.stopReason && !seen('stopped-without-done')) {
    record({ kind: 'stopped-without-done', note: `Orca reported stop reason: ${signals.stopReason}` });
    return [`${input.role} ${input.dispatchId} stopped without done; Human notified`];
  }
  if (signals?.waitingOnHuman || signals?.agentWait) {
    if (seen('waiting-on-human')) return [];
    record({ kind: 'waiting-on-human', note: 'The agent is waiting for human input.' });
    return [`${input.role} ${input.dispatchId} waiting on human; Human notified`];
  }
  if (
    (signals?.stage === 'turn_start_unobserved' ||
      (signals?.stage === 'input_accepted' &&
        input.since !== undefined &&
        now() - Date.parse(input.since) >= 60_000 &&
        idleMinutes !== undefined &&
        idleMinutes >= 1) ||
      (typeof signals?.draft === 'string' && signals.draft.trim().length > 0)) &&
    !seen('stalled')
  ) {
    record({ kind: 'stalled', note: 'The agent turn has not started or its brief remains unsent.' });
    return [`stalled ${input.dispatchId}; Human notified`];
  }
  if (seen('agent-exhausted') || idleMinutes === undefined) return [];
  const threshold = input.idleNoticeMinutes === undefined ? OWNER_IDLE_MINUTES : input.idleNoticeMinutes;
  if (threshold === null || idleMinutes < threshold || seen('owner-idle')) return [];
  const minutes = Math.round(idleMinutes);
  record({
    kind: 'owner-idle',
    idleMinutes: minutes,
    note: `the ${input.role}${input.packageId ? ` of ${input.packageId}` : ''} has been idle for ${minutes} min without reporting worker_done; it may have died (wrong model, auth, crash, quota). Check the terminal in Orca or \`orca orchestration worker-show --dispatch ${input.dispatchId}\`, then \`${input.handoffHint}\` (or omit \`--agent\` for a fresh session with the same agent), \`apos execution abandon-intent\` or \`apos outcome stop\`.`,
  });
  return [`${input.role} ${input.dispatchId} idle ${minutes} min; Human notified`];
}
