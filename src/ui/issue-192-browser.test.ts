import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { buildCli, cleanup, selectedProject } from '../e2e/issue-192-fixture.test-support.js';

beforeAll(buildCli, 120_000);
afterAll(cleanup);

it('AC-5 shows the wait coverage on the Goal detail in Chromium', async () => {
  const chrome = process.env.APOS_UI_CHROME ?? process.env.CHROME_PATH;
  expect(chrome, 'set APOS_UI_CHROME to a Chromium executable').toBeTruthy();
  const p = selectedProject();
  const server = await p.ui();
  try {
    const result = spawnSync(
      chrome!,
      [
        '--headless',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--virtual-time-budget=4000',
        '--dump-dom',
        `${server.url}/#GOAL-001`,
      ],
      { encoding: 'utf8', timeout: 30_000 },
    );
    expect(result.status, result.stderr).toBe(0);
    const visible = result.stdout
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ');
    expect(visible).toContain('GOAL-001');
    expect(visible).toMatch(/chờ[^<]*(không xác định|chưa có)/i);
  } finally {
    server.child.kill();
  }
}, 50_000);
