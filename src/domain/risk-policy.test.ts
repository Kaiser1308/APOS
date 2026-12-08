import { expect, it } from 'vitest';
import { parseSetupObject } from './project-setup.js';

const scanner = (id: string) => ({ id, command: 'true', format: 'exit' });
const setup = () => ({
  schemaVersion: 3,
  parts: {
    app: { root: '.', layers: {}, needsHuman: ['secure/**'], tests: { paths: ['test/**'], infra: ['config/**'] } },
  },
  system: { L5: [scanner('auth-scan'), scanner('data-scan')] },
  riskPolicy: {
    lightPaths: ['docs/**'],
    minimums: { normal: { submit: ['system.L5.auth-scan'] }, high: { close: ['system.L5.data-scan'] } },
    tags: {
      auth: { tier: 'high', checks: { submit: ['system.L5.auth-scan'] } },
      migration: { tier: 'high', checks: { close: ['system.L5.data-scan'] } },
    },
    rules: [
      {
        id: 'auth-paths',
        tags: ['auth'],
        when: { paths: ['src/auth/**'], kinds: ['feature'], flags: ['security'], minParts: 1 },
      },
      { id: 'migration-paths', tags: ['migration'], when: { paths: ['migrations/**'] } },
    ],
    signals: { needsHuman: 'auth', testInfra: 'migration' },
  },
});

it('reads separate auth and migration scanners in the same L5 and preserves all conditions', () => {
  const parsed = parseSetupObject(setup());
  expect(parsed.version).toBe(3);
  if (parsed.version === 3) {
    expect(parsed.setup.riskPolicy.rules[0]?.when).toEqual({
      paths: ['src/auth/**'],
      kinds: ['feature'],
      flags: ['security'],
      minParts: 1,
    });
    expect(parsed.setup.riskPolicy.tags.migration?.checks.close).toEqual(['system.L5.data-scan']);
  }
});

it('rejects missing tools, missing tags, duplicate rule ids, unsupported flag-only tools and absent signal coverage', () => {
  const missingTool = setup();
  missingTool.riskPolicy.tags.auth.checks.submit = ['system.L5.missing'];
  const missingTag = setup();
  missingTag.riskPolicy.rules[0]!.tags = ['missing'];
  const duplicate = setup();
  duplicate.riskPolicy.rules[1]!.id = 'auth-paths';
  const flagged = setup();
  flagged.system.L5[0] = { ...scanner('auth-scan'), when: 'flag:auth' } as (typeof flagged.system.L5)[0];
  const coverage = setup();
  coverage.riskPolicy.signals.needsHuman = 'missing';
  for (const value of [missingTool, missingTag, duplicate, flagged, coverage])
    expect(() => parseSetupObject(value)).toThrow();
});

it('rejects invalid stages, ambiguous paths, empty tag coverage and incomplete protected mappings', () => {
  const stage = setup();
  Object.assign(stage.riskPolicy.minimums.normal, { deploy: ['system.L5.auth-scan'] });
  const glob = setup();
  glob.riskPolicy.lightPaths = ['../docs/**'];
  const ambiguous = setup();
  ambiguous.riskPolicy.lightPaths = ['docs/[ab]/**'];
  const empty = setup();
  empty.riskPolicy.tags.auth.checks.submit = [];
  const low = setup();
  low.riskPolicy.tags.auth.tier = 'normal';
  for (const value of [stage, glob, ambiguous, empty, low]) expect(() => parseSetupObject(value)).toThrow();
});

it('validates signal references and tag coverage even when no corresponding paths are configured', () => {
  const missing = setup();
  missing.parts.app.needsHuman = [];
  missing.riskPolicy.signals.needsHuman = 'missing';
  expect(() => parseSetupObject(missing)).toThrow(/needsHuman/);
  const noChecks = setup();
  noChecks.riskPolicy.tags.auth.checks = {} as typeof noChecks.riskPolicy.tags.auth.checks;
  expect(() => parseSetupObject(noChecks)).toThrow(/auth/);
});

it('requires tag references to name own definitions, including valid inherited-looking IDs', () => {
  const missing = setup();
  missing.riskPolicy.rules[0]!.tags = ['constructor'];
  expect(() => parseSetupObject(missing)).toThrow(/risk tag constructor is not defined/);
  const declared = setup();
  Object.assign(declared.riskPolicy.tags, { constructor: declared.riskPolicy.tags.auth });
  declared.riskPolicy.rules[0]!.tags = ['constructor'];
  expect(() => parseSetupObject(declared)).not.toThrow();
});

it('accepts exact dotted tool IDs and rejects missing or malformed references', () => {
  const valid = setup();
  valid.system.L5.push(scanner('auth.scan'));
  valid.riskPolicy.tags.auth.checks.submit = ['system.L5.auth.scan'];
  expect(() => parseSetupObject(valid)).not.toThrow();
  for (const ref of ['system.L5.missing.scan', 'system.L5.', 'system.L9.auth.scan']) {
    const invalid = setup();
    invalid.riskPolicy.tags.auth.checks.submit = [ref];
    expect(() => parseSetupObject(invalid)).toThrow();
  }
});

it('rejects drive-qualified risk paths', () => {
  const invalid = setup();
  invalid.riskPolicy.lightPaths = ['C:/docs/**'];
  expect(() => parseSetupObject(invalid)).toThrow(/repo-relative/);
});

it('round-trips explicit system paths and rejects malformed repo-relative globs', () => {
  const value = setup();
  const valid = { ...value, riskPolicy: { ...value.riskPolicy, systemPaths: ['.apos/**', 'config/*.json'] } };
  const parsed = parseSetupObject(valid);
  expect(parsed.version).toBe(3);
  if (parsed.version !== 3) throw new Error('fixture');
  expect(parsed.setup.riskPolicy.systemPaths).toEqual(['.apos/**', 'config/*.json']);
  expect(parseSetupObject(JSON.parse(JSON.stringify(parsed.setup)))).toEqual(parsed);
  for (const pattern of ['/absolute/**', '../outside/**', 'C:/config/**', 'config\\x', 'config/[ab]'])
    expect(() => parseSetupObject({ ...valid, riskPolicy: { ...valid.riskPolicy, systemPaths: [pattern] } })).toThrow();
});
