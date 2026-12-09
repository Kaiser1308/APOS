import { describe, expect, it } from 'vitest';
import { shareAdvice } from './share-advice.js';
import { planDependencies, type DependencyFacts } from './gate-workspace.js';
import { parseSetupObject, type ProjectSetup } from '../domain/project-setup.js';

const setup = (layers: Record<string, object[]>, root = '.'): ProjectSetup => {
  const parsed = parseSetupObject({ schemaVersion: 2, parts: { app: { root, layers, needsHuman: [], forbid: [] } } });
  if (parsed.version === 1) throw new Error('expected a v2 setup');
  return parsed.setup;
};
const none = planDependencies({ committedModules: false, mainModules: false });
const LOCK = '{"lockfileVersion":3,"packages":{"":{}}}';
const copied: DependencyFacts = {
  packageJson: '{}',
  lock: LOCK,
  committedModules: false,
  mainModules: true,
  mainLock: LOCK,
  mainPackageJson: '{}',
};

describe('shareAdvice', () => {
  it('suggests a junit or apos-json tool with a checkout-relative command and attestable dependencies', () => {
    const advice = shareAdvice(
      setup({
        L1: [{ id: 'unit', command: 'node unit.js {report}', format: 'junit' }],
        L2: [{ id: 'acc', command: 'npx vitest run acceptance.test --outputFile.junit={report}', format: 'apos-json' }],
      }),
      planDependencies(copied),
    );
    expect(advice.map(item => [item.check, item.suggest])).toEqual([
      ['app.L1.unit', true],
      ['app.L2.acc', true],
    ]);
    expect(advice[0]!.reason).toMatch(/copied from the main checkout/);
    expect(advice[0]!.reason).toMatch(/remov\w* the field turns sharing off/);
  });

  it('says why it does not suggest a tool', () => {
    const advice = shareAdvice(
      setup({
        L0: [{ id: 'tsc', command: 'npx tsc --noEmit', format: 'exit' }],
        L1: [
          { id: 'chain', command: 'npm run build && node t.js {report}', format: 'junit' },
          { id: 'glob', command: 'npx vitest run --exclude "**/*.{a,b}.test.ts" {report}', format: 'junit' },
          { id: 'outside', command: 'node ../shared/t.js {report}', format: 'junit' },
        ],
      }),
      none,
    );
    expect(advice.every(item => !item.suggest)).toBe(true);
    expect(advice[0]!.reason).toMatch(/format exit/);
    for (const item of advice.slice(1)) expect(item.reason).toMatch(/checkout-relative/);
  });

  it('does not suggest any tool when dependencies are installed with npm ci', () => {
    const tool = { id: 'unit', command: 'node unit.js {report}', format: 'junit' };
    for (const facts of [
      { ...copied, mainModules: false },
      { ...copied, mainLock: `${LOCK}\n\n` },
      { ...copied, packageJson: '{"scripts":{"postinstall":"node gen.js"}}' },
      {
        ...copied,
        lock: '{"packages":{"node_modules/x":{"link":true}}}',
        mainLock: '{"packages":{"node_modules/x":{"link":true}}}',
      },
    ]) {
      const [item] = shareAdvice(setup({ L1: [tool] }), planDependencies(facts));
      expect(item!.suggest).toBe(false);
      expect(item!.reason).toMatch(/npm ci/);
    }
  });

  it('suggests with committed or absent dependencies and reports a tool that is already on', () => {
    const tool = { id: 'unit', command: 'node unit.js {report}', format: 'junit' };
    const committed = planDependencies({ ...copied, committedModules: true, mainModules: false });
    expect(shareAdvice(setup({ L1: [tool] }), committed)[0]!.suggest).toBe(true);
    const on = shareAdvice(setup({ L1: [{ ...tool, shareInGate: true }] }), none)[0]!;
    expect(on.suggest).toBe(true);
    expect(on.reason).toMatch(/shareInGate is on/);
  });
});
