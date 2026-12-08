import { afterEach, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newEvent } from './events.js';
import { AssuranceService } from './assurance-service.js';
import { GateService } from './gate-service.js';
import { GitCommitInspector } from './integration.js';
import { cleanProjects, lockedProject, setupDocument } from './test-lock.test-support.js';

afterEach(cleanProjects);

it.each([
  { mode: 'a-red', floor: false, expected: 'fail' },
  { mode: 'a-skip', floor: false, expected: 'unverifiable' },
  { mode: 'a-missing', floor: false, expected: 'fail' },
  { mode: 'b-red', floor: false, expected: 'fail' },
  { mode: 'b-missing', floor: false, expected: 'fail' },
  { mode: 'a-duplicate', floor: false, expected: 'unverifiable' },
  { mode: 'a-junit-duplicate', floor: false, expected: 'unverifiable' },
  { mode: 'a-unreadable', floor: false, expected: 'unverifiable' },
  { mode: 'a-unstable', floor: false, expected: 'unverifiable' },
  { mode: 'owner-missing', floor: false, expected: 'unverifiable' },
  { mode: 'locked-tamper', floor: false, expected: 'fail' },
  { mode: 'infra-change', floor: false, expected: 'needs-human' },
  { mode: 'green', floor: false, expected: 'green' },
  { mode: 'green', floor: true, expected: 'green' },
])(
  'post-merge owner $mode with L2 in floor=$floor',
  async ({ mode, floor, expected }) => {
    const counter = join(tmpdir(), `apos-post-owner-${randomUUID()}`);
    try {
      const runner = `
const fs = require('fs');
const [out, tool] = process.argv.slice(2);
const impl = fs.existsSync('src/impl.txt') && fs.readFileSync('src/impl.txt', 'utf8').includes('add');
const mode = fs.existsSync('target-mode') ? fs.readFileSync('target-mode', 'utf8') : '';
let id = 'tests.acceptance.calc::add';
let status = impl ? 'pass' : 'fail';
if (!impl && fs.existsSync(${JSON.stringify(counter)}) && fs.readFileSync(${JSON.stringify(counter)}, 'utf8') === 'owner-missing') id = 'other::test';
if (impl && mode === tool + '-red') status = 'fail';
if (impl && mode === tool + '-skip') status = 'skip';
if (impl && mode === tool + '-missing') id = 'other::test';
if (impl && mode === tool + '-unreadable') { fs.writeFileSync(out, 'bad'); process.exit(0); }
if (impl && mode === tool + '-unstable') {
  const n = fs.existsSync(${JSON.stringify(counter)}) ? Number(fs.readFileSync(${JSON.stringify(counter)}, 'utf8')) : 0;
  fs.writeFileSync(${JSON.stringify(counter)}, String(n + 1));
  if (n % 2) status = 'fail';
}
const test = { id, status, file: 'tests/acceptance/calc.t', message: status === 'fail' ? 'NotImplementedError: add' : '' };
const tests = impl && mode === tool + '-duplicate' ? [test, test] : [test];
if (${JSON.stringify(mode)} === 'a-junit-duplicate' && tool === 'a') {
  const inner = impl ? '' : '<failure message="NotImplementedError: add"/>';
  const one = '<testcase classname="tests.acceptance.calc" name="add">' + inner + '</testcase>';
  const duplicate = impl ? '<testcase classname="tests.acceptance.calc" name="add"><skipped/></testcase>' : '';
  fs.writeFileSync(out, '<testsuite>' + one + duplicate + '</testsuite>');
} else fs.writeFileSync(out, JSON.stringify({ tests }));
`;
      const setup = {
        ...setupDocument,
        floor: { close: floor ? ['L1', 'L2'] : ['L1'] },
        parts: {
          app: {
            ...setupDocument.parts.app,
            layers: {
              ...setupDocument.parts.app.layers,
              L2: ['a', 'b'].map(id => ({
                id,
                command: `node owners.cjs {report} ${id}`,
                format: id === 'a' && mode === 'a-junit-duplicate' ? 'junit' : 'apos-json',
                runs: 2,
              })),
            },
          },
        },
      };
      const p = await lockedProject({ setup, files: { 'owners.cjs': runner } });
      p.git('checkout', '-qb', 'worker');
      const verified = p.commit({ 'src/impl.txt': 'add\n', 'src/stub.txt': 'done\n' }, 'implement');
      expect((await p.submit(verified)).result).toBe('green');
      p.git('checkout', '-q', 'main');
      p.commit(
        {
          'target-mode': mode,
          ...(mode === 'locked-tamper' ? { 'tests/acceptance/calc.t': 'case add needs add \n' } : {}),
          ...(mode === 'infra-change' ? { 'tests/infra.cfg': 'changed\n' } : {}),
        },
        'target change',
      );
      p.git('merge', '--no-ff', '--no-edit', verified);
      const merged = p.git('rev-parse', 'HEAD');
      const state = p.state();
      // Synthetic journal history exercises the post-merge service; no Human CLI is invoked.
      p.journal.append(
        newEvent(p.goalId, 'merge-authorized', {
          goalId: p.goalId,
          goalVersion: state.spec.version,
          integrationCommit: verified,
          targetBranch: 'main',
          scope: 'goal',
          once: true,
          by: 'fixture',
        }),
      );
      p.journal.append(
        newEvent(p.goalId, 'merge-completed', { sourceRef: verified, targetBranch: 'main', mergeCommit: merged }),
      );
      if (mode === 'owner-missing') writeFileSync(counter, mode);
      const run = vi.spyOn(p.runner, 'layerTests');
      const report = p.gate.runPostMerge(p.goalId, p.dir);
      expect(report.deliveryCommit).toBe(merged);
      if (expected === 'green') {
        expect(report.result).toBe('green');
        expect(report.checks).toContainEqual(expect.objectContaining({ checkId: 'APOS-LOCKED', status: 'pass' }));
        for (const id of ['a', 'b']) {
          expect(report.checks).toContainEqual(expect.objectContaining({ checkId: `app.L2.${id}`, status: 'pass' }));
          expect(
            run.mock.calls.filter(call => call[0] === merged && call[4].some(tool => tool.id === id)),
          ).toHaveLength(2);
          expect(
            run.mock.calls.filter(call => call[0] === p.lockCommit && call[4].some(tool => tool.id === id)),
          ).toHaveLength(1);
        }
        if (!floor) {
          const pinned = p.loadSetup(p.state());
          const noTool = {
            ...pinned,
            parts: { ...pinned.parts, app: { ...pinned.parts.app!, layers: { ...pinned.parts.app!.layers, L2: [] } } },
          };
          const assurance = new AssuranceService({
            repo: p.dir,
            runner: p.runner,
            inspector: new GitCommitInspector(),
            loadSetup: () => noTool,
          });
          const noToolReport = new GateService(p.journal, { artifactRoot: p.artifacts, assurance }).runPostMerge(
            p.goalId,
            p.dir,
          );
          expect(noToolReport.result).not.toBe('green');
          expect(noToolReport.checks).toContainEqual(
            expect.objectContaining({
              checkId: 'APOS-LOCKED',
              status: 'unverifiable',
              reason: expect.stringContaining('ownership could not be established'),
            }),
          );
        }
        if (floor) {
          const ref = { part: 'app', layer: 'L2' as const, id: 'tests.acceptance.calc::add' };
          const review = {
            packageId: 'WP-MAIN',
            deliveryCommit: verified,
            reviewCommit: verified,
            files: {},
            tests: [ref],
            blocking: [ref],
            alsoRedBefore: [],
            by: 'reviewer',
          };
          run.mockClear();
          const withReview = p.assurance.layerChecks(
            { ...p.state(), reviewTests: [review] },
            {
              stage: 'close',
              scope: p.goalId,
              head: merged,
              base: p.lockCommit,
              changed: ['src/impl.txt'],
              postMergeVerified: verified,
            },
          );
          expect(withReview.checks).toContainEqual(expect.objectContaining({ checkId: 'APOS-REVIEW', status: 'pass' }));
          for (const id of ['a', 'b'])
            expect(
              run.mock.calls.filter(call => call[0] === merged && call[4].some(tool => tool.id === id)),
            ).toHaveLength(2);
        }
      } else {
        expect(report.result).not.toBe('green');
        expect(report.checks).toContainEqual(
          expect.objectContaining({
            checkId:
              mode === 'owner-missing' || mode === 'locked-tamper'
                ? 'APOS-LOCKED'
                : mode === 'infra-change'
                  ? 'APOS-INFRA'
                  : `app.L2.${mode[0]}`,
            status: expected,
          }),
        );
      }
    } finally {
      rmSync(counter, { force: true });
    }
  },
  240_000,
);
