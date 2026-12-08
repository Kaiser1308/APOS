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
      expect(await b.evaluate('document.querySelector("#notices").innerText')).not.toContain('unexpected');
      await b.evaluate('document.querySelector("#notices details > summary").click()');
      const originalNotice = await b.evaluate<string>('document.querySelector("#notices pre").textContent');
      expect(JSON.parse(JSON.parse(originalNotice).detail)).toEqual({ kind: 'future', unexpected: { note: hostile } });
      await b.evaluate('document.querySelector("#notices details > summary").click()');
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
      await b.click('Xem chi tiết');
      await b.until('document.querySelector("main").textContent.includes("Exact source requirement")');
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).not.toMatch(
        /R-1|AC-1|CHK-1|brief\.md|red-green/,
      );
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).toContain(
        'Điều kiện, nguồn và chi tiết',
      );
      await b.click('Xem điều kiện cần đáp ứng');
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).toContain(
        'Exact acceptance criterion',
      );
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).not.toContain(commit);
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain('Chưa đủ bằng chứng');
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain('Exact acceptance criterion');
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
      await b.click('Xem kết quả kiểm tra');
      await b.click('Mở bản ghi kiểm tra');
      await b.click('CHK-1 · pass');
      await b.click('delivery log · exit 0');
      await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
      await b.click('Back to gate checks');
      expect(await b.evaluate('document.querySelector("details.check").open')).toBe(true);
      await b.click('Overview');
      await b.click('Xem yêu cầu gốc');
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

it.skipIf(!browserPath)(
  'preserves requirement prose including ratios, filenames and negative command conditions',
  async () => {
    const text =
      'Support 24/7 access; Offer read/write access; Choose A/B testing; Keep package.json valid; Never run apos reset without approval';
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          requirements: [
            {
              id: 'R-PROSE',
              text,
              status: 'missing',
              sourceSpan: 'line 8',
              goalVersion: 1,
              source: { path: '/private/brief.md', sha256: digest },
              disposition: 'acceptance',
              criteria: [
                {
                  id: 'AC-PROSE',
                  text,
                  proof: 'red-green',
                  status: 'missing',
                  checks: [{ id: 'CHK-PROSE', status: 'missing', reason: text }],
                  packages: [],
                },
              ],
            },
          ],
        });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Xem chi tiết');
      await b.until('document.querySelector(".requirement-list") !== null');
      expect(await b.evaluate('document.querySelector(".requirement-list h3").innerText')).toBe(text);
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).not.toMatch(
        /R-PROSE|AC-PROSE|CHK-PROSE|private|red-green/,
      );
      await b.click('Xem điều kiện cần đáp ứng');
      expect(await b.evaluate('document.querySelector(".requirement-list h4").innerText')).toBe(text);
      await b.click('Xem kết quả kiểm tra');
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).toContain(text);
      expect(await b.evaluate('window.injected')).toBeUndefined();
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'keeps technical identifiers hidden while preserving complete evidence and keyboard disclosures',
  async () => {
    const requirements = ['missing', 'manual', 'pass', 'fail', 'stale', 'unverifiable'].map((status, index) => ({
      id: 'R-' + index,
      text: 'Yêu cầu dễ hiểu ' + index,
      status,
      disposition: 'acceptance',
      goalVersion: 7,
      sourceSpan: 'line 10',
      source: { path: '/private/brief.md', sha256: digest },
      criteria: [
        {
          id: 'AC-' + index,
          text: 'Điều kiện dễ hiểu ' + index,
          proof: 'red-green',
          status,
          checks: [
            { id: 'CHK-' + index, status, scope: 'goal', commit, reason: 'CHK-0 on ' + commit + ' /private/brief.md' },
          ],
          packages: [],
        },
      ],
    }));
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, { ...detail('GOAL-A'), status: 'draft', requirements });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      expect(await b.evaluate('document.querySelector("#decisions").innerText')).not.toMatch(
        /GOAL-A|awaiting-outcome|gate green|[a-f0-9]{40}/,
      );
      await b.click('Xem chi tiết');
      await b.until('document.querySelector(".requirement-list") !== null');
      const visible = await b.evaluate<string>('document.querySelector(".requirement-list").innerText');
      for (const text of [
        'Chờ anh duyệt yêu cầu',
        'Cần anh xác nhận',
        'Đã qua kiểm tra',
        'Chưa đạt kiểm tra',
        'Bằng chứng cũ',
        'Không xác minh được',
      ])
        expect(visible).toContain(text);
      expect(visible).not.toMatch(/R-\d|AC-\d|CHK-\d|private|brief.md|red-green|[a-f0-9]{40}/);
      expect(visible).not.toContain('Điều kiện dễ hiểu');
      expect(await b.evaluate('document.querySelector(".requirement-list details").open')).toBe(false);
      await b.evaluate('document.querySelector(".requirement-list details summary").focus()');
      await b.command('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: ' ',
        code: 'Space',
        windowsVirtualKeyCode: 32,
      });
      await b.command('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      expect(await b.evaluate('document.querySelector(".requirement-list details").open')).toBe(true);
      await b.click('Xem điều kiện cần đáp ứng');
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).toContain(
        'Điều kiện dễ hiểu 0',
      );
      await b.evaluate('document.querySelector("details[data-key=requirement-R-0-technical] > summary").click()');
      const raw = await b.evaluate<string>(
        'document.querySelector("details[data-key=requirement-R-0-technical] pre").innerText',
      );
      expect(JSON.parse(raw)).toEqual(requirements[0]);
      await b.click('Xem yêu cầu gốc');
      await b.until('document.querySelector("#resource-title") !== null');
      await b.click('Back to Goal');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('requirement-R-0-source');
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    } finally {
      await b.close();
    }
  },
  25000,
);
