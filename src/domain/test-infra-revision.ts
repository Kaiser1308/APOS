/** Refuse changing or reconstructing an unrecorded infrastructure baseline during a test revision. */
export function testInfraRevisionProblems(
  before: Record<string, string> | undefined,
  actual: Record<string, string>,
): string[] {
  if (!before)
    return [
      'The locked test infrastructure baseline is missing; test revision is unavailable until a safe recovery workflow exists',
    ];
  return [...new Set([...Object.keys(before), ...Object.keys(actual)])]
    .sort()
    .filter(path => before[path] !== actual[path])
    .map(
      path =>
        `${path}: test infrastructure changed during revision; retain the lock until a safe infrastructure revision workflow is available`,
    );
}
