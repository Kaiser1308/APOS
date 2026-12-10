import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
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

it('AC-5 accessible Goal detail shows a real recorded overnight wait', async () => {
  const chrome = process.env.APOS_UI_CHROME ?? process.env.CHROME_PATH;
  expect(chrome, 'set APOS_UI_CHROME to a Chromium executable').toBeTruthy();
  const p = selectedProject();
  p.setSelectedAt('2026-12-09T18:00:00.000Z', 480);
  p.addEvents([
    {
      id: '6979b1d0-3ef0-5eee-bcdf-f83f364e26ef',
      goalId: 'GOAL-001',
      type: 'wait-started',
      at: '2026-12-09T18:10:00.000Z',
      data: {
        waitId: '11111111-1111-4111-8111-111111111111',
        selectionEventId: 'EV-192-3',
        scope: 'goal',
        reason: 'external-grant',
        by: 'tester',
        note: 'grant',
      },
    },
    {
      id: '0a647ac4-5256-5df3-aab7-4ea7f3d211a7',
      goalId: 'GOAL-001',
      type: 'wait-ended',
      at: '2026-12-10T03:51:00.000Z',
      data: { waitId: '11111111-1111-4111-8111-111111111111', resolution: 'resolved', by: 'tester', note: 'received' },
    },
  ]);
  p.setNow('2026-12-10T03:51:00.000Z');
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
    expect(visible).toContain('581');
    expect(visible).toMatch(/chờ/i);
    expect(result.stdout).toMatch(/<main\b/i);
  } finally {
    server.child.kill();
  }
}, 50_000);

it('AC-5 endpoint failure announces unavailable while the existing Goal detail remains readable', async () => {
  const chrome = process.env.APOS_UI_CHROME ?? process.env.CHROME_PATH;
  expect(chrome, 'set APOS_UI_CHROME to a Chromium executable').toBeTruthy();
  const p = selectedProject();
  const server = await p.ui();
  const proxy = createServer(async (req, res) => {
    if (req.url === '/api/goals/GOAL-001/waits') {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unavailable' }));
      return;
    }
    try {
      const upstream = await fetch(`${server.url}${req.url ?? '/'}`);
      res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'text/plain' });
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.writeHead(502);
      res.end();
    }
  });
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const port = (proxy.address() as AddressInfo).port;
  try {
    const child = spawn(
      chrome!,
      [
        '--headless',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        '--virtual-time-budget=4000',
        '--dump-dom',
        `http://127.0.0.1:${port}/#GOAL-001`,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let output = '';
    let error = '';
    child.stdout.on('data', data => {
      output += String(data);
    });
    child.stderr.on('data', data => {
      error += String(data);
    });
    const status = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    expect(status, error).toBe(0);
    const visible = output
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ');
    expect(visible).toContain('GOAL-001');
    expect(visible).toMatch(/(không khả dụng|unavailable)/i);
  } finally {
    await new Promise<void>(resolve => proxy.close(() => resolve()));
    server.child.kill();
  }
}, 50_000);
