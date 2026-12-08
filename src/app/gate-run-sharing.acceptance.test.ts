import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  abba,
  checkOf,
  cleanSharing,
  count,
  entriesFor,
  hasReason,
  idsOf,
  implementation,
  maintenanceProject,
  multiProject,
  namesTool,
  soloProject,
  sourcesOf,
  statuses,
} from './gate-run-sharing.test-support.js';

/**
 * GOAL-PERF-001. A tool with `shareInGate: true` may serve two consumers of one gate from one process, and never loses
 * an independent sample it owes. Every test holds a sharing expectation together with the guard it must not break.
 */
afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  cleanSharing();
});

const TIMEOUT = 180_000;
const green = { 'APOS-LOCKED': 'pass', 'APOS-INVENTORY': 'pass' };
/** A steered failure must be judged by the checks that own it, not by the scope of the delivery. */
const inScope = { 'APOS-SCOPE': 'pass' };
const disjoint = (a: string[], b: string[]) => a.every(id => !b.includes(id));

describe('gate run sharing', () => {
  it(
    'AC1 package submit runs one process for each eligible tool and sample',
    async () => {
      const p = await soloProject();
      const head = p.commit(implementation);
      const got = await p.submit(head);
      expect(got.result).toBe('green');
      expect(statuses(got.report)).toMatchObject({ ...green, 'app.L1.unit': 'pass', 'app.L2.acceptance': 'pass' });
      expect(count(got.runs, 'unit', head), 'unit processes on the delivery').toBe(1);
      expect(count(got.runs, 'unit', p.lockCommit), 'unit processes on the base').toBe(1);
      expect(count(got.runs, 'acceptance', p.lockCommit), 'acceptance processes on the base').toBe(1);
      expect(count(got.runs, 'acceptance', head), 'a locked tool keeps two samples').toBeGreaterThanOrEqual(2);
    },
    TIMEOUT,
  );

  it(
    'AC1 two tools in one layer keep their own execution source and verdict',
    async () => {
      const p = await soloProject({
        layers: trace => ({
          L1: [
            trace.tool('alpha', 'tests/unit', { shareInGate: true }),
            trace.tool('beta', 'tests/other', { shareInGate: true }),
          ],
          L2: [trace.tool('acceptance', 'tests/acceptance', { shareInGate: true })],
        }),
        files: { 'tests/other/o.t': 'case two pass\n' },
        paths: ['src/**', 'tests/unit/**', 'tests/other/**'],
      });
      const head = p.commit({ ...implementation, 'tests/other/o.t': 'case two fail broken\n' });
      const got = await p.submit(head);
      expect(got.result).toBe('red');
      expect(statuses(got.report)).toMatchObject({ ...green, 'app.L1.alpha': 'pass', 'app.L1.beta': 'fail' });
      for (const tool of ['alpha', 'beta']) {
        expect(count(got.runs, tool, head), `${tool} processes on the delivery`).toBe(1);
        expect(count(got.runs, tool, p.lockCommit), `${tool} processes on the base`).toBe(1);
      }
      for (const [tool, other] of [
        ['alpha', 'beta'],
        ['beta', 'alpha'],
      ] as const) {
        const own = idsOf(got.runs, tool);
        expect(sourcesOf(got.report, `app.L1.${tool}`, got.runs).sort()).toEqual([...own].sort());
        expect(sourcesOf(got.report, 'APOS-INVENTORY', got.runs)).toEqual(expect.arrayContaining(own));
        for (const id of own)
          for (const checkId of [`app.L1.${tool}`, 'APOS-INVENTORY'])
            for (const entry of entriesFor(checkOf(got.report, checkId), id)) {
              expect(namesTool(entry, tool), `${checkId} names ${tool}`).toBe(true);
              expect(namesTool(entry, other), `${checkId} does not name ${other}`).toBe(false);
            }
      }
    },
    TIMEOUT,
  );

  it(
    'AC1 Multi WP integration shares inside the integration gate and completes',
    async () => {
      const p = await multiProject();
      const got = p.integrate();
      expect(got.report.result).toBe('green');
      expect(statuses(got.report)).toMatchObject({ ...green, 'app.L1.unit': 'pass', 'app.L2.acceptance': 'pass' });
      expect(count(got.runs, 'unit', p.head), 'unit processes on the integration commit').toBe(1);
      expect(count(got.runs, 'unit', p.lockCommit), 'unit processes on the base').toBe(1);
      expect(count(got.runs, 'acceptance', p.lockCommit), 'acceptance processes on the base').toBe(1);
      expect(count(got.runs, 'acceptance', p.head), 'a locked tool keeps two samples').toBeGreaterThanOrEqual(2);
      const unit = idsOf(got.runs, 'unit');
      expect(sourcesOf(got.report, 'APOS-INVENTORY', got.runs)).toEqual(expect.arrayContaining(unit));
      expect(sourcesOf(got.report, 'app.L1.unit', got.runs).sort()).toEqual([...unit].sort());
      p.complete();
      expect(p.state().status).toBe('verified');
    },
    TIMEOUT,
  );

  it(
    'AC2 only a tool that opts in with shareInGate true is shared',
    async () => {
      const p = await soloProject({
        layers: trace => ({
          L1: [
            trace.tool('opted', 'tests/unit', { shareInGate: true }),
            trace.tool('silent', 'tests/unit'),
            trace.tool('refused', 'tests/unit', { shareInGate: false }),
          ],
          L2: [trace.tool('acceptance', 'tests/acceptance')],
        }),
      });
      const head = p.commit(implementation);
      const got = await p.submit(head);
      expect(got.result).toBe('green');
      for (const tool of ['silent', 'refused', 'acceptance']) {
        expect(count(got.runs, tool, head), `${tool} processes on the delivery`).toBe(2);
        expect(count(got.runs, tool, p.lockCommit), `${tool} processes on the base`).toBe(2);
      }
      expect(count(got.runs, 'opted', head), 'opted processes on the delivery').toBe(1);
      expect(count(got.runs, 'opted', p.lockCommit), 'opted processes on the base').toBe(1);
    },
    TIMEOUT,
  );

  it(
    'AC2 parts that run the same command in different roots never share',
    async () => {
      const p = await soloProject({
        parts: trace =>
          Object.fromEntries(
            ['one', 'two'].map(name => [
              name,
              {
                root: `svc/${name}`,
                layers: { L1: [trace.tool('same', 'tests', { shareInGate: true, up: '../../' })] },
                needsHuman: [],
                forbid: [],
              },
            ]),
          ),
        files: { 'svc/one/tests/t.t': 'case t pass\n', 'svc/two/tests/t.t': 'case t pass\n' },
        paths: ['src/**', 'svc/**'],
      });
      const head = p.commit({
        ...implementation,
        'svc/one/code.txt': 'changed\n',
        'svc/two/code.txt': 'changed\n',
        'svc/two/tests/t.t': 'case t fail broken\n',
      });
      const got = await p.submit(head);
      expect(statuses(got.report)).toMatchObject({ 'one.L1.same': 'pass', 'two.L1.same': 'fail' });
      const roots = ['svc/one/', 'svc/two/'];
      for (const prefix of roots) {
        expect(count(got.runs, 'same', head, prefix), `${prefix} processes on the delivery`).toBe(1);
        expect(count(got.runs, 'same', p.lockCommit, prefix), `${prefix} processes on the base`).toBe(1);
      }
      const [one, two] = roots.map(prefix => idsOf(got.runs, 'same', undefined, prefix));
      expect(sourcesOf(got.report, 'one.L1.same', got.runs).sort()).toEqual([...one!].sort());
      expect(sourcesOf(got.report, 'two.L1.same', got.runs).sort()).toEqual([...two!].sort());
    },
    TIMEOUT,
  );

  it(
    'AC2 a new gate takes new evidence for the same commit when the environment changed',
    async () => {
      const p = await soloProject();
      const head = p.commit(implementation);
      process.env.APOS_SHARING_FAIL = `unit@${head}`;
      const first = await p.submit(head);
      delete process.env.APOS_SHARING_FAIL;
      const again = await p.submit(head);
      expect(first.result).toBe('red');
      expect(again.result).toBe('green');
      for (const gate of [first, again]) {
        expect(count(gate.runs, 'unit', head), 'unit processes on the delivery of one gate').toBe(1);
        expect(count(gate.runs, 'unit', p.lockCommit), 'unit processes on the base of one gate').toBe(1);
      }
      expect(sourcesOf(again.report, 'app.L1.unit', again.runs).length).toBeGreaterThan(0);
      expect(sourcesOf(again.report, 'app.L1.unit', first.runs)).toEqual([]);
      expect(sourcesOf(again.report, 'APOS-INVENTORY', first.runs)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'AC2 an undeclared external dependency that changes between consumers prevents sharing',
    async () => {
      const p = await soloProject({ faults: true });
      const head = p.commit(implementation);
      const steady = p.gateOnly(head);
      p.seam.changeDependencyAfterEveryRun();
      const changing = p.gateOnly(head);
      for (const gate of [steady, changing]) {
        expect(gate.report.result).toBe('green');
        expect(statuses(gate.report)).toMatchObject({ ...green, 'app.L1.unit': 'pass', 'app.L2.acceptance': 'pass' });
      }
      for (const tool of ['unit', 'acceptance'])
        for (const commit of [head, p.lockCommit])
          expect(count(changing.runs, tool, commit), `${tool} processes while the dependency changes`).toBe(2);
      expect(new Set(changing.runs.map(run => run.dependency)).size, 'each process saw another value').toBe(
        changing.runs.length,
      );
      expect(count(steady.runs, 'unit', head), 'unit processes while nothing changes').toBe(1);
      expect(count(steady.runs, 'unit', p.lockCommit), 'unit processes on the base while nothing changes').toBe(1);
      expect(count(steady.runs, 'acceptance', p.lockCommit)).toBe(1);
      for (const commit of [head, p.lockCommit]) {
        const samples = idsOf(changing.runs, 'unit', commit);
        const inventory = sourcesOf(changing.report, 'APOS-INVENTORY', changing.runs).filter(id =>
          samples.includes(id),
        );
        const layer = sourcesOf(changing.report, 'app.L1.unit', changing.runs).filter(id => samples.includes(id));
        expect([inventory.length, layer.length], 'each consumer names its own sample').toEqual([1, 1]);
        expect(disjoint(inventory, layer)).toBe(true);
      }
    },
    TIMEOUT,
  );

  it(
    'AC2 a journal change during the gate rejects the report and the next gate runs again',
    async () => {
      const p = await soloProject();
      const head = p.commit(implementation);
      const run = p.gate.runPackage.bind(p.gate);
      vi.spyOn(p.gate, 'runPackage').mockImplementationOnce((...args) => {
        const report = run(...args);
        p.touchJournal();
        return report;
      });
      const mark = p.trace.mark();
      await expect(p.submit(head)).rejects.toThrow('Goal history changed while the package gate was running');
      const rejected = p.trace.since(mark);
      expect(p.gateOf()).toBeUndefined();
      const again = await p.submit(head);
      expect(again.result).toBe('green');
      for (const runs of [rejected, again.runs])
        expect(count(runs, 'unit', head), 'unit processes on the delivery of one gate').toBe(1);
      expect(sourcesOf(again.report, 'app.L1.unit', again.runs).length).toBeGreaterThan(0);
      expect(sourcesOf(again.report, 'app.L1.unit', rejected)).toEqual([]);
      expect(sourcesOf(again.report, 'APOS-INVENTORY', rejected)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'AC2 close and post merge gates take new evidence after a shared integration gate',
    async () => {
      const p = await multiProject();
      const integration = p.integrate();
      p.complete();
      const final = await p.closeAndMerge();
      expect(final.state.closeGate?.result, final.output.join('\n')).toBe('green');
      expect(final.state.postMergeGate?.result, final.output.join('\n')).toBe('green');
      const merge = final.state.merge!.mergeCommit;
      for (const tool of ['unit', 'acceptance']) {
        expect(count(final.runs, tool, p.head), `${tool} ran again at close`).toBeGreaterThanOrEqual(1);
        expect(count(final.runs, tool, merge), `${tool} ran again after the merge`).toBeGreaterThanOrEqual(1);
      }
      expect(count(integration.runs, 'unit', p.head), 'unit processes in the integration gate').toBe(1);
      for (const [report, commit] of [
        [final.state.closeGate, p.head],
        [final.state.postMergeGate, merge],
      ] as const)
        for (const tool of ['unit', 'acceptance']) {
          const checkId = `app.${tool === 'unit' ? 'L1' : 'L2'}.${tool}`;
          const sources = sourcesOf(report, checkId, final.runs);
          expect(
            sources.some(id => idsOf(final.runs, tool, commit).includes(id)),
            `${checkId} names its run`,
          ).toBe(true);
          expect(sourcesOf(report, checkId, integration.runs)).toEqual([]);
        }
    },
    TIMEOUT,
  );

  it.each([
    { label: 'first', nth: 1 },
    { label: 'second', nth: 2 },
  ])(
    'AC3 a locked tool whose $label sample fails still blocks the package',
    async ({ nth }) => {
      const p = await soloProject({ faults: true });
      const head = p.commit(implementation);
      p.seam.failSample('acceptance', head, nth);
      const got = await p.submit(head);
      expect(p.seam.injected, 'one sample was failed').toHaveLength(1);
      expect(got.result).not.toBe('green');
      expect(statuses(got.report)).toMatchObject(inScope);
      expect(count(got.runs, 'acceptance', head), 'two independent samples').toBeGreaterThanOrEqual(2);
      expect(count(got.runs, 'acceptance', p.lockCommit), 'acceptance processes on the base').toBe(1);
      expect(count(got.runs, 'unit', head), 'unit processes on the delivery').toBe(1);
    },
    TIMEOUT,
  );

  it.each([{ runs: 2 }, { runs: 3 }])(
    'AC3 a tool with runs $runs keeps that many independent samples and rejects disagreement',
    async ({ runs }) => {
      const p = await soloProject({
        faults: true,
        layers: trace => ({
          L1: [trace.tool('unit', 'tests/unit', { shareInGate: true, runs })],
          L2: [trace.tool('acceptance', 'tests/acceptance', { shareInGate: true })],
        }),
      });
      const head = p.commit(implementation);
      p.seam.failSample('unit', head, 2);
      const got = await p.submit(head);
      expect(p.seam.injected, 'one sample was failed').toHaveLength(1);
      expect(got.result).toBe('unverifiable');
      expect(statuses(got.report)).toMatchObject(inScope);
      expect(checkOf(got.report, 'app.L1.unit')?.status).toBe('unverifiable');
      expect(count(got.runs, 'unit', head)).toBeGreaterThanOrEqual(runs);
      const named = sourcesOf(got.report, 'app.L1.unit', got.runs).filter(id =>
        idsOf(got.runs, 'unit', head).includes(id),
      );
      expect(new Set(named).size, 'distinct samples named by the layer check').toBeGreaterThanOrEqual(runs);
      expect(count(got.runs, 'unit', p.lockCommit), 'unit processes on the base').toBe(1);
    },
    TIMEOUT,
  );

  it(
    'AC3 maintenance keeps two independent samples on each side and no third one',
    async () => {
      const stable = await maintenanceProject();
      const head = stable.commit({ 'deps.json': '{"fmt":"2.0.0"}\n' });
      const got = await stable.submit(head);
      expect(got.result).toBe('green');
      for (const side of ['delivery', 'base'] as const) {
        const flaky = await maintenanceProject({ faults: true });
        const flipped = flaky.commit({ 'deps.json': '{"fmt":"2.0.0"}\n' });
        flaky.seam.failSample('unit', side === 'base' ? flaky.base : flipped, 2);
        const bad = await flaky.submit(flipped);
        expect(flaky.seam.injected, `one ${side} sample was failed`).toHaveLength(1);
        expect(bad.result, `a ${side} sample that differs`).toBe('unverifiable');
        expect(statuses(bad.report)).toMatchObject(inScope);
        expect(checkOf(bad.report, 'app.L1.unit')?.status).toBe('unverifiable');
      }
      expect(count(got.runs, 'unit', head), 'samples on the delivery').toBe(2);
      expect(count(got.runs, 'unit', stable.base), 'samples on the base').toBe(2);
      for (const commit of [head, stable.base]) {
        const named = sourcesOf(got.report, 'app.L1.unit', got.runs).filter(id =>
          idsOf(got.runs, 'unit', commit).includes(id),
        );
        expect(new Set(named).size, 'distinct samples named by the layer check').toBe(2);
      }
    },
    TIMEOUT,
  );

  const broken: {
    label: string;
    files: Record<string, string>;
    result: string;
    expected: Record<string, string>;
    timeoutMs?: number;
  }[] = [
    {
      label: 'a new red test',
      files: { 'tests/unit/u.t': 'case one fail broken\n' },
      result: 'red',
      expected: { 'app.L1.unit': 'fail' },
    },
    {
      label: 'a locked test that is still red',
      files: { 'src/impl.txt': '' },
      result: 'red',
      expected: { 'APOS-LOCKED': 'fail', 'app.L2.acceptance': 'fail' },
    },
    {
      label: 'a skipped test',
      files: { 'tests/unit/u.t': 'case one skip\n' },
      result: 'red',
      expected: { 'APOS-INVENTORY': 'fail', 'app.L1.unit': 'unverifiable' },
    },
    {
      label: 'a missing test',
      files: { 'tests/unit/u.t': 'case other pass\n' },
      result: 'red',
      expected: { 'APOS-INVENTORY': 'fail' },
    },
    {
      label: 'a test that did not load',
      files: { 'tests/unit/u.t': 'case one load\n' },
      result: 'unverifiable',
      expected: { 'app.L1.unit': 'unverifiable' },
    },
    {
      label: 'a tool that timed out',
      files: { 'hang.txt': 'unit\n' },
      result: 'unverifiable',
      expected: { 'APOS-INVENTORY': 'unverifiable', 'app.L1.unit': 'unverifiable' },
      timeoutMs: 8_000,
    },
    {
      label: 'a tool that wrote no report',
      files: { 'noreport.txt': 'unit\n' },
      result: 'unverifiable',
      expected: { 'APOS-INVENTORY': 'unverifiable', 'app.L1.unit': 'unverifiable' },
    },
    {
      label: 'a nonzero exit after a passing report',
      files: { 'exit.txt': 'unit\n' },
      result: 'red',
      expected: { 'APOS-INVENTORY': 'unverifiable', 'app.L1.unit': 'fail' },
    },
    {
      label: 'a locked test id lost from the report',
      files: { 'drop.txt': 'acceptance\n' },
      result: 'red',
      expected: { 'APOS-LOCKED': 'fail', 'app.L2.acceptance': 'fail', 'APOS-INVENTORY': 'fail' },
    },
    {
      label: 'an edited locked test',
      files: { 'tests/acceptance/calc.t': 'case add pass\n' },
      result: 'red',
      expected: { 'APOS-LOCKED': 'fail' },
    },
  ];
  it.each(broken)(
    'AC3 sharing never turns $label green',
    async ({ files, result, expected, timeoutMs }) => {
      const p = await soloProject({ timeoutMs });
      const head = p.commit({ ...implementation, ...files });
      const got = await p.submit(head);
      expect(got.result).toBe(result);
      expect(statuses(got.report)).toMatchObject({ ...inScope, ...expected });
      expect(count(got.runs, 'acceptance', p.lockCommit), 'acceptance processes on the base').toBe(1);
    },
    TIMEOUT,
  );

  it(
    'AC4 each consuming check names its execution per tool and sample with a reason when reused',
    async () => {
      const p = await soloProject();
      const head = p.commit(implementation);
      const got = await p.submit(head);
      expect(got.result).toBe('green');
      const consumers = ['APOS-LOCKED', 'APOS-INVENTORY', 'app.L1.unit', 'app.L2.acceptance'];
      const unit = idsOf(got.runs, 'unit');
      expect(sourcesOf(got.report, 'app.L1.unit', got.runs).sort()).toEqual([...unit].sort());
      expect(sourcesOf(got.report, 'APOS-INVENTORY', got.runs)).toEqual(expect.arrayContaining(unit));
      const [atBase] = idsOf(got.runs, 'acceptance', p.lockCommit);
      for (const checkId of ['APOS-INVENTORY', 'app.L2.acceptance'])
        expect(sourcesOf(got.report, checkId, got.runs), `${checkId} names the base run`).toContain(atBase);
      const atHead = idsOf(got.runs, 'acceptance', head);
      for (const checkId of ['APOS-LOCKED', 'APOS-INVENTORY', 'app.L2.acceptance'])
        expect(
          sourcesOf(got.report, checkId, got.runs).some(id => atHead.includes(id)),
          `${checkId} names a delivery run`,
        ).toBe(true);
      for (const run of got.runs) {
        const users = consumers.filter(checkId => entriesFor(checkOf(got.report, checkId), run.id).length);
        expect(users.length, `a consumer names the ${run.tool} run`).toBeGreaterThan(0);
        const entries = users.flatMap(checkId => entriesFor(checkOf(got.report, checkId), run.id));
        for (const entry of entries) expect(namesTool(entry, run.tool), `evidence names ${run.tool}`).toBe(true);
        if (users.length > 1) expect(entries.some(hasReason), `a reason for reusing the ${run.tool} run`).toBe(true);
      }
    },
    TIMEOUT,
  );

  it(
    'AC4 execution evidence leaves out report paths and environment values',
    async () => {
      const p = await soloProject();
      const head = p.commit(implementation);
      const secret = 'sk-fixture-7f3c9a1e55';
      process.env.APOS_SHARING_SECRET = secret;
      const got = await p.submit(head);
      expect(got.result).toBe('green');
      const entries = got.runs.flatMap(run => (got.report?.checks ?? []).flatMap(check => entriesFor(check, run.id)));
      expect(entries.length, 'execution evidence is recorded').toBeGreaterThan(0);
      const evidence = JSON.stringify(entries).replaceAll('\\\\', '/');
      expect(evidence).not.toContain(p.artifacts.replaceAll('\\', '/'));
      expect(evidence).not.toMatch(/runs\/[0-9a-f-]{36}/);
      expect(JSON.stringify([got.report, p.journal.events(p.goalId)])).not.toContain(secret);
    },
    TIMEOUT,
  );

  it.each([
    { scenario: 'two layers green' as const, result: 'green' },
    { scenario: 'two layers with a new failure' as const, result: 'red' },
    { scenario: 'two tools in one layer' as const, result: 'green' },
  ])(
    'AC4 paired opt out and opt in on one commit with $scenario keep plan and verdicts and drop processes',
    async ({ scenario, result }) => {
      const { head, base, sides } = await abba(scenario);
      const [before, after, afterAgain, beforeAgain] = sides;
      for (const side of sides) {
        expect(side.report.result).toBe(result);
        expect(side.report.layers).toEqual(before.report.layers);
        expect(statuses(side.report)).toEqual(statuses(before.report));
      }
      const tools = [...new Set(before.runs.map(run => run.tool))].sort();
      for (const side of [before, beforeAgain])
        for (const tool of tools)
          expect([count(side.runs, tool, head), count(side.runs, tool, base)], `${tool} without opt in`).toEqual([
            2, 2,
          ]);
      for (const side of [after, afterAgain]) {
        for (const tool of tools) {
          expect(count(side.runs, tool, base), `${tool} on the base with opt in`).toBe(1);
          if (tool === 'acceptance') expect(count(side.runs, tool, head)).toBeGreaterThanOrEqual(2);
          else expect(count(side.runs, tool, head), `${tool} on the delivery with opt in`).toBe(1);
        }
        expect(side.runs.length).toBeLessThan(before.runs.length);
      }
      expect(after.runs.length).toBe(afterAgain.runs.length);
      expect(disjoint(idsOf(after.runs), idsOf(afterAgain.runs))).toBe(true);
    },
    TIMEOUT,
  );
});
