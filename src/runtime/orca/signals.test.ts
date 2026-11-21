import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAgentSignals } from './parse.js';
import { OrcaRuntime } from './adapter.js';
import type { OrcaMessage } from '../../ports/runtime.js';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../fixtures/orca-1.4.265/${name}.json`, import.meta.url), 'utf8'));

describe('Orca 1.4.265 signals', () => {
  it('reads the captured full worker and quota and stop mail', () => {
    const shown = fixture('worker-show-full') as { result: unknown };
    expect(
      parseAgentSignals(shown.result, [
        fixture('escalation-quota'),
        fixture('escalation-stop-1'),
        fixture('escalation-stop-2'),
      ]),
    ).toEqual({
      stage: 'input_accepted',
      agentWait: undefined,
      waitingOnHuman: undefined,
      draft: undefined,
      stopReason: 'finished',
      quotaExhausted: true,
    });
  });
  it('recognizes input attention on an actual structured-worker question', () => {
    const shown = fixture('worker-show-ask') as { result: Record<string, unknown> };
    const inbox = fixture('inbox-ask') as { result: { messages: Array<{ type: string; payload: string }> } };
    expect(inbox.result.messages).toHaveLength(1);
    expect(inbox.result.messages[0].type).toBe('question');
    expect(JSON.parse(inbox.result.messages[0].payload)).toMatchObject({ dispatchId: 'ctx_c1635b447125' });
    expect(shown.result.projection).toMatchObject({ attention: { categories: ['input'], requiresAction: true } });
    expect(parseAgentSignals(shown.result)).toEqual({
      stage: 'input_accepted',
      agentWait: undefined,
      waitingOnHuman: true,
      draft: undefined,
      stopReason: undefined,
      quotaExhausted: false,
    });
  });
  it('recognizes a question only for its own dispatch', () => {
    const inbox = fixture('inbox-ask') as { result: { messages: unknown[] } };
    expect(parseAgentSignals({}, inbox.result.messages, 'ctx_c1635b447125').waitingOnHuman).toBe(true);
    expect(parseAgentSignals({}, inbox.result.messages, 'other').waitingOnHuman).toBeUndefined();
    expect(parseAgentSignals({}, inbox.result.messages).waitingOnHuman).toBeUndefined();
    expect(
      parseAgentSignals({}, [{ type: 'question', dispatch_id: 'ctx_c1635b447125' }], 'ctx_c1635b447125').waitingOnHuman,
    ).toBe(true);
  });
  it('reads the draft field through inspect without interpreting the screen tail', async () => {
    const shown = fixture('worker-show-full') as { result: Record<string, unknown> };
    const calls: string[][] = [];
    const runtime = new OrcaRuntime(args => {
      calls.push(args);
      if (args[0] === 'terminal') return { terminal: { draft: 'brief pending', tail: ['irrelevant'] } };
      return shown.result;
    });
    const ref = {
      runId: 'run',
      taskId: 'task',
      dispatchId: 'ctx',
      owner: 'lead' as const,
      repoPath: 'repo',
      terminal: 'term',
    };
    expect((await runtime.inspect(ref)).agentSignals?.draft).toBe('brief pending');
    expect(calls).toContainEqual(['terminal', 'read', '--terminal', 'term', '--screen']);
  });
  it('does not derive a draft from screen text or fail inspection when terminal reading fails', async () => {
    const shown = fixture('worker-show-full') as { result: Record<string, unknown> };
    const ref = {
      runId: 'run',
      taskId: 'task',
      dispatchId: 'ctx',
      owner: 'lead' as const,
      repoPath: 'repo',
      terminal: 'term',
    };
    const noDraft = new OrcaRuntime(args =>
      args[0] === 'terminal' ? { terminal: { tail: ['brief pending'] } } : shown.result,
    );
    expect((await noDraft.inspect(ref)).agentSignals?.draft).toBeUndefined();
    const unavailable = new OrcaRuntime(args => {
      if (args[0] === 'terminal') throw new Error('unavailable');
      return shown.result;
    });
    expect((await unavailable.inspect(ref)).state).toBe('live');
  });
  it('preserves optional signals and ignores unrelated or malformed mail', () => {
    expect(
      parseAgentSignals(
        {
          worker: { stage: 'turn_start_unobserved', draft: 'pending' },
          observation: { agentWait: { source: 'hook', reason: 'agent-interactive-prompt' }, waitingOnHuman: true },
        },
        [
          { type: 'status', payload: { failureKind: 'usageLimitReached', stopReason: 'finished' } },
          { type: 'escalation', payload: '{' },
        ],
      ),
    ).toEqual({
      stage: 'turn_start_unobserved',
      agentWait: { source: 'hook', reason: 'agent-interactive-prompt' },
      waitingOnHuman: true,
      draft: 'pending',
      stopReason: undefined,
      quotaExhausted: false,
    });
  });
  it('exposes worker and matching Run mail through inspect without consuming mail', async () => {
    const shown = fixture('worker-show-full') as { result: Record<string, unknown> };
    const quota = fixture('escalation-quota') as OrcaMessage;
    const stop = fixture('escalation-stop-1') as OrcaMessage;
    const calls: string[][] = [];
    const runtime = new OrcaRuntime(args => {
      calls.push(args);
      return shown.result;
    });
    const ref = {
      runId: 'run',
      taskId: 'task',
      dispatchId: 'ctx_d14ba59ed017',
      owner: 'lead' as const,
      repoPath: 'repo',
    };
    const observed = await runtime.inspect(ref, [quota, stop]);
    expect(observed.agentSignals).toMatchObject({
      stage: 'input_accepted',
      quotaExhausted: true,
      stopReason: 'finished',
    });
    const other = await runtime.inspect({ ...ref, dispatchId: 'other' }, [quota, stop]);
    expect(other.agentSignals).toMatchObject({ quotaExhausted: false, stopReason: undefined });
    expect(calls.every(args => args[1] === 'worker-show' || args[0] === 'terminal')).toBe(true);
  });
});
