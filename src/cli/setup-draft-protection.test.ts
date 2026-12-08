import { expect, it } from 'vitest';
import { parseSetupObject } from '../domain/project-setup.js';
import { setupDraftProtected } from './setup-draft-guard.js';

it('protects every v3 setup while preserving the v1 and empty v2 rules', () => {
  const risk = parseSetupObject({
    schemaVersion: 3,
    parts: {},
    riskPolicy: { lightPaths: [], minimums: {}, tags: {}, rules: [], signals: {} },
  });
  const empty = parseSetupObject({ schemaVersion: 2, parts: {} });
  const configured = parseSetupObject({ schemaVersion: 2, parts: { app: { root: '.', layers: {} } } });
  expect(setupDraftProtected(risk)).toBe(true);
  expect(setupDraftProtected(empty)).toBe(false);
  expect(setupDraftProtected(configured)).toBe(true);
  expect(setupDraftProtected(parseSetupObject({ schemaVersion: 1 }))).toBe(false);
});
