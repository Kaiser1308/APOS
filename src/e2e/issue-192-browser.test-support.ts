import { spawn } from 'node:child_process';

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
    const times = (await details(
      regionNode,
      `function(){return [...this.querySelectorAll('time[datetime]')].map(t=>{const r=t.getBoundingClientRect(),s=getComputedStyle(t);return {label:t.getAttribute('aria-label'),datetime:t.getAttribute('datetime'),text:t.innerText,visible:r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'}})}`,
    )) as { label: string | null; datetime: string; text: string; visible: boolean }[];
    const regionAccessible = tree.nodes
      .filter(item => under(item, regionNode.nodeId))
      .map(item => item.name?.value ?? '')
      .join(' ');
    return {
      groups,
      times: times.map(item => ({
        ...item,
        accessible: Boolean(item.text.trim()) && regionAccessible.includes(item.text.trim()),
      })),
    };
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
  const asOf = facts.times.filter(item => /^(As of|Tính đến)$/.test(item.label ?? ''));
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
