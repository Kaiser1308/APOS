import { expect, it, vi } from 'vitest';
import { LayerGate } from './layer-gate.js';
import { ToolRunner } from './layer-runner.js';
import { parseSetupObject } from '../domain/project-setup.js';
import { spec } from '../domain/fixtures.test-support.js';
import type { GoalState } from '../domain/transitions.js';

it('executes the exact required risk scanner outside the floor and reports failure', () => {
  const parsed = parseSetupObject({
    schemaVersion: 2,
    parts: { app: { root: '.', layers: {} } },
    floor: { submit: [] },
    system: {
      L5: [
        { id: 'auth', command: 'auth', format: 'exit' },
        { id: 'data', command: 'data', format: 'exit' },
      ],
    },
  });
  if (parsed.version !== 2) throw new Error('fixture');
  const runner = new ToolRunner('.', { artifactRoot: '/tmp' });
  const run = vi
    .spyOn(runner, 'run')
    .mockReturnValue({ exec: { exitCode: 1, timedOut: false, output: '', durationMs: 0 } });
  const gate = new LayerGate({ runner, loadSetup: () => parsed.setup });
  const state: GoalState = { spec, status: 'executing', selected: true, reviews: [] };
  const result = gate.run(state, {
    stage: 'submit',
    scope: 'WP-MAIN',
    head: 'head',
    base: undefined,
    changed: ['file'],
    riskTools: ['system.L5.auth'],
  });
  expect(run).toHaveBeenCalledTimes(1);
  expect(result.checks).toMatchObject([{ checkId: 'system.L5.auth', status: 'fail' }]);
});

it('blocks a required risk tool that is absent from the setup', () => {
  const parsed = parseSetupObject({
    schemaVersion: 2,
    parts: { app: { root: '.', layers: {} } },
    floor: { submit: [] },
  });
  if (parsed.version !== 2) throw new Error('fixture');
  const runner = new ToolRunner('.', { artifactRoot: '/tmp' });
  const gate = new LayerGate({ runner, loadSetup: () => parsed.setup });
  const state: GoalState = { spec, status: 'executing', selected: true, reviews: [] };
  const result = gate.run(state, {
    stage: 'submit',
    scope: 'WP-MAIN',
    head: 'head',
    base: undefined,
    changed: [],
    riskTools: ['system.L5.missing'],
  });
  expect(result.checks).toMatchObject([{ checkId: 'system.L5.missing', status: 'unverifiable' }]);
});
