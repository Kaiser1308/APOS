import { afterEach, describe, expect, it } from 'vitest';
import { ExceptionService } from './exceptions.js';
import { cleanProjects, lockedProject, setupDocument } from './test-lock.test-support.js';

afterEach(cleanProjects);

/**
 * Issue #200: a setup scoped its L0 and test layers to a few packages for speed, a change outside them did not
 * compile, and every gate was green. `compile.js` stands in for the compiler: it fails when any `*.src` file under
 * the directory it is given holds `BROKEN`, so `node compile.js src/a` is the narrowed check and `node compile.js .`
 * the whole repo.
 */
const COMPILER = `
const fs = require('fs');
const path = require('path');
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
  entry.name.startsWith('.') ? [] : entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
const broken = walk(process.argv[2]).filter(file => file.endsWith('.src') && fs.readFileSync(file, 'utf8').includes('BROKEN'));
for (const file of broken) console.error(file + ': does not compile');
process.exitCode = broken.length ? 1 : 0;
`;

const part = setupDocument.parts.app;
async function scopedProject(compile: string | undefined) {
  const setup = {
    ...setupDocument,
    parts: {
      app: {
        ...part,
        ...(compile ? { compile } : {}),
        // The narrowed setup of the issue: L0 looks at one package only.
        layers: { ...part.layers, L0: [{ id: 'vet', command: 'node compile.js src/a', format: 'exit' }] },
      },
    },
  };
  return lockedProject({
    setup,
    files: { 'compile.js': COMPILER, 'src/a/a.src': 'ok\n', 'src/b/b.src': 'ok\n' },
  });
}
const breakOutsideTheScope = { 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n', 'src/b/b.src': 'BROKEN\n' };

describe('the whole-part compile (issue #200)', () => {
  it('turns package submit red when a file outside the narrowed layers does not compile', async () => {
    const p = await scopedProject('node compile.js .');
    const result = await p.submit(p.commit(breakOutsideTheScope));
    expect(result.result).toBe('red');
    const checks = p.state().packages?.['WP-MAIN']?.gate?.checks ?? [];
    expect(checks.find(check => check.checkId === 'app.L0.vet')).toMatchObject({ status: 'pass' });
    expect(checks.find(check => check.checkId === 'app.L0.compile-all')).toMatchObject({
      status: 'fail',
      reason: 'app.L0 compile-all: exit 1',
    });
    expect(p.state().packages?.['WP-MAIN']?.gate?.layers?.runs[0]).toMatchObject({
      part: 'app',
      layer: 'L0',
      tool: 'compile-all',
      why: 'compile',
    });
  }, 120_000);

  it('runs at the close stage too, on every part, whatever the changed files', async () => {
    const p = await scopedProject('node compile.js .');
    const head = p.commit(breakOutsideTheScope);
    const { checks } = p.assurance.layerChecks(p.state(), {
      stage: 'close',
      scope: p.goalId,
      head,
      base: p.lockCommit,
      changed: [],
    });
    expect(checks.find(check => check.checkId === 'app.L0.compile-all')).toMatchObject({ status: 'fail' });
  }, 120_000);

  it('an approved floor-reduced exception on L0 does not turn it off', async () => {
    const p = await scopedProject('node compile.js .');
    new ExceptionService(p.journal, p.loadSetup).approve(p.goalId, {
      kind: 'floor-reduced',
      ref: 'WP-MAIN:submit:L0',
      reason: 'L0 is slow',
      by: 'agent:lead',
    });
    const result = await p.submit(p.commit(breakOutsideTheScope));
    expect(result.result).toBe('red');
    const runs = p.state().packages?.['WP-MAIN']?.gate?.layers?.runs ?? [];
    expect(runs.find(run => run.tool === 'compile-all')).not.toHaveProperty('reduced');
    expect(runs.find(run => run.tool === 'vet')).toMatchObject({ reduced: true });
  }, 120_000);

  it('is green once the repo compiles again', async () => {
    const p = await scopedProject('node compile.js .');
    const result = await p.submit(p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }));
    expect(result.result).toBe('green');
  }, 120_000);
});
