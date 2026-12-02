import { expect, it } from 'vitest';
import { testInfraRevisionProblems } from '../domain/test-infra-revision.js';

it('refuses revisions when a historical lock has no recorded infrastructure baseline', () => {
  expect(testInfraRevisionProblems(undefined, {}).join('\n')).toMatch(/infrastructure baseline is missing/i);
});
