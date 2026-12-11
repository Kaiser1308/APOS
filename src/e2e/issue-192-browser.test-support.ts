import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function browserExecutable(): string | undefined {
  const explicit = process.env.APOS_UI_CHROME ?? process.env.CHROME_PATH;
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(
    (x): x is string => Boolean(x),
  );
  const candidates = explicit
    ? [explicit]
    : process.platform === 'win32'
      ? roots.flatMap(root => [
          join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        ])
      : [];
  return candidates.find(path => existsSync(path) && spawnSync(path, ['--version'], { timeout: 10000 }).status === 0);
}

type Node = {
  nodeId: string;
  parentId?: string;
  role?: { value?: string };
  name?: { value?: string };
  backendDOMNodeId?: number;
};
export async function openBrowser(chrome: string, url: string) {
  const child = spawn(
    chrome,
    ['--headless', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  const port = await new Promise<string>((resolve, reject) => {
    let stderr = '';
    const timeout = setTimeout(() => reject(new Error('Chromium debug timeout')), 15_000);
    child.stderr.on('data', data => {
      stderr += String(data);
      const found = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr);
      if (found) {
        clearTimeout(timeout);
        resolve(new URL(found[1]!).port);
      }
    });
    child.once('error', reject);
  });
  let target: { webSocketDebuggerUrl: string } | undefined;
  for (let i = 0; i < 100 && !target; i++) {
    const list = (await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json())) as {
      type: string;
      webSocketDebuggerUrl: string;
    }[];
    target = list.find(item => item.type === 'page');
    if (!target) await new Promise(resolve => setTimeout(resolve, 50));
  }
  if (!target) {
    child.kill();
    throw new Error('no Chromium page target');
  }
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => resolve();
    socket.onerror = () => reject(new Error('CDP socket failure'));
  });
  let next = 0;
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  socket.onmessage = event => {
    const message = JSON.parse(String(event.data)) as { id?: number; result?: unknown; error?: { message: string } };
    if (!message.id) return;
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  };
  const command = (method: string, params: object = {}) =>
    new Promise<unknown>((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression: string) => {
    const result = (await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })) as {
      result: { value: unknown };
      exceptionDetails?: unknown;
    };
    if (result.exceptionDetails) throw new Error('browser evaluation failed');
    return result.result.value;
  };
  const until = async (expression: string, timeout = 10_000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      if (await evaluate(expression)) return;
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    throw new Error(`browser condition timed out: ${expression}`);
  };
  const region = async () => {
    const tree = (await command('Accessibility.getFullAXTree')) as { nodes: Node[] };
    const named = tree.nodes.filter(
      node =>
        node.role?.value === 'region' && /^(Recorded waiting time|Thời gian chờ đã ghi)$/i.test(node.name?.value ?? ''),
    );
    if (named.length !== 1 || !named[0]?.backendDOMNodeId)
      return { count: named.length, text: '', html: '', inViewport: false };
    const resolved = (await command('DOM.resolveNode', { backendNodeId: named[0].backendDOMNodeId })) as {
      object: { objectId: string };
    };
    const result = (await command('Runtime.callFunctionOn', {
      objectId: resolved.object.objectId,
      functionDeclaration:
        'function(){const r=this.getBoundingClientRect();return {text:this.innerText,html:this.outerHTML,inViewport:r.width>0&&r.height>0&&r.bottom>0&&r.right>0&&r.top<innerHeight&&r.left<innerWidth}}',
      returnByValue: true,
    })) as { result: { value: { text: string; html: string } } };
    return { count: named.length, ...result.result.value };
  };
  const regionFacts = async () => {
    const tree = (await command('Accessibility.getFullAXTree')) as { nodes: Node[] };
    const regionNode = tree.nodes.find(
      node =>
        node.role?.value === 'region' && /^(Recorded waiting time|Thời gian chờ đã ghi)$/i.test(node.name?.value ?? ''),
    );
    if (!regionNode?.backendDOMNodeId) return { groups: [], times: [] };
    const byId = new Map(tree.nodes.map(node => [node.nodeId, node]));
    const under = (node: Node, root: string) => {
      let id = node.parentId;
      while (id) {
        if (id === root) return true;
        id = byId.get(id)?.parentId;
      }
      return false;
    };
    const details = async (node: Node, functionDeclaration: string) => {
      if (!node.backendDOMNodeId) return undefined;
      const resolved = (await command('DOM.resolveNode', { backendNodeId: node.backendDOMNodeId })) as {
        object: { objectId: string };
      };
      const result = (await command('Runtime.callFunctionOn', {
        objectId: resolved.object.objectId,
        functionDeclaration,
        returnByValue: true,
      })) as { result: { value: unknown } };
      return result.result.value;
    };
    const groups: { name: string; text: string; accessible: string; visible: boolean }[] = [];
    for (const node of tree.nodes.filter(item => item.role?.value === 'group' && under(item, regionNode.nodeId))) {
      const value = (await details(
        node,
        'function(){const r=this.getBoundingClientRect();const s=getComputedStyle(this);return {text:this.innerText,visible:r.width>0&&r.height>0&&s.visibility!=="hidden"&&s.display!=="none"}}',
      )) as { text: string; visible: boolean } | undefined;
      if (!value) continue;
      groups.push({
        name: node.name?.value ?? '',
        text: value.text,
        visible: value.visible,
        accessible: tree.nodes
          .filter(item => under(item, node.nodeId))
          .map(item => item.name?.value ?? '')
          .join(' '),
      });
    }
    await command('DOM.getDocument');
    const front = (await command('DOM.pushNodesByBackendIdsToFrontend', {
      backendNodeIds: [regionNode.backendDOMNodeId],
    })) as { nodeIds: number[] };
    const found = (await command('DOM.querySelectorAll', {
      nodeId: front.nodeIds[0],
      selector: 'time[datetime]',
    })) as { nodeIds: number[] };
    const times: {
      label: string | null;
      datetime: string;
      text: string;
      visible: boolean;
      accessible: boolean;
      parts: Record<string, string>;
      backendNodeId: number;
    }[] = [];
    for (const nodeId of found.nodeIds) {
      const described = (await command('DOM.describeNode', { nodeId })) as { node: { backendNodeId: number } };
      const value = (await details(
        { nodeId: '', backendDOMNodeId: described.node.backendNodeId },
        `function(){const r=this.getBoundingClientRect(),s=getComputedStyle(this);return {datetime:this.getAttribute('datetime'),text:this.innerText,parts:Object.fromEntries([...this.querySelectorAll('[data-asof-part]')].filter(e=>{const q=e.getBoundingClientRect(),v=getComputedStyle(e);return q.width>0&&q.height>0&&v.display!=='none'&&v.visibility!=='hidden'}).map(e=>[e.getAttribute('data-asof-part'),e.innerText])),visible:r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'}}`,
      )) as { datetime: string; text: string; visible: boolean; parts: Record<string, string> };
      const ax = (await command('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false })) as {
        nodes: { name?: { value?: string }; description?: { value?: string } }[];
      };
      const own = `${ax.nodes[0]?.name?.value ?? ''} ${ax.nodes[0]?.description?.value ?? ''}`.trim();
      const label = /(?:^|\s)(?:As of|Tính đến)(?:\s|$)/i.test(own) ? own : null;
      times.push({
        ...value,
        label,
        accessible: Boolean(value.text.trim()) && own.includes(value.text.trim()),
        backendNodeId: described.node.backendNodeId,
      });
    }
    return { groups, times };
  };
  const changeTime = async (
    backendNodeId: number,
    action: 'part' | 'datetime' | 'label',
    key: string,
    value: string,
  ) => {
    const resolved = (await command('DOM.resolveNode', { backendNodeId })) as { object: { objectId: string } };
    const response = (await command('Runtime.callFunctionOn', {
      objectId: resolved.object.objectId,
      functionDeclaration: `function(action,key,value){if(action==='part'){const node=this.querySelector('[data-asof-part="'+key+'"]');if(!node)return false;node.textContent=value;return true}if(action==='datetime'){this.setAttribute('datetime',value);return true}this.removeAttribute('aria-labelledby');this.setAttribute('aria-label',value);return true}`,
      arguments: [{ value: action }, { value: key }, { value }],
      returnByValue: true,
    })) as { result: { value: boolean } };
    return response.result.value;
  };
  await command('Page.enable');
  await command('Page.navigate', { url });
  await until('document.body && document.body.innerText.includes("GOAL-001")');
  return {
    command,
    evaluate,
    until,
    region,
    regionFacts,
    changeTime,
    close() {
      socket.close();
      child.kill();
    },
  };
}

