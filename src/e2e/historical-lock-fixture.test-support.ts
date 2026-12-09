import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { histProject, ONE_TEST, returns, sha256, type Project } from './historical-lock.test-support.js';

/** Fixture captured from the CLI at d92a558, before historical lock events existed. */
export function legacyFixture(dirs: string[]) {
  const p = histProject(dirs);
  rmSync(p.dir, { recursive: true, force: true });
  rmSync(p.home, { recursive: true, force: true });
  execFileSync('tar', ['-xzf', resolve('src/e2e/fixtures/historical-lock-d92a558.tar.gz'), '-C', p.root]);
  const meta = JSON.parse(readFileSync(join(p.root, 'meta.json'), 'utf8')) as {
    one: { lock: string };
    show: Record<string, unknown>;
  };
  return { p, meta };
}

type Event = { id: string; goalId: string; type: string; data: Record<string, unknown> };

/** Clone an old, valid Goal log with fresh IDs and a recomputed chain to synthesize independent ancestor locks. */
function cloneGoal(p: Project, id: string, lock: string, path: string, hash: string) {
  const original = join(p.home, 'events', 'GOAL-1.jsonl');
  const events = readFileSync(original, 'utf8')
    .trim()
    .split('\n')
    .map(line => {
      const parsed = JSON.parse(line) as { event: Event };
      const event = JSON.parse(JSON.stringify(parsed.event).replaceAll('GOAL-1', id)) as Event;
      event.id = randomUUID();
      if (event.type === 'tests-locked') {
        event.data.commit = lock;
        event.data.files = { [path]: hash };
        event.data.asserts = { [path]: 1 };
      }
      return event;
    });
  let previous = '0'.repeat(64);
  const lines = events.map(event => {
    const hash = createHash('sha256').update(previous).update(JSON.stringify(event)).digest('hex');
    const line = JSON.stringify({ event, prev: previous, hash });
    previous = hash;
    return line;
  });
  writeFileSync(join(p.home, 'events', `${id}.jsonl`), `${lines.join('\n')}\n`);
  cpSync(join(p.home, 'sources', 'GOAL-1'), join(p.home, 'sources', id), { recursive: true });
}

/** The second Goal is the consumer; source files remain byte-identical to their lock. */
export function makeHistory(dirs: string[], count: 1 | 10, distinct: boolean) {
  const { p, meta } = legacyFixture(dirs);
  const original = p.read(ONE_TEST);
  const files: Record<string, string> = { 'src/two.cjs': returns(4) };
  if (distinct) for (let n = 1; n < count; n++) files[`tests/acceptance/hist-${n}.test.cjs`] = original;
  const candidate = p.commit(files, 'candidate for historical audit');
  for (let n = 1; n < count; n++) {
    const path = distinct ? `tests/acceptance/hist-${n}.test.cjs` : ONE_TEST;
    cloneGoal(p, `GOAL-H${n}`, distinct ? candidate : meta.one.lock, path, sha256(original));
  }
  return { p, candidate };
}

/** Remove only historical origin Goal logs; GOAL-2 and the candidate commit are unchanged. */
export function withoutOrigins(p: Project) {
  rmSync(join(p.home, 'events', 'GOAL-1.jsonl'));
  rmSync(join(p.home, 'state.sqlite'), { force: true });
}
