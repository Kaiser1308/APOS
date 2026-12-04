import { expect, it } from 'vitest';
import { browserFixture, browserPath } from './page-browser.test-support.js';
import { routes, json, detail, gate, commit, digest } from './page-fixtures.test-support.js';
import { requirementEvidence } from './requirement-evidence.js';
import { spec, gateReport, DELIVERY } from '../domain/fixtures.test-support.js';
import type { GoalState } from '../domain/transitions.js';
const r = (checks: unknown[], packages: unknown[] = []) => ({
  id: 'R-X',
  text: 'Exact request 24/7 read/write',
  status: 'missing',
  disposition: 'acceptance',
  goalVersion: 2,
  source: { path: 'brief.md', sha256: digest },
  criteria: [{ id: 'AC-X', text: 'Exact criterion', status: 'missing', checks, packages }],
});
it.skipIf(!browserPath).each(['pass', 'fail', 'ambiguous'] as const)(
  'keeps unmapped logs absent and mapped %s lock logs accessible',
  async mode => {
    const goal = {
      ...spec,
      requirements: [...spec.requirements, { ...spec.requirements[0]!, id: 'R-2', text: 'Unmapped requirement' }],
      acceptance: [
        ...spec.acceptance,
        { ...spec.acceptance[0]!, id: 'AC-2', requirementIds: ['R-2'], text: 'Unmapped criterion' },
      ],
    };
    const s: GoalState = {
      spec: goal,
      status: 'executing',
      selected: true,
      evidence: [],
      reviews: [],
      setupVersion: 1,
      gate: { ...gateReport(DELIVERY, 'green', goal), setupVersion: 1 },
      testLock: {
        commit: DELIVERY,
        files: {},
        asserts: {},
        by: 'fixture',
        map: [{ acceptanceId: 'AC-1', part: 'app', layer: 'L2', testIds: ['mapped-test'] }],
      },
    };
    if (mode === 'ambiguous') {
      goal.acceptance.push({ ...goal.acceptance[0]!, id: 'AC-3' });
      s.testLock!.map.push({ acceptanceId: 'AC-3', part: 'app', layer: 'L2', testIds: ['another-test'] });
    }
    s.gate!.checks.push({
      ...s.gate!.checks[0]!,
      checkId: 'APOS-LOCKED',
      status: mode === 'pass' ? 'pass' : 'fail',
      reason: 'recorded combined lock outcome',
    });
    const requirements = requirementEvidence(s);
    expect(requirements[1]!.criteria[0]!.checks.find(c => c.id === 'APOS-LOCKED')).toMatchObject({
      status: 'missing',
      limitation: expect.stringContaining('ánh xạ'),
    });
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          requirements,
          gates: [
            {
              ...gate,
              scope: 'goal',
              gateId: s.gate!.gateId,
              commit: DELIVERY,
              checks: s.gate!.checks.map(c => ({
                ...c,
                logs:
                  c.checkId === 'APOS-LOCKED'
                    ? [{ role: 'delivery', logSha256: digest, exitCode: 0, timedOut: false }]
                    : [],
              })),
            },
          ],
        });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Xem chi tiết');
      await b.until('document.querySelector(".requirement-list") !== null');
      await b.evaluate('document.querySelector("[data-focus=requirement-R-2-evidence]").click()');
      expect(await b.evaluate('document.querySelector("#view").innerText')).toContain('Chưa có ánh xạ test đã khóa');
      const logs = await b.evaluate(
        'Array.from(document.querySelectorAll("#view button")).filter(e=>e.textContent.startsWith("Đọc log kiểm tra")).length',
      );
      expect(logs).toBe(0);
      await b.click('Quay lại đúng yêu cầu');
      await b.evaluate('document.querySelector("[data-focus=requirement-R-1-evidence]").click()');
      await b.evaluate('var log=document.querySelector("[data-focus=evidence-log-0-1-0]");log.focus();log.click()');
      await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('evidence-log-0-1-0');
    } finally {
      await b.close();
    }
  },
  25000,
);
it.skipIf(!browserPath)(
  'linked package gate retains an explicit route back to the originating requirement evidence',
  async () => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          requirements: ['R-X', 'R-Y'].map(id => ({
            ...r([], [{ id: 'WP-1', status: 'green', acceptance: [] }]),
            id,
            text: 'Origin ' + id,
          })),
        });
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
      for (const id of ['R-X', 'R-Y', 'R-X']) {
        await b.evaluate(
          'var origin=document.querySelector("[data-focus=requirement-' +
            id +
            '-evidence]");origin.focus();origin.click()',
        );
        await b.click('Bằng chứng phần việc liên kết');
        await b.click('Xem gate của phần việc');
        expect(await b.evaluate('document.querySelector("#view").innerText')).toContain('Package gate');
        await b.click('delivery log · exit 0');
        await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
        await b.click('Quay lại kết quả phần việc');
        expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toContain('log-check-WP-1');
        expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
        await b.click('Quay lại bằng chứng của yêu cầu');
        expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('evidence-package-gate-0-0');
        expect(await b.evaluate('document.querySelector("details[data-key=evidence-package-0-0]").open')).toBe(true);
        expect(await b.evaluate('document.querySelector("main").innerText')).toContain('Origin ' + id);
        await b.click('Quay lại đúng yêu cầu');
        expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe(
          'requirement-' + id + '-evidence',
        );
      }
      await b.click('Gates & logs');
      await b.click('delivery log · exit 0');
      await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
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
it.skipIf(!browserPath)(
  'exact gate and scope select the right duplicate check, and nested source returns preserve context during refresh',
  async () => {
    let revision = 1,
      requested = '';
    const checks = [
      {
        id: 'CHK-1',
        scope: 'goal',
        gateId: 'TARGET',
        commit,
        status: 'stale',
        freshness: 'stale',
        recordedStatus: 'fail',
        reason: 'recorded failure',
      },
    ];
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          outcome: 'Snapshot ' + revision,
          requirements: [r(checks)],
          gates: [
            {
              ...gate,
              scope: 'goal',
              gateId: 'WRONG',
              checks: [
                {
                  ...gate.checks[0]!,
                  logs: [{ role: 'delivery', logSha256: 'c'.repeat(64), exitCode: 0, timedOut: false }],
                },
              ],
            },
            { ...gate, scope: 'goal', gateId: 'TARGET' },
          ],
        });
      if (url.pathname.includes('/gate-log/')) {
        requested = url.pathname;
        res.end('Exact frozen log');
        return;
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Xem chi tiết');
      await b.until('document.querySelector(".requirement-list") !== null');
      await b.evaluate('document.querySelector("details[data-key=requirement-R-X-criteria] > summary").click()');
      await b.click('Xem bằng chứng của yêu cầu');
      await b.click('Đọc log kiểm tra');
      await b.until('document.querySelector("pre")?.textContent.includes("Exact frozen log")');
      expect(requested).toContain(digest);
      revision = 2;
      await b.until('document.querySelector("h1")?.textContent === "Snapshot 2"');
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('evidence-log-0-0-0');
      await b.click('Đọc nguồn của yêu cầu');
      await b.until('document.querySelector("pre")?.textContent.includes("Original Human brief")');
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('evidence-source');
      await b.click('Quay lại đúng yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('requirement-R-X-evidence');
      expect(await b.evaluate('document.querySelector("details[data-key=requirement-R-X-criteria]").open')).toBe(true);
    } finally {
      await b.close();
    }
  },
  25000,
);
