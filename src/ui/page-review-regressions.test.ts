import { expect, it } from 'vitest';
import { browserFixture, browserPath } from './page-browser.test-support.js';
import { detail, json, routes, snapshot } from './page-fixtures.test-support.js';
import type { GoalRow } from './read-model.js';

// Same missing-holder shape that buildSnapshot emits when a Goal cannot be loaded.
const broken: GoalRow = {
  id: 'GOAL-BROKEN',
  packages: { green: 0, total: 0 },
  legacy: false,
  attempts: 0,
  elapsedMinutes: 0,
  integrityError: 'broken hash chain',
};

it.skipIf(!browserPath)(
  'keeps genuine unreadable rows discoverable in both All and Human filters',
  async () => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/snapshot')
        return json(res, {
          ...snapshot,
          goals: [...snapshot.goals, broken],
          incomplete: ['GOAL-BROKEN: broken hash chain'],
          plan: undefined,
        });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Goals');
      expect(await b.evaluate('document.querySelector("#goal-results").textContent')).toContain('GOAL-BROKEN');
      await b.evaluate(
        'var holder=document.querySelector("#holder");holder.value="human";holder.dispatchEvent(new Event("change"))',
      );
      expect(await b.evaluate('document.querySelector("#goal-results").textContent')).toContain('GOAL-BROKEN');
      expect(await b.evaluate('document.querySelector("#goal-results").textContent')).toContain('broken hash chain');
      await b.evaluate(
        'var search=document.querySelector("#search");search.value="BROKEN";search.dispatchEvent(new Event("input"))',
      );
      expect(await b.evaluate('document.querySelectorAll(".goal-row").length')).toBe(1);
      await b.evaluate(
        'var holder=document.querySelector("#holder");holder.value="lead";holder.dispatchEvent(new Event("change"))',
      );
      expect(await b.evaluate('document.querySelectorAll(".goal-row").length')).toBe(0);
    } finally {
      await b.close();
    }
  },
  25000,
);

function historyPage(total: number, before: string | null) {
  const last = before ? Number(before.slice(3)) - 1 : total;
  const first = Math.max(1, last - 199);
  return {
    events: Array.from({ length: last - first + 1 }, (_, i) => {
      const n = last - i;
      return {
        id: 'EV-' + n,
        type: 'record-' + n,
        at: new Date(1700000000000 + n * 1000).toISOString(),
        data: 'entry ' + n,
      };
    }),
    nextBefore: first > 1 ? 'EV-' + first : undefined,
  };
}
const loadedIds = 'Array.from(document.querySelectorAll(".event")).map(e=>e.dataset.key.slice(6))';
const olderExists = 'Array.from(document.querySelectorAll("button")).some(b=>b.textContent==="Older events")';

