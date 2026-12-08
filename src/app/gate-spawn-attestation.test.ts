import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { GateSamples, type Sample, type SampleRequest } from './gate-samples.js';
import { ToolRunner } from './layer-runner.js';
import { ShellExecutor, type CommandExecutor, type ExecResult } from './shell-executor.js';
import type { LayerSpec } from '../domain/project-setup.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const REPORT =
  '<testsuite><testcase classname="A" name="a"></testcase><testcase classname="A" name="b"></testcase></testsuite>';

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'apos-spawn-attestation-'));
  const artifacts = mkdtempSync(join(tmpdir(), 'apos-spawn-attestation-artifacts-'));
  dirs.push(dir, artifacts);
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.email', 'attest@example.test');
  git('config', 'user.name', 'Attest Test');
  writeFileSync(join(dir, 'unit.cjs'), `require('fs').writeFileSync(process.argv[2], ${JSON.stringify(REPORT)})`);
  git('add', '-A');
  git('commit', '-qm', 'test');
  return { dir, artifacts, commit: git('rev-parse', 'HEAD') };
}

const tool: LayerSpec = { id: 'unit', command: 'node unit.cjs {report}', format: 'junit', shareInGate: true };

/** Two full-layer reads of the same tool, commit and slot in one gate: the run ids, and the tests each consumer saw. */
function twoReads(executor: CommandExecutor) {
  const { dir, artifacts, commit } = repo();
  const runner = new ToolRunner(dir, { artifactRoot: artifacts, executor, timeoutMs: 60_000 });
  const gate = new GateSamples<Sample>();
  const read = () => {
    const request: SampleRequest = { gate, setup: 'setup1', side: 'base', slot: 0, evidence: [] };
    const result = runner.layerTests(commit, 'app', '.', 'L1', [tool], undefined, request);
    expect(result.problems).toEqual([]);
    return { runId: request.evidence[0]!.runId, result };
  };
  return [read(), read()] as const;
}

/** Runs the command without ShellExecutor, as a hand-written executor would. */
function ownSpawn(command: string, cwd: string, env: Record<string, string>): ExecResult {
  const result = spawnSync(command, { shell: true, cwd, env: { ...process.env, ...env }, encoding: 'utf8' });
  return { exitCode: result.status, timedOut: false, output: `${result.stdout}${result.stderr}` };
}

it('shares the sample of a subclass that spawns through ShellExecutor.run with the same inputs', () => {
  const faithful = new (class extends ShellExecutor {
    override run(command: string, cwd: string, env: Record<string, string>, timeoutMs: number) {
      return super.run(command, cwd, env, timeoutMs);
    }
  })();
  const [first, second] = twoReads(faithful);
  expect(second.runId).toBe(first.runId);
});

it('runs independently when a subclass adds environment before spawning', () => {
  const adds = new (class extends ShellExecutor {
    override run(command: string, cwd: string, env: Record<string, string>, timeoutMs: number) {
      return super.run(command, cwd, { ...env, APOS_HIDDEN_INPUT: 'x' }, timeoutMs);
    }
  })();
  const [first, second] = twoReads(adds);
  expect(second.runId).not.toBe(first.runId);
});

it('runs independently when a subclass changes the command or the working directory', () => {
  const command = new (class extends ShellExecutor {
    override run(cmd: string, cwd: string, env: Record<string, string>, timeoutMs: number) {
      return super.run(`${cmd} `, cwd, env, timeoutMs);
    }
  })();
  const [a, b] = twoReads(command);
  expect(b.runId).not.toBe(a.runId);
  const directory = new (class extends ShellExecutor {
    override run(cmd: string, cwd: string, env: Record<string, string>, timeoutMs: number) {
      return super.run(cmd, `${cwd}/.`, env, timeoutMs);
    }
  })();
  const [c, d] = twoReads(directory);
  expect(d.runId).not.toBe(c.runId);
});

it('runs independently when a subclass does not spawn through super.run or returns another object', () => {
  const own = new (class extends ShellExecutor {
    override run(command: string, cwd: string, env: Record<string, string>) {
      return ownSpawn(command, cwd, env);
    }
  })();
  const [a, b] = twoReads(own);
  expect(b.runId).not.toBe(a.runId);
  const copies = new (class extends ShellExecutor {
    override run(command: string, cwd: string, env: Record<string, string>, timeoutMs: number) {
      return { ...super.run(command, cwd, env, timeoutMs) };
    }
  })();
  const [c, d] = twoReads(copies);
  expect(d.runId).not.toBe(c.runId);
});

it('runs independently for an executor that only declares an execution context', () => {
  const shell = new ShellExecutor();
  const declares: CommandExecutor = {
    shell: shell.shell,
    executionContext: env => shell.executionContext(env),
    run: (command, cwd, env) => ownSpawn(command, cwd, env),
  };
  const [first, second] = twoReads(declares);
  expect(second.runId).not.toBe(first.runId);
});

it('freezes a shared sample so one consumer cannot change what another sees', () => {
  const [first, second] = twoReads(new ShellExecutor());
  expect(second.runId).toBe(first.runId);
  const outcome = first.result.tests[0]!;
  const original = outcome.status;
  expect(() => {
    (outcome as { status: string }).status = 'fail';
  }).toThrow(TypeError);
  expect(second.result.tests[0]!.status).toBe(original);
});
