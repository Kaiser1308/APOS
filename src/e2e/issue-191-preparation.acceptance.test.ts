import { expect, it } from 'vitest';
import { rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { issue191Fixture } from './issue-191-preparation.test-support.js';

it('AC-1 prepares declared pnpm for both checks and locked acceptance', async () => {
  const p = await issue191Fixture();
  try {
    const setupFile = join(p.dir, '.apos', 'project.yaml');
    const mutable = JSON.parse(readFileSync(setupFile, 'utf8'));
    mutable.dependencyPreparation.version = '1.0.0';
    writeFileSync(setupFile, JSON.stringify(mutable));
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    expect(p.lines().filter(line => line.startsWith('install ')).length).toBeGreaterThanOrEqual(3);
    expect(p.lines()).not.toContain('script-ran');
    expect(p.lines()).toEqual(
      expect.arrayContaining([
        'check first DELIVERY false',
        'check second DELIVERY false',
        'check acceptance DELIVERY false',
      ]),
    );
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-2 uses exact checkouts and keeps mutations private', async () => {
  const p = await issue191Fixture();
  try {
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    expect(p.lines()).toEqual(
      expect.arrayContaining([
        'check first BASE false',
        'check first DELIVERY false',
        'check second BASE false',
        'check second DELIVERY false',
      ]),
    );
    expect(p.lines().some(line => /check second .* true/.test(line))).toBe(false);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-3 failed preparation prevents checks and retry prepares afresh', async () => {
  const p = await issue191Fixture();
  try {
    process.env.FIXTURE_FAIL = 'yes';
    const first = await p.submit();
    expect(first.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    expect(JSON.stringify(first.output)).toMatch(/prepar|registry denied/i);
    delete process.env.FIXTURE_FAIL;
    writeFileSync(p.trace, '');
    const retry = await p.submit();
    expect(retry.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-4 prepared package and close gate retain locked failure', async () => {
  const p = await issue191Fixture();
  try {
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    expect(p.lines().filter(line => line === 'check acceptance DELIVERY false').length).toBeGreaterThanOrEqual(2);
    process.env.FIXTURE_CLOSE_FAIL = 'yes';
    const close = p.close();
    expect(close?.layers?.runs).toEqual(expect.arrayContaining([expect.objectContaining({ layer: 'L2' })]));
    expect(JSON.stringify(close)).toContain('locked test tests.acceptance.calc::add is fail');
    expect(close?.result).not.toBe('green');
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-5 npm projects copy safe dependencies into isolated checkouts', async () => {
  const p = await issue191Fixture(false);
  try {
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(false);
    expect(p.lines()).toEqual(expect.arrayContaining(['check first DELIVERY false', 'check second DELIVERY false']));
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-7 existing close runs the locked L2 test independently', async () => {
  const p = await issue191Fixture(false);
  try {
    const result = await p.submit();
    if (result.output.result !== 'green')
      console.log('gate evidence', JSON.stringify(result.output), JSON.stringify(p.lines()));
    expect(result.output.result).toBe('green');
    expect(p.lines().filter(line => line === 'check first DELIVERY false')).toHaveLength(1);
    expect(p.lines().filter(line => line === 'check acceptance DELIVERY false').length).toBeGreaterThanOrEqual(2);
    process.env.FIXTURE_CLOSE_FAIL = 'yes';
    const close = p.close();
    expect(close?.layers?.runs).toEqual(expect.arrayContaining([expect.objectContaining({ layer: 'L2' })]));
    expect(JSON.stringify(close)).toContain('locked test tests.acceptance.calc::add is fail');
    expect(close?.result).toBe('red');
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-5 npm failed fresh installation stays non-green and a retry succeeds', async () => {
  const p = await issue191Fixture(false);
  try {
    rmSync(join(p.dir, 'node_modules'), { recursive: true, force: true });
    process.env.FIXTURE_NPM_FAIL = 'yes';
    const failed = await p.submit();
    expect(failed.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(true);
    expect(p.lines().some(line => line.startsWith('check '))).toBe(true);
    delete process.env.FIXTURE_NPM_FAIL;
    writeFileSync(p.trace, '');
    const retry = await p.submit();
    expect(retry.output.result).toBe('green');
    expect(p.lines().some(line => line.startsWith('npm '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-1 setup probe prepares its requested committed setup', async () => {
  const p = await issue191Fixture();
  try {
    process.env.FIXTURE_BOOTSTRAP = 'yes';
    const control = await p.probe(p.head);
    expect(control.error).toBeUndefined();
    delete process.env.FIXTURE_BOOTSTRAP;
    writeFileSync(p.trace, '');
    const result = await p.probe(p.head);
    expect(result.error).toBeUndefined();
    expect(result.out).toContain('probe passed');
    expect(p.lines().some(line => line.startsWith('install '))).toBe(true);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-1 rejects an empty pnpm version before invoking checks', async () => {
  const p = await issue191Fixture();
  try {
    const setupFile = join(p.dir, '.apos', 'project.yaml');
    const invalid = JSON.parse(readFileSync(setupFile, 'utf8'));
    invalid.dependencyPreparation.version = '';
    const commit = p.commit({ '.apos/project.yaml': JSON.stringify(invalid) }, 'invalid setup');
    writeFileSync(p.trace, '');
    process.env.FIXTURE_BOOTSTRAP = 'yes';
    const result = await p.probe(commit);
    expect(result.error ?? '').toMatch(/dependencyPreparation|pnpm.*version/i);
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-1 refuses a mismatched installed pnpm before any check', async () => {
  const p = await issue191Fixture();
  try {
    process.env.FIXTURE_VERSION = '9.99.1';
    const result = await p.submit();
    expect(result.output.result).not.toBe('green');
    expect(p.lines().some(line => line.startsWith('check '))).toBe(false);
    expect(JSON.stringify(result.output)).toMatch(/version|pnpm/i);
    expect(p.lines().some(line => line.startsWith('install '))).toBe(false);
  } finally {
    p.cleanup();
  }
}, 120_000);

it('AC-7 ineligible tools retain distinct independent processes', async () => {
  const p = await issue191Fixture(false, false);
  try {
    const result = await p.submit();
    expect(result.output.result).toBe('green');
    expect(p.lines().filter(line => line === 'check first DELIVERY false').length).toBeGreaterThanOrEqual(2);
    expect(p.lines().filter(line => line === 'check acceptance DELIVERY false').length).toBeGreaterThanOrEqual(2);
  } finally {
    p.cleanup();
  }
}, 120_000);
