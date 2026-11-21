import { expect, it } from 'vitest';
import { SCREENS } from './screens.js';

it('does not infer an unsent brief from terminal text (AC-6)', () => {
  expect(SCREENS.codex.unsentBrief(['› [Pasted Content 7848 chars]'])).toBe(false);
});