it.skipIf(!browserPath)(
  'rebases refreshed history and reaches every event across a disjoint 400-to-700 page jump',
  async () => {
    let total = 400;
    const cursors: string[] = [];
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A') {
        const before = url.searchParams.get('before');
        if (before) cursors.push(before);
        return json(res, {
          ...detail('GOAL-A'),
          outcome: 'History total ' + total,
          timeline: historyPage(total, before),
        });
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent === "History total 400"');
      total = 700;
      await b.evaluate('document.dispatchEvent(new Event("visibilitychange"))');
      await b.until('document.querySelector("h1")?.textContent === "History total 700"');
      await b.click('Timeline');
      // Only the newest contiguous page is shown, never a union with a hidden gap.
      expect(await b.evaluate(loadedIds)).toEqual(Array.from({ length: 200 }, (_, i) => 'EV-' + (700 - i)));
      for (const count of [400, 600, 700]) {
        await b.click('Older events');
        await b.until('document.querySelectorAll(".event").length === ' + count);
      }
      expect(await b.evaluate(loadedIds)).toEqual(Array.from({ length: 700 }, (_, i) => 'EV-' + (700 - i)));
      expect(cursors).toEqual(['EV-501', 'EV-301', 'EV-101']);
      expect(await b.evaluate(olderExists)).toBe(false);
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'rejects an old pending page after refresh rebases the same Goal history',
  async () => {
    let total = 400,
      release: (() => void) | undefined;
    let requested!: () => void;
    const firstRequest = new Promise<void>(resolve => {
      requested = resolve;
    });
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A') {
        const before = url.searchParams.get('before');
        if (before === 'EV-201') {
          release = () => {
            if (!res.writableEnded) json(res, { timeline: historyPage(400, before) });
          };
          requested();
          return;
        }
        return json(res, {
          ...detail('GOAL-A'),
          outcome: 'History total ' + total,
          timeline: historyPage(total, before),
        });
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent === "History total 400"');
      await b.click('Timeline');
      await b.click('Older events');
      await firstRequest;
      await b.click('Overview');
      total = 700;
      await b.evaluate('document.dispatchEvent(new Event("visibilitychange"))');
      await b.until('document.querySelector("h1")?.textContent === "History total 700"');
      release?.();
      await b.until('performance.getEntriesByType("resource").some(e=>e.name.endsWith("?before=EV-201"))');
      await b.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      await b.click('Timeline');
      expect(await b.evaluate(loadedIds)).toEqual(Array.from({ length: 200 }, (_, i) => 'EV-' + (700 - i)));
      await b.click('Older events');
      await b.until('document.querySelectorAll(".event").length === 400');
      expect(await b.evaluate(loadedIds)).toContain('EV-500');
      expect(await b.evaluate(loadedIds)).not.toContain('EV-200');
    } finally {
      release?.();
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'keeps a reading window stable until Latest events explicitly rebases it',
  async () => {
    let total = 400;
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          outcome: 'History total ' + total,
          timeline: historyPage(total, url.searchParams.get('before')),
        });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent === "History total 400"');
      await b.click('Timeline');
      await b.click('Older events');
      await b.until('document.querySelectorAll(".event").length === 400');
      total = 700;
      await b.evaluate('document.dispatchEvent(new Event("visibilitychange"))');
      await b.until('document.querySelector("h1")?.textContent === "History total 700"');
      expect(await b.evaluate(loadedIds)).toEqual(Array.from({ length: 400 }, (_, i) => 'EV-' + (400 - i)));
      await b.click('Latest events');
      await b.until('document.querySelectorAll(".event").length === 200');
      expect(await b.evaluate(loadedIds)).toEqual(Array.from({ length: 200 }, (_, i) => 'EV-' + (700 - i)));
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'returns to original Goal scroll and source trigger after replacing source versions and ignoring a late version',
  async () => {
    let release: (() => void) | undefined;
    let requested!: () => void;
    const secondRequested = new Promise<void>(resolve => {
      requested = resolve;
    });
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A') {
        const d = detail('GOAL-A');
        return json(res, {
          ...d,
          packageList: Array.from({ length: 12 }, (_, i) => ({
            ...d.packageList[0],
            id: 'WP-' + i,
            outcome: 'Long package description ' + i,
          })),
        });
      }
      if (url.pathname.endsWith('/source/2')) {
        release = () => {
          if (!res.writableEnded) res.end('OLD VERSION TWO');
        };
        requested();
        return;
      }
      if (url.pathname.endsWith('/source/3')) {
        res.end('Source version three');
        return;
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector(".dependency-list") !== null');
      await b.evaluate(
        'window.scrollTo(0,500);var source=Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Source document");source.focus({preventScroll:true});source.click()',
      );
      await b.until('document.querySelector("pre[aria-label]") !== null');
      await b.evaluate(
        'document.querySelector("#source-version").value="2";var read=Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Read version");read.focus({preventScroll:true});read.click()',
      );
      await secondRequested;
      await b.evaluate(
        'document.querySelector("#source-version").value="3";var read=Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Read version");read.focus({preventScroll:true});read.click()',
      );
      await b.until('document.querySelector("pre[aria-label]")?.textContent === "Source version three"');
      release?.();
      await b.until('performance.getEntriesByType("resource").some(e=>e.name.endsWith("/source/2"))');
      await b.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      expect(await b.evaluate('document.querySelector("pre[aria-label]").textContent')).toBe('Source version three');
      await b.click('Back to Goal');
      expect(
        await b.evaluate(
          '({focus:document.activeElement.tagName+":"+document.activeElement.textContent.trim().slice(0,40),scroll:scrollY})',
        ),
      ).toEqual({ focus: 'BUTTON:Source document', scroll: 500 });
      expect(await b.evaluate('location.hash')).toBe('#GOAL-A');
    } finally {
      release?.();
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'honors Latest events when a newer automatic read overtakes its pending response',
  async () => {
    let total = 400,
      holdNext = false,
      release: (() => void) | undefined;
    let requested!: () => void;
    const latestRequested = new Promise<void>(resolve => {
      requested = resolve;
    });
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A') {
        if (holdNext) {
          holdNext = false;
          release = () => {
            if (!res.writableEnded)
              json(res, { ...detail('GOAL-A'), outcome: 'History total 700', timeline: historyPage(700, null) });
          };
          requested();
          return;
        }
        return json(res, {
          ...detail('GOAL-A'),
          outcome: 'History total ' + total,
          timeline: historyPage(total, url.searchParams.get('before')),
        });
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent === "History total 400"');
      await b.click('Timeline');
      holdNext = true;
      await b.click('Latest events');
      await latestRequested;
      total = 800;
      await b.evaluate('document.dispatchEvent(new Event("visibilitychange"))');
      await b.until('document.querySelector("h1")?.textContent === "History total 800"');
      expect(await b.evaluate(loadedIds)).toEqual(Array.from({ length: 200 }, (_, i) => 'EV-' + (800 - i)));
      const completed = await b.evaluate<number>(
        'performance.getEntriesByType("resource").filter(e=>e.name.endsWith("/api/goals/GOAL-A")).length',
      );
      release?.();
      await b.until(
        'performance.getEntriesByType("resource").filter(e=>e.name.endsWith("/api/goals/GOAL-A")).length > ' +
          completed,
      );
      await b.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      expect(await b.evaluate(loadedIds)).toEqual(Array.from({ length: 200 }, (_, i) => 'EV-' + (800 - i)));
    } finally {
      release?.();
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'returns to the Story source trigger rather than the identically labeled toolbar control',
  async () => {
    const b = await browserFixture(routes);
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel")');
      await b.click('Story');
      await b.until('document.querySelector("details[data-key=human-brief]") !== null');
      await b.evaluate(
        'var brief=document.querySelector("details[data-key=human-brief]");brief.open=true;var source=brief.querySelector("button");source.focus();source.click()',
      );
      await b.until('document.querySelector("pre[aria-label]") !== null');
      await b.evaluate(
        'document.querySelector("#source-version").value="2";var read=Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Read version");read.focus();read.click()',
      );
      await b.until(
        'document.querySelector("#resource-title")?.textContent.includes("version 2") && document.querySelector("pre[aria-label]") !== null',
      );
      await b.click('Back to Goal');
      expect(await b.evaluate('document.activeElement.closest("details")?.dataset.key')).toBe('human-brief');
      expect(await b.evaluate('document.querySelector("details[data-key=human-brief]").open')).toBe(true);
    } finally {
      await b.close();
    }
  },
  25000,
);
