import { withGateLease } from '../store/lease.js';
import { assertBuildWritable } from './build-identity.js';
import type { CliContext } from './context.js';

/**
 * The gate lease, taken only by a build that may record what the gate finds: a stale build is refused before it
 * spends minutes running tools whose result it could not write.
 */
export async function gateLease<T>(ctx: CliContext, fn: () => Promise<T>): ReturnType<typeof withGateLease<T>> {
  if (ctx.options.build) assertBuildWritable(ctx.options.build);
  return withGateLease(ctx.home(), fn);
}
