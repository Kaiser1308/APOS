import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildCli, cleanup, multiProject, selectedProject } from '../e2e/issue-192-fixture.test-support.js';
import { openBrowser } from '../e2e/issue-192-browser.test-support.js';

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

const renderedWaitSnapshot = {
  schemaVersion: 1,
  goalId: 'GOAL-001',
  selectionEventId: 'EV-192-3',
  asOf: '2026-12-10T03:51:00.000Z',
  coverage: 'partial',
  goal: {
    recordedMinutes: 581,
    error: null,
    intervals: [
      {
        waitId: '11111111-1111-4111-8111-111111111111',
        scope: 'goal',
        reason: 'external-grant',
        by: 'tester',
        note: 'grant',
        startedAt: '2026-12-09T18:10:00.000Z',
        endedAt: '2026-12-10T03:51:00.000Z',
        status: 'resolved',
        endBy: 'tester',
        endNote: 'received',
      },
    ],
  },
  packages: [
    {
      packageId: 'WP-01',
      occurrenceId: 'EV-192-PKG-A',
      recordedMinutes: 37,
      error: null,
      intervals: [
        {
          waitId: '22222222-2222-4222-8222-222222222222',
          scope: 'package:WP-01',
          reason: 'human-decision',
          by: 'tester',
          note: 'review',
          startedAt: '2026-12-10T03:14:00.000Z',
          endedAt: null,
          status: 'open',
          endBy: null,
          endNote: null,
        },
      ],
    },
    {
      packageId: 'WP-02',
      occurrenceId: 'EV-192-PKG-B',
      recordedMinutes: 23,
      error: null,
      intervals: [
        {
          waitId: '33333333-3333-4333-8333-333333333333',
          scope: 'package:WP-02',
          reason: 'external-grant',
          by: 'tester',
          note: 'approval',
          startedAt: '2026-12-10T02:00:00.000Z',
          endedAt: '2026-12-10T02:23:00.000Z',
          status: 'resolved',
          endBy: 'tester',
          endNote: 'received',
        },
      ],
    },
  ],
};

async function panelProxy(origin: string) {
  let unavailable = false;
  let requests = 0;
  const server = createServer(async (req, res) => {
    if ((req.url ?? '').split('?')[0] === '/api/goals/GOAL-001/waits') {
      requests++;
      res.writeHead(unavailable ? 503 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(unavailable ? { error: 'unavailable' } : renderedWaitSnapshot));
      return;
    }
    try {
      const upstream = await fetch(`${origin}${req.url ?? '/'}`);
      res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'text/plain' });
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch {
      res.writeHead(502);
      res.end();
    }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    fail() {
      unavailable = true;
    },
    count() {
      return requests;
    },
    close: () => new Promise<void>(resolve => server.close(() => resolve())),
  };
}

async function waitForRegion(browser: Awaited<ReturnType<typeof openBrowser>>) {
  const deadline = Date.now() + 5000;
  let region = await browser.region();
  while ((region.count === 0 || !region.text.includes('581')) && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 100));
    region = await browser.region();
  }
  return region;
}

