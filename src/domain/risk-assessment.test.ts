import { expect, it } from 'vitest';
import { parseSetupObject } from './project-setup.js';
import { assessRisk } from './risk-assessment.js';
import { planLayers } from './layer-plan.js';

const tool = (id: string) => ({ id, command: 'true', format: 'exit' });
const parsed = parseSetupObject({
  schemaVersion: 3,
  parts: {
    app: {
      root: '.',
      layers: {},
      needsHuman: ['sensitive/**'],
      tests: { paths: ['test/**'], infra: ['test/config/**'] },
    },
  },
  system: { L2: [tool('accept')], L3: [tool('integration')], L5: [tool('auth.scan'), tool('data')] },
  floor: { submit: ['L5'] },
  riskPolicy: {
    lightPaths: ['docs/**'],
    minimums: { normal: { submit: ['system.L2.accept'] } },
    tags: {
      auth: { tier: 'high', checks: { submit: ['system.L3.integration', 'system.L5.auth.scan'] } },
      migration: { tier: 'high', checks: { submit: ['system.L3.integration', 'system.L5.data'] } },
    },
    rules: [
      { id: 'auth', tags: ['auth'], when: { paths: ['auth/**'] } },
      { id: 'migration', tags: ['migration'], when: { paths: ['migration/**'] } },
    ],
    signals: { needsHuman: 'auth', testInfra: 'migration' },
  },
});
if (parsed.version !== 3) throw new Error('fixture');
const setup = parsed.setup;
const assess = (paths: string[]) =>
  assessRisk({
    setup,
    stage: 'submit',
    kind: 'feature',
    flags: [],
    paths,
    proposal: { level: 'light', reason: 'docs' },
  });
it.each([
  [['auth/old'], ['auth'], ['system.L2.accept', 'system.L3.integration', 'system.L5.auth.scan']],
  [['migration/deleted'], ['migration'], ['system.L2.accept', 'system.L3.integration', 'system.L5.data']],
  [
    ['auth/old', 'migration/new'],
    ['auth', 'migration'],
    ['system.L2.accept', 'system.L3.integration', 'system.L5.auth.scan', 'system.L5.data'],
  ],
])('selects exact checks for %j', (paths, tags, tools) => {
  const result = assess(paths);
  expect(result).toMatchObject({ tier: 'high', tags, tools, problems: [] });
  const runs = planLayers({
    setup: { ...setup, floor: { submit: ['L2'] } },
    stage: 'submit',
    changed: paths,
    goalFlags: [],
    reductions: [],
    riskTools: result.tools,
  });
  expect(
    runs
      .filter(run => run.layer === 'L5' && !run.reduced)
      .map(run => run.tool.id)
      .sort(),
  ).toEqual(
    tools
      .filter(ref => ref.startsWith('system.L5.'))
      .map(ref => ref.slice('system.L5.'.length))
      .sort(),
  );
});
it('keeps risk tool despite a floor reduction while reducing an independent floor tool', () => {
  const runs = planLayers({
    setup,
    stage: 'close',
    changed: ['auth/x'],
    goalFlags: [],
    reductions: [{ stage: 'close', layer: 'L5' }],
    riskTools: ['system.L5.auth.scan'],
  });
  expect(runs.find(run => run.tool.id === 'auth.scan')).toMatchObject({ why: 'risk' });
  expect(runs.find(run => run.tool.id === 'auth.scan')?.reduced).toBeUndefined();
  expect(runs.find(run => run.tool.id === 'data')?.reduced).toBe(true);
});

