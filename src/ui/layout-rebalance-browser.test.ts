import { expect, it } from 'vitest';
import { browserFixture, browserPath } from './page-browser.test-support.js';
import { routes, json, detail, gate, commit, digest } from './page-fixtures.test-support.js';

const long = 'Never run apos reset without approval. 24/7 read/write A/B Keep package.json valid. '.repeat(8);
const requirements = Array.from({ length: 8 }, (_, index) => ({
  id: 'R-' + index,
  text: index === 7 ? long : 'Yêu cầu nguyên văn ' + index,
  status: index === 6 ? 'excluded' : index === 0 ? 'missing' : 'stale',
  disposition: index === 6 ? 'excluded' : 'acceptance',
  exclusionReason: index === 6 ? 'Ngoài phạm vi đã ghi' : undefined,
  goalVersion: 2,
  source: { path: 'missing-source.md', sha256: digest },
  criteria:
    index === 0
      ? []
      : Array.from({ length: 6 }, (_, c) => ({
          id: 'AC-' + index + '-' + c,
          text: 'Điều kiện nguyên văn ' + index + '-' + c,
          status: 'stale',
          checks: [
            {
              id: 'CHK-1',
              scope: 'goal',
              gateId: gate.gateId,
              commit,
              status: 'stale',
              recordedStatus: 'fail',
              freshness: 'stale',
              reason: 'Kết quả đã ghi, không phải lần chạy mới.',
            },
          ],
          packages: [],
        })),
}));

