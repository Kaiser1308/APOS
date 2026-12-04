import { expect, it } from 'vitest';
import { browserFixture, browserPath } from './page-browser.test-support.js';
import { routes, json, detail, gate, commit, digest } from './page-fixtures.test-support.js';

it.skipIf(!browserPath)(
  'connects the requested retry behavior to its exact recorded evidence and returns through logs and source',
  async () => {
    const request = 'Bấm thanh toán lại không tạo hai biên lai';
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          status: 'executing',
          holder: 'lead',
          gates: [
            {
              ...gate,
              scope: 'goal',
              result: 'red',
              checks: [{ ...gate.checks[0], status: 'fail', reason: 'Ví dụ kiểm tra tạo hai biên lai; chưa đạt.' }],
            },
          ],
          evidenceContext: {
            request: { scope: ['Biên lai'], exclusions: ['Đưa lên mạng'], version: 2 },
            deliveries: [
              {
                scope: 'WP-1',
                title: 'Bản sửa thanh toán',
                relation: 'different-commit',
                submission: { commit: 'c'.repeat(40) },
                gate: { commit, result: 'red' },
              },
              { scope: 'WP-2', title: 'Phần chưa nộp', relation: 'unrecorded-submission' },
            ],
            review: {
              actor: 'Nhóm thực hiện',
              title: 'Chưa có xác minh cuối cùng',
              reason: 'Cần xem kết quả đã ghi.',
              technicalIssues: [],
            },
          },
          requirements: [
            {
              id: 'R-RETRY',
              text: request,
              status: 'stale',
              disposition: 'acceptance',
              goalVersion: 2,
              sourceSpan: 'line 3',
              source: { path: '/private/brief.md', sha256: digest },
              criteria: [
                {
                  id: 'AC-RETRY',
                  text: 'Thử lại cùng giao dịch vẫn chỉ có một biên lai',
                  status: 'stale',
                  proof: 'red-green',
                  checks: [
                    {
                      id: 'CHK-1',
                      scope: 'goal',
                      commit,
                      gateId: gate.gateId,
                      status: 'stale',
                      freshness: 'stale',
                      recordedStatus: 'fail',
                      reason: 'Ví dụ kiểm tra tạo hai biên lai; chưa đạt.',
                    },
                  ],
                  packages: [],
                },
                {
                  id: 'AC-MISSING',
                  text: 'Thử lại sau khi hết hạn',
                  status: 'missing',
                  proof: 'red-green',
                  checks: [
                    {
                      id: 'CHK-MISSING',
                      scope: 'goal',
                      status: 'missing',
                      reason: 'Chưa có kết quả cho trường hợp hết hạn.',
                    },
                  ],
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
      expect(await b.evaluate('document.querySelector("main").innerText')).toContain('Cần xem kết quả đã ghi.');
      await b.click('Giới hạn và phần cần người quyết định');
      expect(await b.evaluate('document.querySelector("main").innerText')).toContain(
        'Vai trò theo hồ sơ: Nhóm thực hiện',
      );
      expect(await b.evaluate('document.querySelector("details[data-key=recorded-deliveries]").open')).toBe(false);
      expect(await b.evaluate('document.querySelector("main").innerText')).not.toContain('Phần chưa nộp');
      await b.click('Xem bản nộp và kết quả từng phần việc');
      expect(await b.evaluate('document.querySelector("main").innerText')).toContain('Phần chưa nộp');
      expect(await b.evaluate('document.querySelector("main").innerText')).toContain(
        'Kết quả thuộc bản khác với bản nộp đang được ghi nhận',
      );
      await b.click('Xem bằng chứng của yêu cầu');
      expect(await b.evaluate('document.querySelector("#resource-title").innerText')).toBe(
        'Từ yêu cầu đến bằng chứng APOS',
      );
      expect(await b.evaluate('document.querySelector("main").innerText')).toContain(request);
      expect(await b.evaluate('document.querySelector("main").innerText')).toContain(
        'Ví dụ kiểm tra tạo hai biên lai; chưa đạt.',
      );
      expect(await b.evaluate('document.querySelector("main").innerText')).toContain(
        'Chưa có kết quả cho trường hợp hết hạn.',
      );
      expect(await b.evaluate('document.querySelector("main").innerText')).toContain(
        'Kết quả gốc đã ghi: Chưa đạt kiểm tra',
      );
      await b.click('Đọc log kiểm tra');
      await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.querySelector("#resource-title").innerText')).toBe(
        'Từ yêu cầu đến bằng chứng APOS',
      );
      await b.click('Đọc nguồn của yêu cầu');
      await b.until('document.querySelector("pre")?.textContent.includes("Original Human brief")');
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.querySelector("#resource-title").innerText')).toBe(
        'Từ yêu cầu đến bằng chứng APOS',
      );
      await b.click('Quay lại đúng yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe(
        'requirement-R-RETRY-evidence',
      );
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).not.toMatch(
        /R-RETRY|AC-RETRY|private|red-green|[a-f0-9]{40}/,
      );
    } finally {
      await b.close();
    }
  },
  25000,
);
