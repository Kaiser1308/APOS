import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UserError } from '../../domain/errors.js';
import { waitEndSchema, waitStartSchema } from '../../domain/wait-events.js';
import type { GoalEvent } from '../../domain/transitions.js';
import type { CliContext } from '../context.js';

function eventId(goalId: string, id: string, boundary: 'start' | 'end'): string {
  const namespace = Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex');
  const bytes = createHash('sha1').update(namespace).update(`${goalId}/${id}/${boundary}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function enabled(home: string): boolean {
  try {
    const config: unknown = JSON.parse(readFileSync(join(home, 'wait-writer.json'), 'utf8'));
    return typeof config === 'object' && config !== null && 'enabled' in config && config.enabled === true;
  } catch {
    return false;
  }
}

export function registerWait(ctx: CliContext): void {
  const command = ctx.program.command('wait');
  command
    .command('start')
    .argument('<goalId>')
    .requiredOption('--wait-id <id>')
    .requiredOption('--scope <scope>')
    .requiredOption('--reason <reason>')
    .requiredOption('--by <name>')
    .requiredOption('--note <text>')
    .action((goalId: string, flags: { waitId: string; scope: string; reason: string; by: string; note: string }) => {
      if (!enabled(ctx.home())) throw new UserError('Wait writer disabled');
      ctx.withJournal(journal =>
        journal.appendWait(goalId, (state, events) => {
          const selected = [...events].reverse().find(item => item.type === 'goal-selected');
          const data = waitStartSchema.parse({ ...flags, selectionEventId: selected?.id ?? 'missing' });
          const id = eventId(goalId, data.waitId, 'start');
          const existing = events.find(item => item.id === id);
          if (existing) {
            const prior = waitStartSchema.parse(existing.data);
            if (
              prior.scope !== data.scope ||
              prior.reason !== data.reason ||
              prior.by !== data.by ||
              prior.note !== data.note
            )
              throw new UserError('Wait conflict');
            return undefined;
          }
          if (
            !selected ||
            !['selected', 'planned', 'testing', 'executing', 'blocked', 'verified'].includes(state.status)
          )
            throw new UserError('Selected active Goal required');
          if (data.scope !== 'goal' && !state.packages?.[data.scope.slice(8)]) throw new UserError('Package not found');
          const at = new Date().toISOString();
          const latestBoundary = [...events]
            .reverse()
            .find(item => item.type === 'wait-started' || item.type === 'wait-ended');
          if (
            Date.parse(at) < Date.parse(selected.at) ||
            (latestBoundary && Date.parse(at) < Date.parse(latestBoundary.at))
          )
            throw new UserError('Wait clock moved backwards');
          return { id, goalId, type: 'wait-started', at, data };
        }),
      );
      ctx.write(`Recorded wait ${flags.waitId}`);
    });
  command
    .command('end')
    .argument('<goalId>')
    .requiredOption('--wait-id <id>')
    .requiredOption('--resolution <resolution>')
    .requiredOption('--by <name>')
    .requiredOption('--note <text>')
    .action((goalId: string, flags: { waitId: string; resolution: string; by: string; note: string }) => {
      if (!enabled(ctx.home())) throw new UserError('Wait writer disabled');
      const data = waitEndSchema.parse(flags);
      ctx.withJournal(journal =>
        journal.appendWait(goalId, (state, events) => {
          const id = eventId(goalId, data.waitId, 'end');
          const existing = events.find(item => item.id === id);
          if (existing) {
            if (JSON.stringify(waitEndSchema.parse(existing.data)) !== JSON.stringify(data))
              throw new UserError('Wait conflict');
            return undefined;
          }
          const start = events.find(item => item.id === eventId(goalId, data.waitId, 'start'));
          if (!start) throw new UserError('Wait start not found');
          const started = waitStartSchema.parse(start.data);
          const selected = [...events].reverse().find(item => item.type === 'goal-selected');
          if (
            !selected ||
            selected.id !== started.selectionEventId ||
            !['selected', 'planned', 'testing', 'executing', 'blocked', 'verified'].includes(state.status)
          )
            throw new UserError('Wait period ended');
          const at = new Date().toISOString();
          const latestBoundary = [...events]
            .reverse()
            .find(item => item.type === 'wait-started' || item.type === 'wait-ended');
          if (
            Date.parse(at) < Date.parse(start.at) ||
            (latestBoundary && Date.parse(at) < Date.parse(latestBoundary.at))
          )
            throw new UserError('Wait clock moved backwards');
          const event: GoalEvent = { id, goalId, type: 'wait-ended', at, data };
          return event;
        }),
      );
      ctx.write(`Ended wait ${flags.waitId}`);
    });
}