export type PanelFacts = {
  groups: { name: string; text: string; accessible: string; visible: boolean }[];
  times: { label: string | null; datetime: string; text: string; visible: boolean; accessible: boolean }[];
};
/** HOW v4 scoped semantic checks; visible and accessible package facts must agree. */
export function panelFactsMatch(facts: PanelFacts, expectedInstant: string): boolean {
  const cases = [
    { id: 'WP-01', occurrence: 'EV-192-PKG-A', amount: 37, status: /(open|đang chờ|đang mở)/i },
    {
      id: 'WP-02',
      occurrence: 'EV-192-PKG-B',
      amount: 23,
      status: /(resolved|closed|đã giải quyết|đã đóng|kết thúc)/i,
    },
  ];
  const scopes = cases.every(item => {
    const token = (text: string, id: string) => new RegExp(`(^|[^A-Za-z0-9-])${id}([^A-Za-z0-9-]|$)`).test(text);
    const match = facts.groups.filter(group => token(group.name, item.id) && token(group.name, item.occurrence));
    const amount = new RegExp(`(^|[^0-9])${item.amount}([^0-9]|$)`);
    return (
      match.length === 1 &&
      match[0]!.visible &&
      amount.test(match[0]!.text) &&
      item.status.test(match[0]!.text) &&
      amount.test(match[0]!.accessible) &&
      item.status.test(match[0]!.accessible)
    );
  });
  const asOf = facts.times.filter(item => /(?:^|\s)(?:As of|Tính đến)(?:\s|$)/i.test(item.label ?? ''));
  const times = asOf.filter(
    item =>
      item.visible &&
      item.accessible &&
      item.text.trim() &&
      item.datetime === expectedInstant &&
      Number.isFinite(Date.parse(item.datetime)) &&
      new Date(item.datetime).toISOString() === expectedInstant,
  );
  return scopes && asOf.length === 1 && times.length === 1;
}

