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
