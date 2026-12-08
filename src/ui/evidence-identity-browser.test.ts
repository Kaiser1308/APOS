import { expect, it } from 'vitest';
import { browserFixture, browserPath } from './page-browser.test-support.js';
import { routes, json, detail, gate, commit, digest } from './page-fixtures.test-support.js';
const requirement = (id = 'R-X', gateId: string | undefined = 'TARGET') => ({
  id,
  text: 'Origin ' + id,
  status: 'stale',
  disposition: 'acceptance',
  goalVersion: 2,
  source: { path: 'brief.md', sha256: digest },
  criteria: [
    {
      id: 'AC-X',
      text: 'Recorded criterion',
      status: 'stale',
      checks: [
        {
          id: 'CHK-1',
          scope: 'goal',
          gateId,
          commit,
          status: 'stale',
          freshness: 'stale',
          recordedStatus: 'fail',
          reason: 'exact recorded failure',
        },
      ],
      packages: [{ id: 'WP-1', status: 'red', acceptance: [] }],
    },
  ],
});
it.skipIf(!browserPath).each(['missing', 'empty', 'blank', 'contradictory', 'duplicate'] as const)(
  'does not select an unrelated log when criterion gate identity is %s',
  async mode => {
    const req = requirement();
    if (mode === 'missing') req.criteria[0]!.checks[0]!.gateId = undefined;
    if (mode === 'empty') req.criteria[0]!.checks[0]!.gateId = '';
    if (mode === 'blank') req.criteria[0]!.checks[0]!.gateId = '  ';
    if (mode === 'duplicate') req.criteria[0]!.checks[0]!.gateId = 'UNRELATED-A';
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          requirements: [req],
          gates: [
            { ...gate, scope: 'goal', gateId: 'UNRELATED-A' },
            {
              ...gate,
              scope: 'goal',
              gateId: mode === 'duplicate' ? 'UNRELATED-A' : 'UNRELATED-B',
              checks: [{ ...gate.checks[0]!, logs: [{ ...gate.checks[0]!.logs[0]!, logSha256: 'c'.repeat(64) }] }],
            },
          ],
        });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Xem chi tiết');
      await b.until('document.querySelector(".requirement-list") !== null');
      await b.click('Xem bằng chứng của yêu cầu');
      expect(
        await b.evaluate(
          'Array.from(document.querySelectorAll("#view button")).filter(e=>e.textContent.startsWith("Đọc log kiểm tra")).length',
        ),
      ).toBe(0);
      expect(await b.evaluate('document.querySelector("#view").innerText')).toContain(
        'Không có log liên kết chính xác và duy nhất',
      );
    } finally {
      await b.close();
    }
  },
  25000,
);
it.skipIf(!browserPath)(
  'mapped stale failure remains an accessible recorded result without an individual pass claim',
  async () => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          requirements: [requirement()],
          gates: [
            {
              ...gate,
              scope: 'goal',
              gateId: 'TARGET',
              result: 'red',
              checks: [{ ...gate.checks[0]!, status: 'fail', reason: 'exact recorded failure' }],
            },
          ],
        });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Xem chi tiết');
      await b.until('document.querySelector(".requirement-list") !== null');
      await b.click('Xem bằng chứng của yêu cầu');
      const visible = await b.evaluate<string>('document.querySelector("#view").innerText');
      expect(visible).toContain('Kết quả gốc đã ghi: Chưa đạt kiểm tra');
      expect(visible).toContain('không còn khớp');
      expect(visible).not.toContain('Đã qua kiểm tra');
      await b.click('Đọc log kiểm tra');
      await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('evidence-log-0-0-0');
    } finally {
      await b.close();
    }
  },
  25000,
);
it.skipIf(!browserPath)(
  'nested package snapshot restores scroll and disclosures on phone after refreshed gates change',
  async () => {
    let changed = false,
      asked = '';
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          outcome: changed ? 'Fresh header' : 'Original header',
          requirements: Array.from({ length: 8 }, (_, i) => requirement('R-' + i)),
          gates: [
            {
              ...gate,
              gateId: changed ? 'NEW' : 'OLD',
              checks: [
                {
                  ...gate.checks[0]!,
                  logs: [{ ...gate.checks[0]!.logs[0]!, logSha256: changed ? 'c'.repeat(64) : digest }],
                },
              ],
            },
          ],
        });
      if (url.pathname.includes('/gate-log/')) {
        asked = url.pathname;
        res.end('Recorded package log');
        return;
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Xem chi tiết');
      await b.until('document.querySelector(".requirement-list") !== null');
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await b.evaluate(
        'var start=document.querySelector("[data-focus=requirement-R-7-evidence]");start.scrollIntoView();start.focus()',
      );
      const before = await b.evaluate<number>('scrollY');
      await b.evaluate('document.querySelector("[data-focus=requirement-R-7-evidence]").click()');
      await b.click('Bằng chứng phần việc liên kết');
      await b.click('Xem gate của phần việc');
      changed = true;
      await b.until('document.querySelector("h1")?.textContent === "Fresh header"');
      await b.click('delivery log · exit 0');
      await b.until('document.querySelector("pre")?.textContent.includes("Recorded package log")');
      expect(asked).toContain(digest);
      await b.click('Quay lại kết quả phần việc');
      expect(await b.evaluate('document.querySelector("details.check").open')).toBe(true);
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.querySelector("details[data-key=evidence-package-0-0]").open')).toBe(true);
      await b.click('Quay lại đúng yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('requirement-R-7-evidence');
      expect(Math.abs((await b.evaluate<number>('scrollY')) - before)).toBeLessThan(3);
      expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
      await b.click('Gates & logs');
      await b.click('delivery log · exit 0');
      await b.until('document.querySelector("pre")?.textContent.includes("Recorded package log")');
      expect(asked).toContain('c'.repeat(64));
      await b.click('Back to gate checks');
      expect(await b.evaluate('document.querySelector("#view").innerText')).not.toContain(
        'Quay lại bằng chứng của yêu cầu',
      );
    } finally {
      await b.close();
    }
  },
  25000,
);