export function asOfSemanticMatch(
  candidate: {
    visible: boolean;
    accessible: boolean;
    label: string | null;
    datetime: string;
    text: string;
    parts: Record<string, string>;
  },
  instant: string,
  locale: string,
  zone: string,
): boolean {
  const date = new Date(instant);
  if (
    !candidate.visible ||
    !candidate.accessible ||
    !candidate.label ||
    !Number.isFinite(Date.parse(candidate.datetime)) ||
    new Date(candidate.datetime).getTime() !== date.getTime()
  )
    return false;
  const parts = (options: Intl.DateTimeFormatOptions, value = date) =>
    Object.fromEntries(
      new Intl.DateTimeFormat(locale, { timeZone: zone, ...options })
        .formatToParts(value)
        .map(part => [part.type, part.value]),
    );
  const expected = parts({
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  });
  const digits = new Map<string, string>();
  for (const system of Intl.supportedValuesOf('numberingSystem')) {
    const format = new Intl.NumberFormat(locale, { numberingSystem: system, useGrouping: false });
    for (let digit = 0; digit < 10; digit++) {
      const glyph = format.format(digit);
      if ([...glyph].length === 1) digits.set(glyph, String(digit));
    }
  }
  const numeric = (text: string | undefined) =>
    text?.trim() ? Number([...text].map(char => digits.get(char) ?? char).join('')) : Number.NaN;
  for (const key of ['year', 'day', 'minute'])
    if (!candidate.parts[key] || numeric(candidate.parts[key]) !== numeric(expected[key])) return false;
  const month = candidate.parts.month?.trim().toLocaleLowerCase(locale);
  const months = ['numeric', '2-digit', 'short', 'long'].map(style =>
    parts({ month: style as 'numeric' | '2-digit' | 'short' | 'long' })
      .month?.trim()
      .toLocaleLowerCase(locale),
  );
  if (!month || (!months.includes(month) && numeric(month) !== numeric(expected.month))) return false;
  const twelve = parts({ hour: 'numeric', hour12: true });
  const opposite = parts({ hour: 'numeric', hour12: true }, new Date(date.getTime() + 12 * 3600_000));
  const hasPeriod = (period: string | undefined) =>
    Boolean(period && candidate.text.toLocaleLowerCase(locale).includes(period.trim().toLocaleLowerCase(locale)));
  const matchingPeriod = hasPeriod(twelve.dayPeriod);
  const wrongPeriod = hasPeriod(opposite.dayPeriod) && opposite.dayPeriod !== twelve.dayPeriod;
  const hour = numeric(candidate.parts.hour);
  if (wrongPeriod || !(matchingPeriod ? hour === numeric(twelve.hour) : hour === numeric(expected.hour))) return false;
  const zoneText = [...(candidate.parts.zone ?? '')]
    .map(char => digits.get(char) ?? char)
    .join('')
    .replace(/\s/g, '')
    .toUpperCase();
  const names = ['short', 'long', 'shortOffset', 'longOffset', 'shortGeneric', 'longGeneric'].map(style =>
    (parts({ timeZoneName: style as Intl.DateTimeFormatOptions['timeZoneName'] }).timeZoneName ?? '')
      .replace(/\s/g, '')
      .toUpperCase(),
  );
  const goodZone =
    Boolean(zoneText) &&
    (names.includes(zoneText) ||
      (zone === 'UTC'
        ? /^(UTC|GMT|(?:UTC|GMT)?[+-]0{1,2}(?::?00)?)$/.test(zoneText)
        : /^(?:(?:UTC|GMT)?\+0?5:?45|ASIA\/KATHMANDU|ASIA\/KATMANDU)$/.test(zoneText)));
  return goodZone && (candidate.parts.second === undefined || numeric(candidate.parts.second) === date.getUTCSeconds());
}
