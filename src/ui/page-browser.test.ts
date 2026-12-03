import { expect, it } from 'vitest';
import { browserFixture, browserPath } from './page-browser.test-support.js';
import { row, snapshot, detail, story, json, routes, digest } from './page-fixtures.test-support.js';

it.skipIf(!browserPath)(
  'triages Human decisions separately and returns from refused evidence without losing the check',
  async () => {
    const b = await browserFixture(routes);
    try {
      await b.until('document.querySelector("#decisions") !== null');
      expect(await b.evaluate('document.querySelector("#decisions").textContent')).toContain('awaiting-outcome');
      expect(await b.evaluate('document.querySelector("#notices").textContent')).toContain('Declared risk');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel old orders")');
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain(
        'Human outcome decision pending',
      );
      expect(await b.evaluate('document.querySelector("#decisions")')).toBeNull();
      await b.click('Gates & logs');
      await b.click('CHK-1 · pass');
      await b.click('delivery log · exit 0');
      await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain('409');
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain(digest);
      await b.click('Back to gate checks');
      expect(await b.evaluate('document.querySelector("details[data-key]").open')).toBe(true);
      expect(await b.evaluate('location.hash')).toContain('GOAL-A');
      expect(await b.evaluate('window.injected')).toBeUndefined();
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'preserves Goal search and holder filters across plan, source, archive and history navigation',
  async () => {
    const b = await browserFixture(routes);
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Goals');
      await b.evaluate(
        'document.querySelector("#search").value="Cancel";document.querySelector("#search").dispatchEvent(new Event("input"));document.querySelector("#holder").value="human";document.querySelector("#holder").dispatchEvent(new Event("change"))',
      );
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel old orders")');
      await b.click('Source document');
      await b.until('document.querySelector("pre")?.textContent.includes("Original Human brief")');
      expect(await b.evaluate('window.injected')).toBeUndefined();
      await b.click('Back to Goal');
      await b.click('Timeline');
      await b.click('Older events');
      await b.until('document.querySelector("main").textContent.includes("goal-drafted")');
      expect(await b.evaluate('document.querySelectorAll(".event").length')).toBe(2);
      await b.click('Back to Goals');
      expect(await b.evaluate('document.querySelector("#search").value')).toBe('Cancel');
      expect(await b.evaluate('document.querySelector("#holder").value')).toBe('human');
      await b.evaluate(
        'document.querySelector("#search").value="";document.querySelector("#search").dispatchEvent(new Event("input"));document.querySelector("#holder").value="done";document.querySelector("#holder").dispatchEvent(new Event("change"))',
      );
      await b.click('Show archived Goals');
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain('GOAL-ARCHIVE');
      await b.click('Kế hoạch');
      expect(await b.evaluate('document.querySelector("main").textContent')).toContain('R-1');
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'ignores old Goal and story responses after navigating to a different Goal',
  async () => {
    let release: (() => void) | undefined;
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A') {
        release = () => {
          if (!res.writableEnded) json(res, detail('GOAL-A'));
        };
        return;
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('location.hash.includes("GOAL-A")');
      await b.click('Goals');
      await b.click('Inspect GOAL-B');
      await b.until('document.querySelector("h1")?.textContent === "Inventory reconciliation"');
      release?.();
      await b.evaluate('new Promise(resolve=>setTimeout(resolve,100))');
      expect(await b.evaluate('document.querySelector("h1").textContent')).toBe('Inventory reconciliation');
      await b.click('Story');
      await b.until('document.querySelector("main").textContent.includes("Lead")');
    } finally {
      release?.();
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'labels last-good data stale and hides the plan when controller reads become incomplete',
  async () => {
    let mode = 'ready';
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/snapshot' && mode === 'error')
        return json(res, { error: 'Controller unavailable' }, 500);
      if (url.pathname === '/api/snapshot' && mode === 'partial')
        return json(res, { ...snapshot, incomplete: ['GOAL-X: broken hash chain'], plan: undefined });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions")?.textContent.includes("GOAL-A")');
      mode = 'error';
      await b.evaluate('document.dispatchEvent(new Event("visibilitychange"))');
      await b.until('document.querySelector("#feedback").textContent.includes("last-good")');
      expect(await b.evaluate('document.querySelector("#decisions").textContent')).toContain('GOAL-A');
      mode = 'partial';
      await b.click('Retry controller');
      await b.until('document.querySelector("#feedback").textContent.includes("Inbox is partial")');
      await b.click('Kế hoạch');
      expect(await b.evaluate('document.querySelector("#view").textContent')).toContain('Plan unavailable');
      expect(await b.evaluate('document.querySelector("#view").textContent')).not.toContain('R-1');
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'never replaces the current story with a late story from the previous Goal',
  async () => {
    let release: (() => void) | undefined;
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A/story') {
        release = () => {
          if (!res.writableEnded) json(res, { ...story, goal: { ...story.goal, outcome: 'OLD GOAL STORY' } });
        };
        return;
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions")?.textContent.includes("GOAL-A")');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel")');
      await b.click('Story');
      await b.until('document.querySelector("#view").textContent.includes("Loading story")');
      await b.click('Goals');
      await b.click('Inspect GOAL-B');
      await b.until('document.querySelector("h1")?.textContent === "Inventory reconciliation"');
      await b.click('Story');
      await b.until('document.querySelector("#view").textContent.includes("Anh giao: Orders")');
      release?.();
      await b.evaluate('new Promise(resolve=>setTimeout(resolve,100))');
      expect(await b.evaluate('document.querySelector("#view").textContent')).not.toContain('OLD GOAL STORY');
    } finally {
      release?.();
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'recovers to Needs you when a bookmarked fragment is malformed',
  async () => {
    const b = await browserFixture(routes, '/#%invalid');
    try {
      await b.until('document.querySelector("#decisions")?.textContent.includes("GOAL-A")');
      expect(await b.evaluate('document.querySelector("h1").textContent')).toBe('Needs you');
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'keeps every lifecycle and dependency visible in large holder-grouped projects without page overflow',
  async () => {
    const lifecycle = [
      row('GOAL-DRAFT', 'draft'),
      row('GOAL-APPROVED', 'approved'),
      row('GOAL-BLOCKED', 'blocked'),
      row('GOAL-VERIFIED'),
      row('GOAL-SELECTED', 'selected', 'lead'),
      row('GOAL-PLANNED', 'planned', 'lead'),
      row('GOAL-TESTING', 'testing', 'lead'),
      row('GOAL-EXECUTING', 'executing', 'lead'),
      row('GOAL-CLOSED', 'closed', 'done'),
      row('GOAL-STOPPED', 'stopped', 'done'),
      row('GOAL-LEGACY', 'legacy', 'done'),
    ];
    const b = await browserFixture((url, res) =>
      url.pathname === '/api/snapshot' ? json(res, { ...snapshot, goals: lifecycle }) : routes(url, res),
    );
    try {
      await b.until('document.querySelector("#decisions")?.textContent.includes("GOAL-A")');
      await b.click('Goals');
      await b.click('Show archived Goals');
      const text = await b.evaluate<string>('document.querySelector("#view").textContent');
      for (const g of lifecycle) expect(text).toContain(g.id);
      await b.click('Needs you');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel")');
      expect(await b.evaluate('document.querySelector("#view").textContent')).toContain('Depends on: WP-1');
      for (const width of [1280, 768, 390]) {
        await b.command('Emulation.setDeviceMetricsOverride', {
          width,
          height: 900,
          deviceScaleFactor: 1,
          mobile: width === 390,
        });
        expect(await b.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true);
      }
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'keeps keyboard focus in the log reader during loading and returns to the exact log control',
  async () => {
    const b = await browserFixture(routes);
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel")');
      await b.click('Gates & logs');
      await b.click('CHK-1 · pass');
      await b.evaluate(
        'const logButton=Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="delivery log · exit 0");logButton.focus();logButton.click()',
      );
      await b.until('document.querySelector("main").textContent.includes("Log unavailable")');
      expect(await b.evaluate('document.activeElement.id')).toBe('resource-title');
      await b.click('Back to gate checks');
      expect(await b.evaluate('document.activeElement.textContent')).toBe('delivery log · exit 0');
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'surfaces disabled assurance and Human exceptions beside a large package graph',
  async () => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A')
        return json(res, {
          ...detail('GOAL-A'),
          assurance: {
            off: ['L0 has no tool'],
            lowAssurance: ['L2'],
            layers: [],
            exceptions: [{ kind: 'manual', ref: 'WP-2', by: 'human', reason: 'inspect on release device' }],
          },
        });
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel")');
      expect(await b.evaluate('document.querySelector("#view").textContent')).toContain('L0 has no tool');
      expect(await b.evaluate('document.querySelector("#view").textContent')).toContain('manual · WP-2 · human');
      await b.click('Complete assurance record');
      expect(await b.evaluate('document.querySelector("pre.assurance").textContent')).toContain(
        'not a security boundary',
      );
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'reads successful log bytes as text and cannot inject markup into the page',
  async () => {
    const b = await browserFixture((url, res) => {
      if (url.pathname.includes('/gate-log/')) {
        res.end('run passed\n<script>window.injected=true</script>');
        return;
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel")');
      await b.click('Gates & logs');
      await b.click('CHK-1 · pass');
      await b.click('delivery log · exit 0');
      await b.until('document.querySelector("pre[aria-label]")?.textContent.includes("run passed")');
      expect(await b.evaluate('window.injected')).toBeUndefined();
      expect(await b.evaluate('document.querySelector("#view").textContent')).toContain(digest);
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'discards a document response after its Goal has been left',
  async () => {
    let release: (() => void) | undefined;
    const b = await browserFixture((url, res) => {
      if (url.pathname.includes('/gate-log/')) {
        release = () => {
          if (!res.writableEnded) res.end('OLD GOAL LOG');
        };
        return;
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel")');
      await b.click('Gates & logs');
      await b.click('CHK-1 · pass');
      await b.click('delivery log · exit 0');
      await b.until('document.querySelector("#view").textContent.includes("Loading document")');
      await b.click('Goals');
      await b.click('Inspect GOAL-B');
      await b.until('document.querySelector("h1")?.textContent === "Inventory reconciliation"');
      release?.();
      await b.evaluate('new Promise(resolve=>setTimeout(resolve,100))');
      expect(await b.evaluate('document.querySelector("#view").textContent')).not.toContain('OLD GOAL LOG');
    } finally {
      release?.();
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'skips to content without navigating away from the selected Goal',
  async () => {
    const b = await browserFixture(routes);
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("h1")?.textContent.includes("Cancel")');
      await b.click('Skip to content');
      expect(await b.evaluate('location.hash')).toBe('#GOAL-A');
      expect(await b.evaluate('document.activeElement.id')).toBe('view');
    } finally {
      await b.close();
    }
  },
  25000,
);

it.skipIf(!browserPath)(
  'distinguishes a package manual-pending check from a passing Goal result',
  async () => {
    const b = await browserFixture((url, res) => {
      if (url.pathname === '/api/goals/GOAL-A') {
        const g = detail('GOAL-A');
        json(res, {
          ...g,
          status: 'blocked',
          blocker: { kind: 'manual', note: 'Waiting for Human' },
          packages: { green: 1, total: 2 },
          packageList: g.packageList.map(p => ({ ...p, status: p.id === 'WP-2' ? 'needs-human' : 'green' })),
          gates: [
            { ...g.gates[0], scope: 'goal' },
            { ...g.gates[0], scope: 'post-merge', result: 'unverifiable' },
          ].concat(
            g.gates.map(gate => ({
              ...gate,
              scope: 'WP-2',
              result: 'needs-human',
              checks: gate.checks.map(c => ({
                ...c,
                status: 'manual-pending',
                reason: 'Human must inspect this exact delivery commit',
              })),
            })),
          ),
        });
        return;
      }
      routes(url, res);
    });
    try {
      await b.until('document.querySelector("#decisions") !== null');
      await b.click('Inspect GOAL-A');
      await b.until('document.querySelector("#view").textContent.includes("Waiting for Human")');
      await b.click('Gates & logs');
      await b.click('CHK-1 · manual-pending');
      const text = await b.evaluate<string>('document.querySelector("#view").textContent');
      expect(text).toContain('Goal gate');
      expect(text).toContain('Post-merge gate');
      expect(text).toContain('unverifiable');
      expect(text).toContain('Package gate · WP-2');
      expect(text).toContain('Human must inspect this exact delivery commit');
    } finally {
      await b.close();
    }
  },
  25000,
);
