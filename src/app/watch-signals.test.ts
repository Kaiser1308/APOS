import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SqliteStore } from '../store/sqlite.js';
import { spec } from '../domain/fixtures.test-support.js';
import { OrcaRuntime } from '../runtime/orca/adapter.js';
import { watchDispatch } from './watch.js';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../runtime/fixtures/orca-1.4.265/${name}.json`, import.meta.url), 'utf8'));
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('supervision using captured Orca 1.4.265 signals', () => {
  async function observe(
    shown: Record<string, unknown>,
    messages: unknown[],
    dispatchId: string,
    draft = '',
    idle = '2m ago',
    elapsed = 120_000,
    compact?: Record<string, unknown>,
  ) {
    const dir = mkdtempSync(join(tmpdir(), 'apos-signals-watch-'));
    dirs.push(dir);
    const store = SqliteStore.open(join(dir, 'state.sqlite'));
    store.append({ id: 'goal', goalId: spec.id, type: 'goal-drafted', data: spec, at: new Date(0).toISOString() });
    const calls: string[][] = [];
    const runtime = new OrcaRuntime(args => {
      calls.push(args);
      if (args[0] === 'terminal') return { terminal: { draft, tail: ['not interpreted'] } };
      if (args[1] === 'check') return { messages };
      if (args.includes('--compact')) return compact ?? { activity: 'idle', lastActivity: idle };
      return shown;
    });
    await watchDispatch(store, runtime, () => elapsed, {
      goalId: spec.id,
      dispatchId,
      runId: 'run',
      repoPath: dir,
      role: 'worker',
      handoffHint: 'handoff',
      since: new Date(0).toISOString(),
    });
    const notices = store
      .events(spec.id)
      .filter(e => e.type === 'human-notified')
      .map(e => e.data as { kind?: string });
    store.close();
    expect(calls.some(args => args[0] === 'terminal' && args[1] === 'send')).toBe(false);
    return notices.map(n => n.kind);
  }
  const full = () => fixture('worker-show-full').result as Record<string, unknown>;
  it('reports an unobserved start, reconstructed from Orca worker-start source', async () => {
    // Orca 1.4.265 source: C:/Users/thien/AppData/Local/Programs/orca/resources/app.asar.unpacked/out/cli/orchestration/workers/worker-start-agent-view.js:8
    const shown = full();
    (shown.worker as Record<string, unknown>).stage = 'turn_start_unobserved';
    expect(await observe(shown, [], 'ctx_4198479649aa')).toContain('stalled');
  });
  it('reports real input_accepted only when dispatch and idle ages are both overdue', async () => {
    // Full and concise captures belong to the same live dispatch; the capture itself is working.
    const shown = full();
    const concise = fixture('worker-show').result as Record<string, unknown>;
    expect((shown.worker as Record<string, unknown>).stage).toBe('input_accepted');
    expect(concise.activity).toBe('working');
    expect(await observe(shown, [], 'ctx_4198479649aa', '', '2m ago', 120_000, concise)).not.toContain('stalled');
    expect(await observe(shown, [], 'ctx_4198479649aa', '', 'unknown')).not.toContain('stalled');
    expect(await observe(shown, [], 'ctx_4198479649aa', '', '59s ago')).not.toContain('stalled');
    expect(await observe(shown, [], 'ctx_4198479649aa', '', '2m ago', 59_999)).not.toContain('stalled');
    expect(await observe(shown, [], 'ctx_4198479649aa', '', '1m ago', 60_000)).toContain('stalled');
  });
  it('reports quota and stop escalations', async () => {
    expect(await observe(full(), [fixture('escalation-quota')], 'ctx_d14ba59ed017')).toContain('agent-exhausted');
    expect(await observe(full(), [fixture('escalation-stop-1')], 'ctx_d14ba59ed017')).toContain('stopped-without-done');
  });
  it('reports attention and worker question', async () => {
    const ask = fixture('worker-show-ask').result as Record<string, unknown>;
    const inbox = fixture('inbox-ask').result as { messages: unknown[] };
    expect(await observe(ask, [], 'ctx_c1635b447125')).toContain('waiting-on-human');
    expect(await observe(full(), inbox.messages, 'ctx_c1635b447125')).toContain('waiting-on-human');
  });
  it('reports the draft field and retains the idle safety net', async () => {
    const shown = full();
    (shown.worker as Record<string, unknown>).stage = 'running';
    expect(await observe(shown, [], 'ctx_4198479649aa', 'unsent brief')).toContain('stalled');
    expect(await observe(shown, [], 'ctx_4198479649aa', '', '15m ago')).toContain('owner-idle');
  });
});
