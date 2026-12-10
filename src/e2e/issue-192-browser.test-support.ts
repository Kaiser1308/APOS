import { spawn } from 'node:child_process';

type Node = { role?: { value?: string }; name?: { value?: string }; backendDOMNodeId?: number };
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
    if (named.length !== 1 || !named[0]?.backendDOMNodeId) return { count: named.length, text: '', html: '' };
    const resolved = (await command('DOM.resolveNode', { backendNodeId: named[0].backendDOMNodeId })) as {
      object: { objectId: string };
    };
    const result = (await command('Runtime.callFunctionOn', {
      objectId: resolved.object.objectId,
      functionDeclaration: 'function(){return {text:this.innerText,html:this.outerHTML}}',
      returnByValue: true,
    })) as { result: { value: { text: string; html: string } } };
    return { count: named.length, ...result.result.value };
  };
  await command('Page.enable');
  await command('Page.navigate', { url });
  await until('document.body && document.body.innerText.includes("GOAL-001")');
  return {
    command,
    evaluate,
    until,
    region,
    close() {
      socket.close();
      child.kill();
    },
  };
}

/** Accept both grouped markup text and flat text, while requiring a consistent boundary between package descriptions. */
export function packageAssociations(text: string): boolean {
  const one = text.indexOf('WP-01');
  const two = text.indexOf('WP-02');
  if (one < 0 || two < 0) return false;
  const a = Math.min(one, two);
  const b = Math.max(one, two);
  const firstId = one < two ? 'WP-01' : 'WP-02';
  const good = (part: string, id: string) =>
    id === 'WP-01'
      ? /(^|\D)37(\D|$)/.test(part) && /(open|đang chờ|đang mở)/i.test(part)
      : /(^|\D)23(\D|$)/.test(part) && /(resolved|closed|đã giải quyết|đã đóng|kết thúc)/i.test(part);
  for (let split = a + 5; split <= b; split++) {
    const first = text.slice(0, split);
    const second = text.slice(split);
    if (good(first, firstId) && good(second, firstId === 'WP-01' ? 'WP-02' : 'WP-01')) return true;
  }
  return false;
}

/** Compare the full instant in UTC or a selected browser timezone without assuming whole-hour offsets. */
export function displaysAsOf(text: string, instant: string, timezone: string): boolean {
  const date = new Date(instant);
  const possibilities = [timezone, 'UTC'].map(zone => {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const get = (name: string) => Number(parts.find(part => part.type === name)?.value);
    const hour = get('hour');
    return {
      year: get('year'),
      month: get('month'),
      day: get('day'),
      hour,
      minute: get('minute'),
      hour12: hour % 12 || 12,
    };
  });
  const asOf = text.search(/as\s*of|asof|tính đến|mốc/i);
  if (asOf < 0) return false;
  const context = text.slice(Math.max(0, asOf - 180), asOf + 180);
  return possibilities.some(({ year, month, day, hour, hour12, minute }) => {
    const time = new RegExp(`(?:^|\\D)0?(?:${hour}|${hour12})[:.]${String(minute).padStart(2, '0')}(?:\\D|$)`);
    const dateToken = (value: number) => new RegExp(`(?:^|\\D)0?${value}(?:\\D|$)`);
    const monthName = month === 12 && /dec(?:ember)?|tháng\s*12|thg\s*12/i.test(context);
    return (
      context.includes(String(year)) &&
      dateToken(day).test(context) &&
      (dateToken(month).test(context) || monthName) &&
      time.test(context)
    );
  });
}
