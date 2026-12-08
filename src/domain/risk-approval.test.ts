import { expect, it } from 'vitest';
import { spec } from './fixtures.test-support.js';
import { parseSetupObject } from './project-setup.js';
import { riskApproval, riskStageProblems } from './risk-approval.js';

const setup = () => {
  const parsed = parseSetupObject({
    schemaVersion: 3,
    parts: { app: { root: '.', layers: {}, tests: { paths: ['test/**'] } } },
    system: { L5: [{ id: 'auth', command: 'scan', format: 'sarif', report: 'out.sarif' }] },
    riskPolicy: {
      lightPaths: [],
      minimums: {},
      tags: {
        auth: {
          tier: 'high',
          checks: { submit: ['system.L5.auth'], integrate: ['system.L5.auth'], close: ['system.L5.auth'] },
        },
      },
      rules: [],
      signals: {},
    },
  });
  if (parsed.version !== 3) throw new Error('v3 required');
  return parsed.setup;
};
const goal = () => ({
  ...spec,
  risk: { level: 'high' as const, reason: 'security' },
  acceptance: [
    { ...spec.acceptance[0]!, proof: 'scan' as const, scan: { tool: 'system.L5.auth', failOn: 'error' as const } },
  ],
});

it('infers and persists a unique high tag for an approved proof', () => {
  expect(riskApproval(goal(), setup())).toEqual({ level: 'high', reason: 'security', tags: ['auth'] });
});
it('requires an explicit high tag when proof mapping is missing or ambiguous', () => {
  const absent = setup();
  absent.riskPolicy.tags.auth!.checks.close = ['system.L5.other'];
  expect(() => riskApproval(goal(), absent)).toThrow(/explicit.*high tag/i);
  const ambiguous = setup();
  ambiguous.riskPolicy.tags.other = { tier: 'high', checks: { close: ['system.L5.auth'] } };
  expect(() => riskApproval(goal(), ambiguous)).toThrow(/explicit.*high tag/i);
  expect(riskApproval({ ...goal(), risk: { ...goal().risk, tags: ['auth'] } }, ambiguous).tags).toEqual(['auth']);
});
it('requires test paths and runnable reports for test proofs', () => {
  expect(() => riskApproval(spec, setup())).toThrow(/report/i);
  const without = setup();
  delete without.parts.app!.tests;
  expect(() => riskApproval(spec, without)).toThrow(/tests.paths/i);
});

it('rejects unsupported kinds and undefined proposed tags', () => {
  expect(() => riskApproval({ ...goal(), kind: 'maintenance' }, setup())).toThrow(/feature and bugfix/);
  expect(() => riskApproval({ ...goal(), risk: { ...goal().risk, tags: ['missing'] } }, setup())).toThrow(
    /not defined/,
  );
});

it('refuses a high Goal whose high tags have no checks at a stage the Goal goes through', () => {
  const noSubmit = setup();
  delete noSubmit.riskPolicy.tags.auth!.checks.submit;
  expect(() => riskApproval(goal(), noSubmit)).toThrow(/high risk needs a high tag with checks at submit/);
  expect(() => riskApproval({ ...goal(), risk: { ...goal().risk, tags: ['auth'] } }, noSubmit)).toThrow(/at submit/);
  const noIntegrate = setup();
  delete noIntegrate.riskPolicy.tags.auth!.checks.integrate;
  const approved = riskApproval(goal(), noIntegrate);
  expect(riskStageProblems(approved, noIntegrate, ['integrate'])).toEqual([
    'high risk needs a high tag with checks at integrate (tags: auth)',
  ]);
  expect(riskStageProblems(approved, setup(), ['submit', 'integrate', 'close'])).toEqual([]);
  expect(riskStageProblems({ level: 'normal', reason: 'x' }, noSubmit, ['submit'])).toEqual([]);
});
