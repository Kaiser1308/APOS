import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { spec } from '../domain/fixtures.test-support.js';
import { closeLayerProblems } from '../domain/close-gate.js';
import type { GoalState } from '../domain/transitions.js';
import type { ProjectSetup } from '../domain/project-setup.js';
import type { GoalRepository } from '../ports/goal-repository.js';
import type { CommitInspector } from '../ports/commit-inspector.js';
import { LayerGate } from './layer-gate.js';
import type { ToolRunner } from './layer-runner.js';
import { recordCloseGate } from './close-gate.js';

const setup = (mutation = false): ProjectSetup => ({
  schemaVersion: 2,
  parts: {
    app: {
      root: 'app',
      needsHuman: [],
      forbid: [],
      layers: {
        L5: [
          {
            id: 'bench',
            format: 'metric',
            command: 'bench {changed}',
            metric: 'score',
            threshold: { op: '>=', value: 80 },
            ...(mutation ? { when: 'flag:mutation' } : {}),
          },
        ],
      },
    },
  },
  floor: { close: mutation ? ['L5'] : [] },
});
const criterion = (id: string, metric: string) => ({
  id,
  text: id,
  checkIds: [],
  proof: 'benchmark' as const,
  benchmark: { tool: 'app.L5.bench', metric, op: '>=' as const, value: 90 },
});
const state = (required = true): GoalState =>
  ({
    status: 'verified',
    verifiedCommit: 'abc',
    setupVersion: 1,
    proposal: { baseCommit: 'base' },
    spec: {
      ...spec,
      acceptance: required ? [criterion('AC-1', 'score'), criterion('AC-2', 'latency')] : [],
      flags: ['mutation'],
    },
  }) as GoalState;

describe('metric without eligible files', () => {
  it('records required metrics as unverifiable in close JSON and blocks close', () => {
    const dir = mkdtempSync(join(tmpdir(), 'apos-missing-metric-'));
    try {
      const run = vi.fn();
      const gate = new LayerGate({ loadSetup: () => setup(), runner: { run } as ToolRunner });
      const goal = state();
      const store = { events: () => [], getGoal: () => goal, append: vi.fn() } as GoalRepository;
      const report = recordCloseGate(store, 'G', '.', {
        assurance: { layerChecks: (s, input) => gate.run(s, input) },
        inspector: { files: () => ['other/change.ts'] } as CommitInspector,
        shell: 'sh',
        artifactRoot: dir,
        now: () => 'now',
      })!;
      const saved = JSON.parse(readFileSync(join(dir, 'G', report.gateId, 'report.json'), 'utf8'));
      expect(run).not.toHaveBeenCalled();
      expect(saved.result).toBe('unverifiable');
      expect(saved.changedFiles).toEqual(['other/change.ts']);
      expect(saved.checks.map((c: { status: string; metric?: object }) => [c.status, c.metric])).toEqual([
        ['unverifiable', undefined],
        ['unverifiable', undefined],
      ]);
      expect(closeLayerProblems({ ...goal, closeGate: saved })).not.toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('records optional mutation as skipped without a passing measurement', () => {
    const run = vi.fn();
    const gate = new LayerGate({ loadSetup: () => setup(true), runner: { run } as ToolRunner });
    const result = gate.run(state(false), {
      stage: 'close',
      scope: 'G',
      head: 'abc',
      base: 'base',
      changed: ['other/change.ts'],
    });
    expect(run).not.toHaveBeenCalled();
    expect(result.checks).toEqual([]);
    expect(result.layers?.skipped).toContainEqual(expect.stringContaining('app.L5.bench'));
  });

  it('does not skip a mutation tool that a benchmark requires', () => {
    const run = vi.fn();
    const gate = new LayerGate({ loadSetup: () => setup(true), runner: { run } as ToolRunner });
    const result = gate.run(state(), { stage: 'close', scope: 'G', head: 'abc', base: 'base', changed: [] });
    expect(run).not.toHaveBeenCalled();
    expect(result.checks).toHaveLength(2);
    expect(result.checks.every(check => check.status === 'unverifiable' && !check.metric)).toBe(true);
    expect(result.layers?.skipped.some(note => note.includes('app.L5.bench: skipped'))).toBe(false);
  });
});