it('retains prior tier and tags on a narrower retry and inherits lower minimums', () => {
  const result = assessRisk({
    setup,
    stage: 'submit',
    kind: 'feature',
    flags: [],
    paths: ['docs/readme'],
    proposal: { level: 'light', reason: 'docs' },
    prior: { tier: 'high', tags: ['auth'] },
  });
  expect(result).toMatchObject({
    tier: 'high',
    tags: ['auth'],
    tools: ['system.L2.accept', 'system.L3.integration', 'system.L5.auth.scan'],
  });
});
it('applies every condition and counts only the most-specific owner while matching all paths', () => {
  const policy = {
    ...setup.riskPolicy,
    rules: [
      {
        id: 'all',
        tags: ['auth'],
        when: { paths: ['nested/**'], kinds: ['feature' as const], flags: ['security'], minParts: 2 },
      },
    ],
  };
  const nested = {
    ...setup,
    parts: { ...setup.parts, nested: { root: 'nested', layers: {}, needsHuman: [] } },
    riskPolicy: policy,
  };
  const input = {
    setup: nested,
    stage: 'submit' as const,
    kind: 'feature',
    flags: ['security'],
    paths: ['nested/a', 'other'],
    proposal: { level: 'light' as const, reason: 'test' },
  };
  expect(assessRisk(input).ruleHits).toEqual(['all']);
  for (const change of [{ paths: ['nested/a'] }, { paths: ['other', 'else'] }, { kind: 'bugfix' }, { flags: [] }])
    expect(assessRisk({ ...input, ...change }).ruleHits).toEqual([]);
});
it('promotes configured sensitive and test infrastructure signals', () => {
  expect(assess(['sensitive/key', 'test/config/runner']).tags).toEqual(['auth', 'migration']);
});
it('preserves raw case, whitespace and newline while rejecting ambiguous paths and uncovered scopes', () => {
  expect(assess(['docs/White space\nfile']).tier).toBe('light');
  expect(assess(['Docs/file']).tier).toBe('normal');
  expect(assess(['docs\\file']).problems[0]).toContain('unclassifiable');
  const isolated = { ...setup, parts: { app: { ...setup.parts.app!, root: 'src' } } };
  const input = {
    setup: isolated,
    stage: 'submit' as const,
    kind: 'feature',
    flags: [],
    paths: ['config/root'],
    proposal: { level: 'light' as const, reason: 'test' },
  };
  expect(assessRisk(input).problems).toHaveLength(1);
  const configured = parseSetupObject({
    ...isolated,
    riskPolicy: { ...isolated.riskPolicy, systemPaths: ['config/**'] },
  });
  if (configured.version !== 3) throw new Error('fixture');
  expect(assessRisk({ ...input, setup: configured.setup }).problems).toEqual([]);
  expect(assessRisk({ ...input, setup: configured.setup, paths: ['elsewhere/file'] }).problems).toHaveLength(1);
});
it('reports unknown tags and tools, including prototype-looking tag names', () => {
  const bad = {
    ...setup,
    riskPolicy: { ...setup.riskPolicy, minimums: { normal: { submit: ['system.L5.missing'] } } },
  };
  const result = assessRisk({
    setup: bad,
    stage: 'submit',
    kind: 'feature',
    flags: [],
    paths: ['code'],
    proposal: { level: 'normal', reason: 'test', tags: ['constructor'] },
  });
  expect(result.problems).toEqual([
    'risk tag constructor is not defined',
    'risk tool system.L5.missing is not defined',
  ]);
});

it('requires a declared high proposal tag with checks applicable at this stage', () => {
  const base = { setup, stage: 'submit' as const, kind: 'feature', flags: [], paths: ['docs/a'] };
  expect(assessRisk({ ...base, proposal: { level: 'high', reason: 'test', tags: ['auth'] } }).problems).toEqual([]);
  const low = {
    ...setup,
    riskPolicy: {
      ...setup.riskPolicy,
      tags: { ...setup.riskPolicy.tags, low: { tier: 'normal' as const, checks: { submit: ['system.L2.accept'] } } },
    },
  };
  expect(
    assessRisk({ ...base, setup: low, proposal: { level: 'high', reason: 'test', tags: ['low'] } }).problems,
  ).not.toEqual([]);
  expect(
    assessRisk({
      ...base,
      proposal: { level: 'high', reason: 'test' },
      ...{ approvedProofTools: ['system.L5.auth.scan'] },
    }).problems,
  ).not.toEqual([]);
});

it('exempts verified metadata only from light allowlisting, retaining rule and signal evaluation', () => {
  const metadata = '.apos/goals/GOAL-001/spec.md';
  const plain = assessRisk({
    setup,
    stage: 'submit',
    kind: 'feature',
    flags: [],
    paths: [metadata],
    lightExemptPaths: [metadata],
    proposal: { level: 'light', reason: 'docs' },
  });
  expect(plain.tier).toBe('light');
  const policy = { ...setup.riskPolicy, rules: [{ id: 'metadata', tags: ['auth'], when: { paths: ['.apos/**'] } }] };
  const triggered = assessRisk({
    setup: { ...setup, riskPolicy: policy },
    stage: 'submit',
    kind: 'feature',
    flags: [],
    paths: [metadata],
    lightExemptPaths: [metadata],
    proposal: { level: 'light', reason: 'docs' },
  });
  expect(triggered).toMatchObject({ tier: 'high', tags: ['auth'], ruleHits: ['metadata'] });
  const signalSetup = { ...setup, parts: { ...setup.parts, app: { ...setup.parts.app!, needsHuman: ['.apos/**'] } } };
  expect(
    assessRisk({
      setup: signalSetup,
      stage: 'submit',
      kind: 'feature',
      flags: [],
      paths: [metadata],
      lightExemptPaths: [metadata],
      proposal: { level: 'light', reason: 'docs' },
    }),
  ).toMatchObject({ tier: 'high', tags: ['auth'] });
});
