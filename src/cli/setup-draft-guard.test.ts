import { afterEach, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { runCli } from '../cli.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'apos-draft-guard-'));
  dirs.push(dir);
  execFileSync('git', ['init', '-q', dir]);
  mkdirSync(join(dir, '.apos'));
  const file = join(dir, '.apos', 'project.yaml');
  const out: string[] = [];
  const err: string[] = [];
  const invoke = (...args: string[]) =>
    runCli(['--repo', dir, 'setup', 'draft', ...args], {
      write: line => out.push(line),
      writeError: line => err.push(line),
    });
  return { dir, file, invoke, out, err };
}

for (const text of [
  // v3 is the risk setup now; the first version this build does not know is 4.
  'schemaVersion: 4\nparts: {}\nextra: dirty\n',
  '{"schemaVersion":4,"parts":{},"extra":"dirty"}\n',
]) {
  it('refuses an unsupported setup even with --force and preserves its bytes', async () => {
    const { file, invoke, out, err } = fixture();
    writeFileSync(file, text);
    await expect(invoke('--force')).rejects.toThrow(/schemaVersion.*(?:upgrade|newer)/i);
    expect(readFileSync(file, 'utf8')).toBe(text);
    expect(out).toEqual([]);
    expect(err).toEqual([]);
  });
}

it('preserves malformed setup with --force and explains recovery', async () => {
  const { file, invoke } = fixture();
  const text = 'schemaVersion: [\n';
  writeFileSync(file, text);
  await expect(invoke('--force')).rejects.toThrow(/(?:cannot be read|invalid).*(?:restore|repair)/i);
  expect(readFileSync(file, 'utf8')).toBe(text);
});

it.skipIf(process.platform === 'win32')('does not follow a setup symlink, even with --force', async () => {
  const { dir, file, invoke } = fixture();
  const target = join(dir, 'target');
  writeFileSync(target, 'schemaVersion: 3\n');
  symlinkSync(target, file);
  await expect(invoke('--force')).rejects.toThrow(/symlink/i);
  expect(readFileSync(target, 'utf8')).toBe('schemaVersion: 3\n');
});

it.skipIf(process.platform === 'win32')('refuses a dangling setup symlink before creating its target', async () => {
  const { dir, file, invoke } = fixture();
  const target = join(dir, 'missing');
  symlinkSync(target, file);
  await expect(invoke('--force')).rejects.toThrow(/symlink/i);
  expect(() => readFileSync(target)).toThrow();
});

it('keeps the existing draft behavior for supported v1 and v2', async () => {
  const { file, invoke } = fixture();
  writeFileSync(file, 'schemaVersion: 1\n');
  await invoke('--force');
  expect(readFileSync(file, 'utf8')).toContain('schemaVersion: 2');
  const v2 = 'schemaVersion: 2\nparts:\n  app:\n    root: .\n    layers: {}\n';
  writeFileSync(file, v2);
  await expect(invoke()).rejects.toThrow(/pass --force/);
  expect(readFileSync(file, 'utf8')).toBe(v2);
  await invoke('--force');
  expect(readFileSync(file, 'utf8')).toContain('schemaVersion: 2');
  expect(readFileSync(file, 'utf8')).not.toBe(v2);
});
