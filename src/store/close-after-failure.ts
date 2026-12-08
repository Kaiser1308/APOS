/**
 * Runs `close` after `error` already happened and returns `error` for the caller to throw. A failing close must not
 * replace the error the caller needs, so it rides along as a non-enumerable `suppressed` property when it can.
 */
export function closeAfterFailure(error: unknown, close: () => void): unknown {
  try {
    close();
  } catch (closeError) {
    try {
      if (error instanceof Error) Object.defineProperty(error, 'suppressed', { value: closeError });
    } catch {
      // A frozen error cannot carry it; the original error still wins.
    }
  }
  return error;
}
