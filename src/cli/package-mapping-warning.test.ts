import { afterEach, expect, it } from 'vitest';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { newEvent } from '../app/events.js';
import { approval, proposal, sourceText, spec } from '../domain/fixtures.test-support.js';
import { project, removeTemp } from './bug.test-support.js';

afterEach(() => removeTemp());

it.each([
  { mode: 'solo-direct', ids: ['WP-A', 'WP-B'], warning: true },
  { mode: 'solo-direct', ids: ['WP-A', 'WP-B', null, 42, ''], warning: true },
  { mode: 'solo-direct', ids: ['WP-A', null, 42, ''], warning: false },
  { mode: 'solo-direct', ids: ['WP-A', 'WP-A'], warning: false },
  { mode: 'solo-direct', ids: [undefined, undefined], warning: false },
  { mode: 'multi-wp', ids: ['WP-A', 'WP-B'], warning: false },
])('warns only for a Solo split: $mode $ids', async ({ mode, ids, warning }) => {
  const p = await project();
  p.open(journal => {
    journal.appendWithSource(newEvent(spec.id, 'goal-drafted', spec), sourceText);
    journal.append(newEvent(spec.id, 'goal-approved', approval));
    journal.append(newEvent(spec.id, 'goal-selected'));
  });
  const file = join(p.dir, 'proposal.json');
  writeFileSync(
    file,
    JSON.stringify({
      ...proposal,
      mode,
      rationale: 'one owner',
      baseCommit: p.git('rev-parse', 'HEAD'),
      acceptanceMapping: ids.map(workPackageId => ({ acceptanceId: 'AC-1', verification: 'test', workPackageId })),
    }),
  );
  p.out.length = 0;
  p.err.length = 0;
  await p.invoke('lead', 'propose', '--file', file);
  expect(p.out).toEqual(['Proposed EXEC-001']);
  if (warning) {
    expect(p.err).toHaveLength(1);
    expect(p.err[0]).toMatch(/solo-direct/i);
    expect(p.err[0]).toMatch(/WP-MAIN/);
    expect(p.err[0]).toMatch(/planned.*multi-package/i);
  } else expect(p.err).toEqual([]);
  p.out.length = 0;
  await p.invoke('plan', '--json');
  expect(() => JSON.parse(p.out.join('\n'))).not.toThrow();
});
