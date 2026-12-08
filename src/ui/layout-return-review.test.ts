import { expect, it } from 'vitest';
import { browserFixture, browserPath } from './page-browser.test-support.js';
import { routes, json, detail, digest, gate } from './page-fixtures.test-support.js';
const req = (id: string, count = 1) => ({
  id,
  text: 'Exact request ' + id,
  status: 'missing',
  disposition: 'acceptance',
  goalVersion: 2,
  source: { path: 'brief.md', sha256: digest },
  criteria: Array.from({ length: count }, (_, i) => ({
    id: 'AC-' + i,
    text: 'Criterion ' + i,
    status: 'missing',
    checks: [],
    packages: [],
  })),
});
const setup = async (b: Awaited<ReturnType<typeof browserFixture>>) => {
  await b.command('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await b.command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await b.until('document.querySelector("#decisions") !== null');
  await b.click('Xem chi tiết');
  await b.until('document.querySelector(".requirement-list") !== null');
};
const visible =
  '(()=>{const r=document.activeElement.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()';
it.skipIf(!browserPath)(
  'switching the selected desktop requirement then returning keeps its focused origin visible without resize',
  async () => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, { ...detail('GOAL-A'), requirements: Array.from({ length: 14 }, (_, i) => req('R-' + i)) });
      routes(url, res);
    });
    try {
      await setup(b);
      await b.evaluate('document.querySelector("[data-focus=requirement-R-0-evidence]").scrollIntoView()');
      await b.click('Xem bằng chứng của yêu cầu');
      await b.evaluate(
        'var e=document.querySelector("[data-focus=requirement-R-13-evidence]");e.scrollIntoView();e.focus();e.click()',
      );
      await b.click('Quay lại đúng yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('requirement-R-13-evidence');
      console.log(
        'SWITCH_RETURN',
        await b.evaluate(
          '({tag:document.activeElement.tagName,top:document.activeElement.getBoundingClientRect().top,bottom:document.activeElement.getBoundingClientRect().bottom,height:innerHeight})',
        ),
      );
      expect(await b.evaluate(visible)).toBe(true);
    } finally {
      await b.close();
    }
  },
  25000,
);
it.skipIf(!browserPath)(
  'removed selection after a real API refresh returns to a meaningful visible heading',
  async () => {
    let removed = false;
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          outcome: removed ? 'Revised snapshot' : 'Original snapshot',
          requirements: removed ? [req('R-2')] : [req('R-1'), req('R-2')],
        });
      routes(url, res);
    });
    try {
      await setup(b);
      await b.click('Xem bằng chứng của yêu cầu');
      removed = true;
      await b.until('document.querySelector("h1")?.textContent === "Revised snapshot"');
      await b.click('Quay lại đúng yêu cầu');
      console.log(
        'REMOVED_RETURN',
        await b.evaluate(
          '({tag:document.activeElement.tagName,focus:document.activeElement.getAttribute("data-focus")})',
        ),
      );
      expect(await b.evaluate('document.activeElement.matches("h1,.requirement-list h2")')).toBe(true);
      expect(await b.evaluate('document.querySelector("main").innerText')).toContain('đã thay đổi hay không còn');
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).not.toContain(
        'Exact request R-1',
      );
      expect(await b.evaluate(visible)).toBe(true);
    } finally {
      await b.close();
    }
  },
  25000,
);
it.skipIf(!browserPath)(
  'nested source return after viewport-height resize keeps the source control visible',
  async () => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          requirements: [req('R-0', 12), ...Array.from({ length: 13 }, (_, i) => req('R-' + (i + 1)))],
        });
      routes(url, res);
    });
    try {
      await setup(b);
      await b.click('Xem bằng chứng của yêu cầu');
      await b.evaluate('document.querySelector("[data-focus=evidence-source]").scrollIntoView({block:"end"})');
      await b.click('Đọc nguồn của yêu cầu');
      await b.until('document.querySelector("pre")?.textContent.includes("Original Human brief")');
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 1280,
        height: 600,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('evidence-source');
      console.log(
        'RESIZED_NESTED_RETURN',
        await b.evaluate(
          '({top:document.activeElement.getBoundingClientRect().top,bottom:document.activeElement.getBoundingClientRect().bottom,height:innerHeight})',
        ),
      );
      expect(await b.evaluate(visible)).toBe(true);
    } finally {
      await b.close();
    }
  },
  25000,
);
it.skipIf(!browserPath)(
  'motion preference change cancels active entry without deferring content or focus',
  async () => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, { ...detail('GOAL-A'), requirements: [req('R-0'), req('R-1')] });
      routes(url, res);
    });
    try {
      await setup(b);
      await b.command('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
      });
      const immediate = await b.evaluate(
        '(()=>{var e=document.querySelector("[data-focus=requirement-R-0-evidence]");e.focus();e.click();window.reviewAnimation=document.getAnimations()[0];window.reviewAnimation.pause();return {text:document.querySelector(".evidence-detail>h3").textContent,focus:document.activeElement.id,duration:window.reviewAnimation.effect.getTiming().duration}})()',
      );
      expect(immediate).toEqual({ text: 'Exact request R-0', focus: 'resource-title', duration: 160 });
      await b.command('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      await b.until('window.reviewAnimation.playState === "idle"');
      expect(await b.evaluate('document.getAnimations().length')).toBe(0);
      await b.click('Quay lại đúng yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('requirement-R-0-evidence');
      expect(await b.evaluate('document.getAnimations().length')).toBe(0);
    } finally {
      await b.close();
    }
  },
  25000,
);
it.skipIf(!browserPath)(
  'selected submission context uses only explicit mapped package identities',
  async () => {
    const items = [req('R-A'), req('R-B'), req('R-NONE')];
    const requirements = items.map((r, i) => ({
      ...r,
      criteria: r.criteria.map(c => ({
        ...c,
        packages: i < 2 ? [{ id: i === 0 ? 'WP-A' : 'WP-B', acceptance: [] }] : [],
      })),
    }));
    const context = {
      request: { scope: [], exclusions: [], version: 2 },
      deliveries: [
        { scope: 'WP-A', title: 'Mapped delivery Alpha', relation: 'different-commit' },
        { scope: 'WP-B', title: 'Mapped delivery Beta', relation: 'awaiting-check' },
        { scope: 'WP-C', title: 'Unrelated delivery Gamma', relation: 'same-commit' },
      ],
      review: {
        title: 'Recorded state',
        reason: 'Read recorded evidence',
        actor: 'Recorded role',
        technicalIssues: [],
      },
    };
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, { ...detail('GOAL-A'), requirements, evidenceContext: context });
      routes(url, res);
    });
    try {
      await setup(b);
      await b.click('Xem bằng chứng của yêu cầu');
      await b.click('Bản nộp liên quan đã ghi nhận');
      let text = await b.evaluate<string>('document.querySelector(".evidence-detail").innerText');
      expect(text).toContain('Mapped delivery Alpha');
      expect(text).not.toMatch(/Mapped delivery Beta|Unrelated delivery Gamma/);
      await b.evaluate('var e=document.querySelector("[data-focus=requirement-R-B-evidence]");e.focus();e.click()');
      await b.click('Bản nộp liên quan đã ghi nhận');
      text = await b.evaluate<string>('document.querySelector(".evidence-detail").innerText');
      expect(text).toContain('Mapped delivery Beta');
      expect(text).not.toMatch(/Mapped delivery Alpha|Unrelated delivery Gamma/);
      await b.evaluate('var e=document.querySelector("[data-focus=requirement-R-NONE-evidence]");e.focus();e.click()');
      text = await b.evaluate<string>('document.querySelector(".evidence-detail").innerText');
      expect(text).toContain('Chưa có bản nộp được liên kết');
      expect(text).not.toContain('Unrelated delivery Gamma');
    } finally {
      await b.close();
    }
  },
  25000,
);
it.skipIf(!browserPath)(
  'deferred exclusion keeps its own meaning instead of claiming out-of-scope',
  async () => {
    const deferred = {
      ...req('R-DEFER'),
      status: 'excluded',
      disposition: 'excluded',
      exclusion: { kind: 'deferred', to: 'GOAL-NEXT' },
      exclusionReason: 'Scheduled for a later Goal',
      criteria: [],
    };
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A') return json(res, { ...detail('GOAL-A'), requirements: [deferred] });
      if (url.pathname === '/api/goals/GOAL-NEXT')
        return json(res, { ...detail('GOAL-NEXT'), outcome: 'Title from target Goal record', requirements: [] });
      routes(url, res);
    });
    try {
      await setup(b);
      await b.click('Xem bằng chứng của yêu cầu');
      const text = await b.evaluate<string>('document.querySelector(".evidence-detail").innerText');
      expect(text).toContain('Scheduled for a later Goal');
      expect(text).not.toContain('được ghi nhận là ngoài phạm vi');
      expect(text).not.toContain('Title from target Goal record');
      await b.click('Xem Goal được chuyển đến');
      await b.until('document.querySelector("h1")?.textContent === "Title from target Goal record"');
      expect(await b.evaluate('location.hash')).toBe('#GOAL-NEXT');
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath).each(['reduce', 'no-preference'])(
  'keeps same-origin scroll exact and reveals each resized nested package/log origin with %s motion',
  async motion => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A') {
        const requirements = Array.from({ length: 14 }, (_, i) => {
          const item = req('R-' + i, 4);
          return {
            ...item,
            text: i === 13 ? 'Long negative instruction: Never run apos reset without approval. '.repeat(5) : item.text,
            criteria: item.criteria.map(c => ({ ...c, packages: [{ id: 'WP-1', status: 'red', acceptance: [] }] })),
          };
        });
        const packageGate = {
          ...gate,
          result: 'red',
          checks: Array.from({ length: 12 }, (_, i) => ({
            ...gate.checks[0]!,
            checkId: 'CHK-' + i,
            reason: 'Recorded reason ' + i,
          })),
        };
        return json(res, { ...detail('GOAL-A'), requirements, gates: [packageGate] });
      }
      routes(url, res);
    });
    try {
      await setup(b);
      await b.command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: motion }] });
      await b.evaluate(
        'var e=document.querySelector("[data-focus=requirement-R-0-evidence]");e.scrollIntoView();e.focus()',
      );
      const original = await b.evaluate<number>('scrollY');
      await b.click('Xem bằng chứng của yêu cầu');
      await b.evaluate('var e=document.querySelector("[data-focus=requirement-R-13-evidence]");e.focus();e.click()');
      await b.evaluate('var e=document.querySelector("[data-focus=requirement-R-0-evidence]");e.focus();e.click()');
      await b.click('Quay lại đúng yêu cầu');
      expect(await b.evaluate('scrollY')).toBe(original);
      await b.click('Xem bằng chứng của yêu cầu');
      await b.click('Bằng chứng phần việc liên kết');
      await b.evaluate(
        'document.querySelector("[data-focus=evidence-package-gate-0-0]").scrollIntoView({block:"end"})',
      );
      await b.click('Xem gate của phần việc');
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 1280,
        height: 650,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('evidence-package-gate-0-0');
      await b.evaluate('Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})))');
      expect(await b.evaluate(visible)).toBe(true);
      await b.click('Xem gate của phần việc');
      await b.evaluate(
        'var d=Array.from(document.querySelectorAll("details.check")).at(-1);d.open=true;d.scrollIntoView({block:"end"})',
      );
      const trigger = 'log-check-WP-1-' + gate.gateId + '-' + gate.commit + '-CHK-11-11-delivery-' + digest;
      await b.evaluate('var e=document.querySelector("[data-focus=' + trigger + ']");e.focus();e.click()');
      await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 500,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await b.click('Quay lại kết quả phần việc');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe(trigger);
      await b.evaluate('Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})))');
      expect(await b.evaluate(visible)).toBe(true);
      expect(await b.evaluate('document.documentElement.scrollWidth<=innerWidth')).toBe(true);
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath).each([
  { kind: 'out-of-scope', status: 'out-of-scope', caption: 'được ghi nhận là ngoài phạm vi' },
  { kind: 'future-kind', status: 'excluded', caption: 'chưa xác định rõ cách phân loại' },
])(
  'preserves $kind exclusion meaning and reason',
  async ({ kind, status, caption }) => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          requirements: [
            {
              ...req('R-EX'),
              disposition: 'excluded',
              status,
              exclusion: { kind },
              exclusionReason: 'Exact original reason read/write 24/7',
              criteria: [],
            },
          ],
        });
      routes(url, res);
    });
    try {
      await setup(b);
      await b.click('Xem bằng chứng của yêu cầu');
      const text = await b.evaluate<string>('document.querySelector(".evidence-detail").innerText');
      expect(text).toContain(caption);
      expect(text).toContain('Exact original reason read/write 24/7');
      expect(text).not.toContain('hoãn sang Goal khác');
    } finally {
      await b.close();
    }
  },
  25000,
);
