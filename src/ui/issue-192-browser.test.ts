import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildCli, cleanup, multiProject, selectedProject } from '../e2e/issue-192-fixture.test-support.js';
import { browserExecutable, openBrowser, panelFactsMatch } from '../e2e/issue-192-browser.test-support.js';

beforeAll(buildCli, 120_000);
afterAll(cleanup);

it('AC-5 shows the wait coverage on the Goal detail in Chromium', async () => {
  const chrome = browserExecutable();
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
  const chrome = browserExecutable();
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
  const chrome = browserExecutable();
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
  const chrome = browserExecutable();
  expect(chrome, 'set APOS_UI_CHROME to a Chromium executable').toBeTruthy();
  const p = selectedProject();
  const server = await p.ui();
  const browser = await openBrowser(chrome!, `${server.url}/#GOAL-001`);
  try {
    let region = await browser.region();
    for (let i = 0; i < 80 && (i === 0 || region.count !== 1); i++) {
      await browser.command('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      await browser.command('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'Tab',
        code: 'Tab',
        windowsVirtualKeyCode: 9,
      });
      const expandable = await browser.evaluate(
        `(() => { const e = document.activeElement; return e?.tagName === 'SUMMARY' ? !e.parentElement.open : e?.getAttribute('aria-expanded') === 'false'; })()`,
      );
      if (expandable) {
        await browser.command('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Enter',
          code: 'Enter',
          windowsVirtualKeyCode: 13,
          text: '\r',
          unmodifiedText: '\r',
        });
        await browser.command('Input.dispatchKeyEvent', {
          type: 'keyUp',
          key: 'Enter',
          code: 'Enter',
          windowsVirtualKeyCode: 13,
        });
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      region = await browser.region();
    }
    expect(region.count, 'named waiting region exists in accessibility tree after keyboard navigation').toBe(1);
    for (let i = 0; i < 30 && !region.inViewport; i++) {
      await browser.command('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: 'PageDown',
        code: 'PageDown',
        windowsVirtualKeyCode: 34,
      });
      await browser.command('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: 'PageDown',
        code: 'PageDown',
        windowsVirtualKeyCode: 34,
      });
      await new Promise(resolve => setTimeout(resolve, 100));
      region = await browser.region();
    }
    expect(region.inViewport, 'keyboard navigation reaches the visible region').toBe(true);
    expect(region.text).toMatch(/chờ|wait/i);
  } finally {
    browser.close();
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

async function panelProxy(origin: string, snapshot = renderedWaitSnapshot) {
  let unavailable = false;
  let requests = 0;
  const server = createServer(async (req, res) => {
    if ((req.url ?? '').split('?')[0] === '/api/goals/GOAL-001/waits') {
      requests++;
      res.writeHead(unavailable ? 503 : 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(unavailable ? { error: 'unavailable' } : snapshot));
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
  const chrome = browserExecutable();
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
    expect(region.text).toMatch(/(selection|selected|period|kỳ|chọn)/i);
    expect(region.text).toContain('WP-01');
    expect(region.text).toContain('WP-02');
    expect(region.text).toMatch(/\b37\b/);
    expect(region.text).toMatch(/\b23\b/);
    expect(region.text).toMatch(/(open|đang chờ|đang mở)/i);
    expect(region.text).toMatch(/(resolved|closed|đã giải quyết|đã đóng|kết thúc)/i);
    expect(
      panelFactsMatch(await browser.regionFacts(), renderedWaitSnapshot.asOf),
      'package occurrence groups and asOf instant',
    ).toBe(true);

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
  const chrome = browserExecutable();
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
    expect(
      panelFactsMatch(await browser.regionFacts(), renderedWaitSnapshot.asOf),
      'initial package groups and asOf instant',
    ).toBe(true);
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
    expect(
      (await browser.regionFacts()).times.some(
        item =>
          item.visible &&
          /(?:^|\s)(?:As of|Tính đến)(?:\s|$)/i.test(item.label ?? '') &&
          item.datetime === renderedWaitSnapshot.asOf,
      ),
    ).toBe(false);
    expect(failed.text).not.toMatch(/\b0\s*(?:minutes?|mins?|phút)\b/i);
    expect(failed.text).not.toMatch(/(?:recorded|chờ|waiting|goal|package)[^\n]{0,30}(?:^|\s)0(?:\s|$)/i);
    expect(await browser.evaluate(`document.body.innerText.includes('GOAL-001')`)).toBe(true);
  } finally {
    browser.close();
    await proxy.close();
    server.child.kill();
  }
}, 50_000);

for (const [locale, zone] of [
  ['en-GB', 'UTC'],
  ['en-GB', 'Asia/Kathmandu'],
  ['vi-VN', 'UTC'],
  ['vi-VN', 'Asia/Kathmandu'],
] as const) {
  it(`AC-5 asOf visible and accessible instant matches ${locale} ${zone}`, async () => {
    const chrome = browserExecutable();
    expect(chrome, 'Chromium prerequisite').toBeTruthy();
    const p = multiProject();
    p.setSelectedAt('2026-12-09T18:00:00.000Z', 480, 'ask', true);
    const server = await p.ui();
    const proxy = await panelProxy(server.url);
    const browser = await openBrowser(chrome!, `${proxy.url}/#GOAL-001`);
    try {
      await browser.command('Emulation.setLocaleOverride', { locale });
      await browser.command('Emulation.setTimezoneOverride', { timezoneId: zone });
      await browser.command('Page.reload');
      const region = await waitForRegion(browser);
      expect(region.count, 'named wait region exists').toBe(1);
      const facts = await browser.regionFacts();
      const times = facts.times.filter(t => t.label && t.visible && t.accessible);
      expect(times, 'asOf text is exposed by its own accessible time node').toHaveLength(1);
      const time = times[0]!;
      expect(new Date(time.datetime).toISOString()).toBe(renderedWaitSnapshot.asOf);
      const options: Intl.DateTimeFormatOptions = {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      };
      const expected = Object.fromEntries(
        new Intl.DateTimeFormat(locale, options)
          .formatToParts(new Date(renderedWaitSnapshot.asOf))
          .map(part => [part.type, part.value]),
      );
      const semanticMatch = (candidate: typeof time) => {
        if (
          !candidate.visible ||
          !candidate.accessible ||
          !candidate.label ||
          new Date(candidate.datetime).toISOString() !== renderedWaitSnapshot.asOf
        )
          return false;
        for (const key of ['year', 'month', 'day', 'hour', 'minute']) {
          if (!candidate.parts[key] || Number(candidate.parts[key]) !== Number(expected[key])) return false;
        }
        const zoneText = (candidate.parts.zone ?? '').replace(/\s/g, '').toUpperCase();
        const validZone =
          zone === 'UTC'
            ? /^(UTC|GMT|(?:UTC|GMT)?[+-]0{1,2}(?::?00)?)$/.test(zoneText)
            : /^(?:(?:UTC|GMT)?\+0?5:?45|ASIA\/KATHMANDU|ASIA\/KATMANDU)$/.test(zoneText);
        return validZone && (candidate.parts.second === undefined || Number(candidate.parts.second) === 0);
      };
      expect(semanticMatch(time), 'visible time components and same-node accessible value represent the snapshot').toBe(
        true,
      );
      for (const [part, wrong] of [
        ['hour', '22'],
        ['minute', '59'],
        ['zone', 'UTC+09:00'],
        ['day', '12'],
        ['month', '10'],
      ] as const) {
        const changed = await browser.evaluate(
          `(() => { const node = document.querySelector('time [data-asof-part="${part}"]'); if (!node) return false; node.dataset.probeOriginal = node.textContent; node.textContent = '${wrong}'; return true; })()`,
        );
        expect(changed).toBe(true);
        const altered = (await browser.regionFacts()).times.find(t => t.label);
        expect(altered && semanticMatch(altered), `${part} control rejects wrong visible value`).toBe(false);
        await browser.evaluate(
          `(() => { const node = document.querySelector('time [data-asof-part="${part}"]'); node.textContent = node.dataset.probeOriginal; delete node.dataset.probeOriginal; })()`,
        );
      }
      const changedInstant = await browser.evaluate(
        `(() => { const node = document.querySelector('time:has([data-asof-part="year"])'); if (!node) return false; node.dataset.probeOriginal = node.getAttribute('datetime'); node.setAttribute('datetime', '2026-12-10T02:51:00.000Z'); return true; })()`,
      );
      expect(changedInstant).toBe(true);
      const wrongInstant = (await browser.regionFacts()).times.find(t => t.label);
      expect(
        wrongInstant && semanticMatch(wrongInstant),
        'wrong asOf instant is rejected even if an interval is correct',
      ).toBe(false);
      await browser.evaluate(
        `(() => { const node = document.querySelector('time:has([data-asof-part="year"])'); node.setAttribute('datetime', node.dataset.probeOriginal); delete node.dataset.probeOriginal; node.removeAttribute('aria-labelledby'); node.setAttribute('aria-label', 'As of'); })()`,
      );
      const hiddenValue = (await browser.regionFacts()).times.find(t => t.label);
      expect(hiddenValue && semanticMatch(hiddenValue), 'label-only accessibility hides the value').toBe(false);
    } finally {
      browser.close();
      await proxy.close();
      server.child.kill();
    }
  }, 50_000);
}

it('AC-5 recreated package occurrences retain distinct visible groups', async () => {
  const chrome = browserExecutable();
  expect(chrome, 'Chromium prerequisite').toBeTruthy();
  const p = multiProject();
  p.setSelectedAt('2026-12-09T18:00:00.000Z', 480, 'ask', true);
  const packages = p.run('package', 'list', 'GOAL-001');
  expect(packages.status, packages.stderr).toBe(0);
  p.addEvents([
    {
      id: 'EV-192-EXTRA',
      goalId: 'GOAL-001',
      type: 'package-plan-added',
      at: '2026-12-10T00:59:00.000Z',
      data: { spec: p.packageSpec('WP-03'), reason: 'preserve package count', by: 'lead' },
    },
    {
      id: 'EV-192-REMOVE',
      goalId: 'GOAL-001',
      type: 'package-removed',
      at: '2026-12-10T01:00:00.000Z',
      data: { packageId: 'WP-01', reason: 'replan' },
    },
    {
      id: 'EV-192-RECREATE',
      goalId: 'GOAL-001',
      type: 'package-plan-added',
      at: '2026-12-10T01:01:00.000Z',
      data: { spec: p.packageSpec('WP-01'), reason: 'restore', by: 'lead' },
    },
  ]);
  const afterRecreate = p.run('package', 'list', 'GOAL-001');
  expect(afterRecreate.status, afterRecreate.stderr).toBe(0);
  const server = await p.ui();
  const snapshot = {
    ...renderedWaitSnapshot,
    packages: [
      renderedWaitSnapshot.packages[0]!,
      {
        ...renderedWaitSnapshot.packages[1]!,
        packageId: 'WP-01',
        occurrenceId: 'EV-192-RECREATE',
        intervals: renderedWaitSnapshot.packages[1]!.intervals.map(item => ({ ...item, scope: 'package:WP-01' })),
      },
    ],
  };
  const proxy = await panelProxy(server.url, snapshot);
  const browser = await openBrowser(chrome!, `${proxy.url}/#GOAL-001`);
  try {
    const region = await waitForRegion(browser);
    expect(region.count, 'named wait region exists').toBe(1);
    const facts = await browser.regionFacts();
    const find = (id: string) => facts.groups.filter(group => group.name.includes('WP-01') && group.name.includes(id));
    const old = find('EV-192-PKG-A');
    const fresh = find('EV-192-RECREATE');
    expect(old).toHaveLength(1);
    expect(fresh).toHaveLength(1);
    expect(old[0]!.visible && fresh[0]!.visible).toBe(true);
    expect(old[0]!.text).toMatch(/\b37\b/);
    expect(old[0]!.text).toMatch(/open|đang chờ|đang mở/i);
    expect(fresh[0]!.text).toMatch(/\b23\b/);
    expect(fresh[0]!.text).toMatch(/resolved|closed|đã giải quyết|đã đóng|kết thúc/i);
    expect(old[0]!.accessible).toMatch(/\b37\b/);
    expect(fresh[0]!.accessible).toMatch(/\b23\b/);
  } finally {
    browser.close();
    await proxy.close();
    server.child.kill();
  }
}, 50_000);
