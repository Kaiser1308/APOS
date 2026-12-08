import type { ParsedSetup } from '../domain/project-setup.js';

export function setupDraftProtected(value: ParsedSetup): boolean {
  return value.version === 3 || (value.version === 2 && Object.keys(value.setup.parts).length > 0);
}
