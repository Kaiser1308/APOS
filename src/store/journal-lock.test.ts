import { afterEach, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JournalLock } from './journal-lock.js';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const home = () => {
  const dir = mkdtempSync(join(tmpdir(), 'apos-journal-lock-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'events'));
  return dir;
};
const held = (dir: string) => existsSync(join(dir, '.apos.lock'));

it('runs a read nested in a locked section directly, without waiting on itself or rebuilding', () => {
  const dir = home();
  const lock = new JournalLock(dir);
  let rebuilds = 0;
  // As in the journal, a rebuild records the logs it read through `synced`.
  const rebuild = () =>
    lock.synced(() => {
      rebuilds++;
    });
  lock.run(rebuild);
  writeFileSync(join(dir, 'events', 'GOAL-001.jsonl'), 'x\n');
  const value = lock.run(() => lock.read(rebuild, () => (held(dir) ? 'inside the lock' : 'no lock')));
  expect(value).toBe('inside the lock');
  expect(rebuilds).toBe(1);
  // Outside any section, the changed log makes the read rebuild first, under the lock.
  expect(lock.read(rebuild, () => held(dir))).toBe(true);
  expect(rebuilds).toBe(2);
  expect(lock.read(rebuild, () => held(dir))).toBe(true);
  expect(rebuilds).toBe(2);
  expect(held(dir)).toBe(false);
}, 30_000);

it('releases the lock when the extraction or the rebuild throws, and does not mark a failed rebuild as in sync', () => {
  const dir = home();
  const lock = new JournalLock(dir);
  expect(() =>
    lock.read(
      () => {},
      () => {
        throw new Error('extract failed');
      },
    ),
  ).toThrow('extract failed');
  expect(held(dir)).toBe(false);
  writeFileSync(join(dir, 'events', 'GOAL-001.jsonl'), 'x\n');
  let attempts = 0;
  const failing = () =>
    lock.synced(() => {
      attempts++;
      throw new Error('rebuild failed');
    });
  expect(() => lock.read(failing, () => 'value')).toThrow('rebuild failed');
  expect(held(dir)).toBe(false);
  expect(() => lock.read(failing, () => 'value')).toThrow('rebuild failed');
  expect(attempts).toBe(2);
}, 30_000);
