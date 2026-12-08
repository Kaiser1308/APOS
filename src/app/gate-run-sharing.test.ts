import { describe, expect, it } from 'vitest';
import { parseSetupObject } from '../domain/project-setup.js';
import { setupDocument } from './test-lock.test-support.js';

/** The setup contract of gate run sharing. The behaviour of a gate is in gate-run-sharing.acceptance.test.ts. */
const withTool = (extra: object) => {
  const part = setupDocument.parts.app;
  const tool = { ...part.layers.L1[0]!, ...extra };
  return { ...setupDocument, parts: { app: { ...part, layers: { ...part.layers, L1: [tool] } } } };
};
const parsedTool = (extra: object) => {
  const parsed = parseSetupObject(withTool(extra));
  if (parsed.version === 1) throw new Error('fixture setup must be version 2');
  return parsed.setup.parts.app!.layers.L1![0]!;
};

describe('shareInGate in the setup', () => {
  it('keeps an explicit true or false on the tool and adds nothing when absent', () => {
    expect(parsedTool({})).not.toHaveProperty('shareInGate');
    expect(parsedTool({ shareInGate: false })).toHaveProperty('shareInGate', false);
    expect(parsedTool({ shareInGate: true })).toHaveProperty('shareInGate', true);
  });

  it('refuses a value that is not a boolean', () => {
    expect(() => parseSetupObject(withTool({ shareInGate: 'yes' }))).toThrow(/shareInGate/);
  });
});