it('AC-5 named wait region shows snapshot scopes while wall time remains separately labeled', async () => {
  const chrome = process.env.APOS_UI_CHROME ?? process.env.CHROME_PATH;
  expect(chrome, 'set APOS_UI_CHROME to Chromium').toBeTruthy();
  const p = multiProject();
  p.setSelectedAt('2026-12-09T18:00:00.000Z', 480, 'ask', true);
  const packages = p.run('package', 'list', 'GOAL-001');
  expect(packages.status, packages.stderr).toBe(0);
  expect(JSON.parse(packages.stdout)).toMatchObject({ 'WP-01': { status: 'pending' }, 'WP-02': { status: 'pending' } });
  p.setNow('2026-12-10T03:51:00.000Z');
  const server = await p.ui();
  const proxy = await panelProxy(server.url);
  const browser = await openBrowser(chrome!, `${proxy.url}/#GOAL-001`);
  try {
    const region = await waitForRegion(browser);
    expect(region.count, 'one named accessible waiting region').toBe(1);
    expect(region.text).toMatch(/581/);
    expect(region.text).toMatch(/(partial|incomplete|không đầy đủ|chỉ.*đã ghi)/i);
    expect(region.text).toMatch(/(unknown|không xác định)/i);
    expect(region.text).toMatch(/(as of|asof|tính đến|mốc)/i);
    const localHour = Number(await browser.evaluate(`new Date('2026-12-10T03:51:00.000Z').getHours()`));
    const twelveHour = localHour % 12 || 12;
    expect(region.text).toMatch(new RegExp(`(?:0?3|0?${localHour}|0?${twelveHour}):51`));
    const localDay = Number(await browser.evaluate(`new Date('2026-12-10T03:51:00.000Z').getDate()`));
    expect(region.text).toMatch(new RegExp(`\\b(?:10|0?${localDay})\\b`));
    expect(region.text).toMatch(/2026/);
    expect(region.text).toMatch(/(?:12|dec(?:ember)?|tháng\s*12|thg\s*12)/i);
    expect(region.text).toMatch(/(selection|selected|period|kỳ|chọn)/i);
    expect(region.text).toContain('WP-01');
    expect(region.text).toContain('WP-02');
    expect(region.text).toMatch(/\b37\b/);
    expect(region.text).toMatch(/\b23\b/);
    expect(region.text).toMatch(/(open|đang chờ|đang mở)/i);
    expect(region.text).toMatch(/(resolved|closed|đã giải quyết|đã đóng|kết thúc)/i);
    const associations = await browser.evaluate(`(() => {
      const root = document.createElement('div');
      root.innerHTML = ${JSON.stringify(region.html)};
      const texts = [root, ...root.querySelectorAll('*')].map(node => node.textContent || '');
      const has = (id, other, amount, status) => texts.some(text => text.includes(id) && !text.includes(other) && new RegExp('(^|[^0-9])' + amount + '([^0-9]|$)').test(text) && status.test(text));
      return [has('WP-01', 'WP-02', 37, /(open|đang chờ|đang mở)/i), has('WP-02', 'WP-01', 23, /(resolved|closed|đã giải quyết|đã đóng|kết thúc)/i)];
    })()`);
    expect(associations).toEqual([true, true]);
    expect(region.text).not.toMatch(/\b10\s*(phút|min(?:ute)?s?)\s*(làm việc|working|productive)/i);
    const clicked = await browser.evaluate(
      `(() => { const s = [...document.querySelectorAll('summary')].find(x => x.innerText.includes('Chi tiết vận hành')); if (!s) return false; if (!s.parentElement.open) s.click(); return true; })()`,
    );
    expect(clicked).toBe(true);
    const wall = await browser.evaluate(
      `(() => { const label = [...document.querySelectorAll('small')].find(x => x.innerText.trim() === 'Wall time since selection'); return label?.parentElement?.innerText || ''; })()`,
    );
    expect(String(wall)).toMatch(/\b591\b/);
  } finally {
    browser.close();
    await proxy.close();
    server.child.kill();
  }
}, 50_000);

it('AC-5 wait region replaces a successful snapshot after endpoint failure without stale or zero totals', async () => {
  const chrome = process.env.APOS_UI_CHROME ?? process.env.CHROME_PATH;
  expect(chrome, 'set APOS_UI_CHROME to Chromium').toBeTruthy();
  const p = multiProject();
  p.setSelectedAt('2026-12-09T18:00:00.000Z', 480, 'ask', true);
  const packages = p.run('package', 'list', 'GOAL-001');
  expect(packages.status, packages.stderr).toBe(0);
  expect(JSON.parse(packages.stdout)).toMatchObject({ 'WP-01': { status: 'pending' }, 'WP-02': { status: 'pending' } });
  p.setNow('2026-12-10T03:51:00.000Z');
  const server = await p.ui();
  const proxy = await panelProxy(server.url);
  const browser = await openBrowser(chrome!, `${proxy.url}/#GOAL-001`);
  try {
    const initial = await waitForRegion(browser);
    expect(initial.count, 'one named accessible waiting region').toBe(1);
    expect(initial.text).toContain('581');
    expect(initial.text).toContain('37');
    const before = proxy.count();
    expect(before).toBeGreaterThan(0);
    proxy.fail();
    await browser.evaluate(`document.dispatchEvent(new Event('visibilitychange'))`);
    const end = Date.now() + 10_000;
    while (proxy.count() <= before && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 100));
    expect(proxy.count()).toBeGreaterThan(before);
    let failed = await browser.region();
    while (!/(unavailable|không khả dụng)/i.test(failed.text) && Date.now() < end) {
      await new Promise(resolve => setTimeout(resolve, 100));
      failed = await browser.region();
    }
    expect(failed.count).toBe(1);
    expect(failed.text).toMatch(/(unavailable|không khả dụng)/i);
    expect(failed.text).not.toMatch(/\b(581|37|23)\b/);
    expect(failed.text).not.toMatch(/\b0\s*(?:minutes?|mins?|phút)\b/i);
    expect(failed.text).not.toMatch(/(?:recorded|chờ|waiting|goal|package)[^\n]{0,30}(?:^|\s)0(?:\s|$)/i);
    expect(await browser.evaluate(`document.body.innerText.includes('GOAL-001')`)).toBe(true);
  } finally {
    browser.close();
    await proxy.close();
    server.child.kill();
  }
}, 50_000);
