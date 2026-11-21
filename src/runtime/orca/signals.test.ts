import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseAgentSignals } from './parse.js';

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
  it('preserves optional signals and ignores unrelated or malformed mail', () => {
    expect(
      parseAgentSignals(
        {
          worker: { stage: 'turn_start_unobserved', draft: 'pending' },
          observation: { agentWait: { kind: 'question' }, waitingOnHuman: true },
        },
        [
          { type: 'status', payload: { failureKind: 'usageLimitReached', stopReason: 'finished' } },
          { type: 'escalation', payload: '{' },
        ],
      ),
    ).toEqual({
      stage: 'turn_start_unobserved',
      agentWait: { kind: 'question' },
      waitingOnHuman: true,
      draft: 'pending',
      stopReason: undefined,
      quotaExhausted: false,
    });
  });
});
