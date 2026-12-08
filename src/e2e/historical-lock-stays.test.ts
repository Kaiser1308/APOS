import { afterEach, expect, it } from 'vitest';
import { rmSync } from 'node:fs';
import {
  closedThenLocked,
  PACKAGE_JSON,
  PACKAGE_LOCK,
  returns,
  withoutHistorical,
} from './historical-lock.test-support.js';

const dirs: string[] = [];
afterEach(() => {
  process.exitCode = undefined;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('AC9 unchanged locked bytes and source and manifest changes keep the package gate green', async () => {
  const { p } = await closedThenLocked(dirs);
  const candidate = p.commit(
    {
      'src/two.cjs': returns(4),
      'package.json': PACKAGE_JSON.replace('1.0.0', '1.0.1'),
      'package-lock.json': PACKAGE_LOCK.replace('1.0.0', '1.0.1'),
    },
    'source and manifest changes',
  );
  const result = await p.invoke('package', 'submit', 'GOAL-2', 'WP-MAIN', '--commit', candidate);
  expect(result.code).toBe(0);
}, 300_000);
