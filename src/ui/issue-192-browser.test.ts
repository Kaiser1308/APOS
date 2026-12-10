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

it('AC-5 keyboard navigation reaches readable wait coverage in the accessibility tree', async () => {
  const chrome = process.env.APOS_UI_CHROME ?? process.env.CHROME_PATH;
  expect(chrome, 'set APOS_UI_CHROME to a Chromium executable').toBeTruthy();
  const p = selectedProject();
  const server = await p.ui();
  const child = spawn(
    chrome!,
    ['--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let socket: WebSocket | undefined;
  try {
    const port = await new Promise<string>((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(new Error('Chromium debug timeout')), 15_000);
      child.stderr.on('data', data => {
        output += String(data);
        const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(output);
        if (match) {
          clearTimeout(timer);
          resolve(new URL(match[1]!).port);
        }
      });
      child.once('error', reject);
    });
    const targets = (await fetch(`http://127.0.0.1:${port}/json/list`).then(response => response.json())) as {
      type: string;
      webSocketDebuggerUrl: string;
    }[];
    const page = targets.find(target => target.type === 'page');
    expect(page).toBeTruthy();
    socket = new WebSocket(page!.webSocketDebuggerUrl);
    await new Promise<void>((resolve, reject) => {
      socket!.onopen = () => resolve();
      socket!.onerror = () => reject(new Error('CDP socket error'));
    });
    let id = 0;
    const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
    socket.onmessage = event => {
      const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message: string } };
      if (!message.id) return;
      const pending = waiting.get(message.id);
      if (!pending) return;
      waiting.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message));
      else pending.resolve(message.result);
    };
    const command = (method: string, params: object = {}) =>
      new Promise<unknown>((resolve, reject) => {
        const next = ++id;
        waiting.set(next, { resolve, reject });
        socket!.send(JSON.stringify({ id: next, method, params }));
      });
    await command('Page.enable');
    await command('Page.navigate', { url: `${server.url}/#GOAL-001` });
    const deadline = Date.now() + 10_000;
    let text = '';
    while (Date.now() < deadline) {
      const result = (await command('Runtime.evaluate', {
        expression: 'document.body?.innerText || ""',
        returnByValue: true,
      })) as { result: { value: string } };
      text = result.result.value;
      if (text.includes('GOAL-001')) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    expect(text).toContain('GOAL-001');
    await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const focus = (await command('Runtime.evaluate', {
      expression: 'document.activeElement?.innerText || ""',
      returnByValue: true,
    })) as { result: { value: string } };
    expect(focus.result.value).toMatch(/skip to content/i);
    const tree = await command('Accessibility.getFullAXTree');
    expect(JSON.stringify(tree)).toMatch(/chờ.*(không xác định|chưa có)/i);
  } finally {
    socket?.close();
    child.kill();
    server.child.kill();
  }
}, 50_000);
