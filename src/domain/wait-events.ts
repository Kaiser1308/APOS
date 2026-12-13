import { z } from 'zod';

const text = z.string().trim().min(1);
const waitId = z
  .string()
  .uuid()
  .transform(value => value.toLowerCase());
export const waitStartSchema = z.object({
  waitId,
  selectionEventId: text,
  scope: z.string().regex(/^(goal|package:[A-Z][A-Z0-9-]+)$/),
  reason: z.enum(['human-decision', 'external-grant']),
  by: text,
  note: text,
});
export const waitEndSchema = z.object({
  waitId,
  resolution: z.enum(['resolved', 'cancelled']),
  by: text,
  note: text,
});

export function parseWaitEvent(type: 'wait-started' | 'wait-ended', data: unknown) {
  return type === 'wait-started' ? waitStartSchema.parse(data) : waitEndSchema.parse(data);
}
