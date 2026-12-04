import { expect, it } from 'vitest';
import { browserFixture, browserPath } from './page-browser.test-support.js';
import { routes, json, snapshot, detail, commit, digest } from './page-fixtures.test-support.js';

it.skipIf(!browserPath)(
  'reads notices, exact requirements, scoped checks and source on the real PAGE safely on phone',
  async () => {
    const hostile = '<img src=x onerror=window.injected=true>';
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/snapshot')
        return json(res, {
          ...snapshot,
          inbox: [
            {
              goalId: 'GOAL-A',
              kind: 'needs-decision',
              detail: JSON.stringify({
                why: 'package-needs-human',
                packageId: 'WP-1',
                reasons: ['Manual check pending', hostile],
              }),
            },
            {
              goalId: 'GOAL-A',
              kind: 'notice',
              detail: JSON.stringify({ kind: 'future', unexpected: { note: hostile } }),
            },
          ],
        });
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          requirements: [
            {
              id: 'R-1',
              text: 'Exact source requirement',
              sourceSpan: 'line 3',
              goalVersion: 1,
              disposition: 'acceptance',
              status: 'missing',
              source: { path: 'brief.md', sha256: digest },
              criteria: [
                {
                  id: 'AC-1',
                  text: 'Exact acceptance criterion',
                  proof: 'red-green',
                  status: 'missing',
                  checks: [{ id: 'CHK-1', scope: 'WP-1', commit, status: 'missing', reason: 'Partial evidence' }],
                },
              ],
            },
          ],
        });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      expect(await b.evaluate('document.querySelector("#decisions").textContent')).toContain(
        'Gói công việc cần anh xem bằng chứng',
      );
      expect(await b.evaluate('document.querySelector("#decisions details").open')).toBe(false);
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      expect(
        await b.evaluate(
          'document.querySelector("#decisions .inspect").getBoundingClientRect().top >= document.querySelector("#decisions .readable-record").getBoundingClientRect().bottom',
        ),
      ).toBe(true);
      expect(await b.evaluate('document.querySelectorAll("main img").length')).toBe(0);
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("main").textContent.includes("Exact source requirement")');
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain('Chưa đủ bằng chứng');
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain('Exact acceptance criterion');
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
      await b.click('Xem kiểm tra AC-1 / CHK-1');
      await b.click('CHK-1 · pass');
      await b.click('delivery log · exit 0');
      await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
      await b.click('Back to gate checks');
      expect(await b.evaluate('document.querySelector("details.check").open')).toBe(true);
      await b.click('Overview');
      await b.click('Đọc nguồn · R-1');
      await b.until('document.querySelector("pre")?.textContent.includes("Original Human brief")');
      await b.click('Back to Goal');
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain('Exact acceptance criterion');
      expect(await b.evaluate('window.injected')).toBeUndefined();
    } finally {
      await b.close();
    }
  },
  25000,
);
