import { z } from 'zod';
import { UserError } from '../domain/errors.js';
import { testInfraRevisionProblems } from '../domain/test-infra-revision.js';
import type { TestLock } from '../domain/test-lock.js';

/** Append-time only: old events still replay with their original semantics. */
export function assertTestInfraUnchanged(lock: TestLock, value: unknown): void {
  const parsed = z.record(z.string(), z.string()).safeParse(value);
  if (!parsed.success) throw new UserError('A recorded test infrastructure baseline is required for revision');
  const problems = testInfraRevisionProblems(lock.infra, parsed.data);
  if (problems.length) throw new UserError(problems.join('; '));
}
