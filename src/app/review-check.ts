import { REVIEW_CHECK, reviewTestsCheck } from '../domain/assurance.js';
import type { CheckResult } from '../domain/gate.js';
import { reviewOverrideBy } from '../domain/review-tests.js';
import type { GoalState } from '../domain/transitions.js';
import type { runAssuranceTests } from './assurance-test-runs.js';
import { fileAt, sha256Of } from './git-files.js';
import { unverifiable } from './integration-assurance.js';

/** The reviewers' tests are untouched and pass on `head`, or the review was waived by an exception. */
export function reviewCheck(
  repo: string,
  state: GoalState,
  reviews: NonNullable<GoalState['reviewTests']>,
  head: string,
  delivery: ReturnType<typeof runAssuranceTests>,
): CheckResult {
  const check = delivery.problems.length
    ? unverifiable(REVIEW_CHECK, `the layers did not run: ${delivery.problems.join('; ')}`)
    : reviewTestsCheck({
        reviews,
        overriddenBy: review => reviewOverrideBy(state, review),
        deliveryFiles: review =>
          Object.fromEntries(
            Object.keys(review.files).map(path => {
              const content = fileAt(repo, head, path);
              return [path, content ? sha256Of(content) : undefined];
            }),
          ),
        delivery: delivery.set,
      });
  return { ...check, executions: delivery.executions };
}