it.skipIf(!browserPath).each([0, 250])(
  'keeps selected evidence, cancellation and refresh semantics with %ims delayed animation observation',
  async observationDelay => {
    let refreshed = false;
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          outcome: refreshed ? 'Header refreshed' : 'Recorded purpose',
          requirements,
          gates: [{ ...gate, scope: 'goal' }],
        });
      if (url.pathname.includes('/source/')) {
        res.writeHead(404);
        res.end('Source snapshot unavailable');
        return;
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 1280,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await b.command('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
      });
      await b.click('Xem chi tiết');
      await b.until('document.querySelector(".requirement-list") !== null');
      expect(
        await b.evaluate('Array.from(document.querySelectorAll(".requirement-row h3")).map(e=>e.textContent)'),
      ).toEqual(requirements.map(r => r.text));
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).not.toContain(
        'Điều kiện nguyên văn',
      );
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).toContain(
        'Đã loại / hoãn khỏi Goal này',
      );
      await b.click('Xem bằng chứng của yêu cầu');
      expect(await b.evaluate('document.querySelector(".evidence-detail").innerText')).toContain(
        'Chưa có điều kiện nghiệm thu liên kết',
      );
      expect(
        await b.evaluate('document.querySelector("[aria-current=true][data-focus=requirement-R-0-evidence]") !== null'),
      ).toBe(true);
      // Capture the real native Animation before render/CI load can outlive its 160ms duration.
      // Pause only test-observed animations; product cancellation must still make the previous one idle.
      expect(
        await b.evaluate(`(()=>{
        window.layoutAnimations=[];window.nativeLayoutAnimate=Element.prototype.animate;
        Element.prototype.animate=function(...args){
          var animation=window.nativeLayoutAnimate.apply(this,args);
          window.layoutAnimations.push({animation:animation,initialState:animation.playState,duration:animation.effect.getTiming().duration});
          animation.pause();return animation;
        };
        var first=document.querySelector('[data-focus=requirement-R-1-evidence]');first.focus();first.click();
        return window.layoutAnimations.length;
      })()`),
      ).toBe(1);
      if (observationDelay) await b.evaluate('new Promise(resolve=>setTimeout(resolve,' + observationDelay + '))');
      expect(await b.evaluate('window.layoutAnimations[0].initialState')).toBe('running');
      expect(await b.evaluate('window.layoutAnimations[0].duration')).toBe(160);
      expect(await b.evaluate('window.layoutAnimations[0].animation.playState')).toBe('paused');
      const motion = await b.evaluate<{
        duration: number;
        previous: string;
        newest: string;
        initialState: string;
        count: number;
        focus: string;
      }>(`(()=>{
        var last=document.querySelector('[data-focus=requirement-R-7-evidence]');last.focus();last.click();
        var previous=window.layoutAnimations[0], current=window.layoutAnimations[1];
        return {count:window.layoutAnimations.length,duration:current.duration,initialState:current.initialState,previous:previous.animation.playState,newest:document.querySelector('.evidence-detail>h3').textContent,focus:document.activeElement.id};
      })()`);
      expect(motion.count).toBe(2);
      expect(motion.initialState).toBe('running');
      expect(motion.focus).toBe('resource-title');
      expect(
        await b.evaluate(`(()=>{
        Element.prototype.animate=window.nativeLayoutAnimate;
        var current=window.layoutAnimations[1].animation;current.play();return current.finished.then(()=>current.playState==='finished');
      })()`),
      ).toBe(true);
      expect(motion.duration).toBe(160);
      expect(motion.previous).toBe('idle');
      expect(motion.newest).toBe(long);
      expect(await b.evaluate('document.querySelectorAll(".evidence-detail>.panel").length')).toBe(6);
      expect(
        await b.evaluate(
          'document.querySelector(".evidence-workspace>.requirement-list").getBoundingClientRect().right < document.querySelector(".evidence-detail").getBoundingClientRect().left',
        ),
      ).toBe(true);
      refreshed = true;
      await b.until('document.querySelector("h1")?.textContent === "Header refreshed"');
      expect(await b.evaluate('document.getAnimations().length')).toBe(0);
      expect(await b.evaluate('document.querySelector(".evidence-detail>h3").textContent')).toBe(long);
      await b.click('Đọc nguồn của yêu cầu');
      await b.until('document.querySelector("main").textContent.includes("Source unavailable")');
      await b.click('Quay lại bằng chứng của yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('evidence-source');
      await b.click('Quay lại đúng yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('requirement-R-7-evidence');
      await b.command('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      await b.evaluate('document.querySelector("[data-focus=requirement-R-7-evidence]").focus()');
      await b.command('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: ' ',
        code: 'Space',
        windowsVirtualKeyCode: 32,
      });
      await b.command('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: ' ',
        code: 'Space',
        windowsVirtualKeyCode: 32,
      });
      expect(await b.evaluate('document.querySelector(".evidence-detail>h3").textContent')).toBe(long);
      expect(await b.evaluate('document.getAnimations().length')).toBe(0);
      expect(
        await b.evaluate('getComputedStyle(document.querySelector(".evidence-workspace>.requirement-list")).display'),
      ).toBe('none');
      expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 320,
        height: 700,
        deviceScaleFactor: 1,
        mobile: true,
      });
      expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
      await b.click('Quay lại đúng yêu cầu');
      expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('requirement-R-7-evidence');
      expect(
        await b.evaluate(
          '(()=>{var r=document.activeElement.getBoundingClientRect();return r.top>=0 && r.bottom<=innerHeight})()',
        ),
      ).toBe(true);
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'shows an honest empty list and preserves phone list-to-evidence return in ordinary motion',
  async () => {
    let empty = true;
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, { ...detail('GOAL-A'), requirements: empty ? [] : requirements.slice(0, 2) });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Xem chi tiết');
      await b.until('document.querySelector(".requirement-list") !== null');
      expect(await b.evaluate('document.querySelector(".requirement-list").innerText')).toContain(
        'Chưa có yêu cầu được ghi nhận',
      );
      empty = false;
      await b.until('document.querySelectorAll(".requirement-row").length===2');
      await b.command('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      });
      for (let index = 0; index < 3; index++) {
        await b.click('Xem bằng chứng của yêu cầu');
        expect(await b.evaluate('document.querySelector(".evidence-detail>h3").textContent')).toBe(
          requirements[0]!.text,
        );
        await b.click('Quay lại đúng yêu cầu');
        expect(await b.evaluate('document.activeElement.getAttribute("data-focus")')).toBe('requirement-R-0-evidence');
      }
      expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
    } finally {
      await b.close();
    }
  },
  25000,
);
