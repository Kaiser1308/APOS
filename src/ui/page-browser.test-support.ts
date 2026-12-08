import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PAGE } from './page.js';

export const browserPath = [
  process.env.APOS_UI_CHROME,
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((path): path is string => Boolean(path && existsSync(path)));
type Message = { id?: number; result?: unknown; error?: { message: string } };
/** Real browser, no application-internal test API. Set APOS_UI_CHROME to a Chromium executable. */
export async function browserFixture(reply: (url: URL, res: ServerResponse) => void, initialPath = '/') {
  if (!browserPath || !existsSync(browserPath)) throw new Error('Set APOS_UI_CHROME to Chromium');
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/') {
      res.setHeader('Content-Type', 'text/html');
      res.end(PAGE);
    } else reply(url, res);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const dir = mkdtempSync(join(tmpdir(), 'apos-ui-browser-'));
  const child: ChildProcess = spawn(
    browserPath,
    [
      '--headless',
      '--no-sandbox',
      '--disable-gpu',
      '--remote-debugging-port=0',
      `--user-data-dir=${dir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let socket: WebSocket | undefined;
  try {
    const endpoint = await new Promise<string>((resolve, reject) => {
      let buffer = '';
      const timeout = setTimeout(() => reject(new Error('Chromium launch timeout')), 15000);
      child.stderr?.on('data', data => {
        buffer += String(data);
        const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(buffer);
        if (match) {
          clearTimeout(timeout);
          resolve(match[1]);
        }
      });
      child.once('error', reject);
    });
    const port = new URL(endpoint).port;
    // DevTools can announce its socket before about:blank has a page target.
    let pageEndpoint: string | undefined;
    const targetDeadline = Date.now() + 7000;
    while (!pageEndpoint && Date.now() < targetDeadline) {
      const targets = (await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json())) as {
        webSocketDebuggerUrl: string;
        type: string;
      }[];
      pageEndpoint = targets.find(t => t.type === 'page')?.webSocketDebuggerUrl;
      if (!pageEndpoint) await new Promise(resolve => setTimeout(resolve, 30));
    }
    if (!pageEndpoint) throw new Error('Chromium page target launch timeout');
    socket = new WebSocket(pageEndpoint);
    await new Promise<void>((resolve, reject) => {
      socket!.onopen = () => resolve();
      socket!.onerror = reject;
    });
    let id = 0;
    const waiting = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>();
    socket.onmessage = event => {
      const message = JSON.parse(String(event.data)) as Message;
      if (message.id) {
        const pending = waiting.get(message.id);
        waiting.delete(message.id);
        if (message.error) pending?.reject(new Error(message.error.message));
        else pending?.resolve(message.result);
      }
    };
    const command = (method: string, params: object = {}): Promise<unknown> =>
      new Promise((resolve, reject) => {
        const key = ++id;
        waiting.set(key, { resolve, reject });
        socket!.send(JSON.stringify({ id: key, method, params }));
      });
    const evaluate = async <T>(expression: string): Promise<T> => {
      const value = (await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })) as {
        result: { value: T };
        exceptionDetails?: unknown;
      };
      if (value.exceptionDetails) throw new Error(JSON.stringify(value.exceptionDetails));
      return value.result.value;
    };
    const until = async (expression: string) => {
      const end = Date.now() + 7000;
      while (Date.now() < end) {
        if (await evaluate<boolean>(expression)) return;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      throw new Error(`Browser condition not reached: ${expression}`);
    };
    const click = async (label: string) => {
      const found = await evaluate<boolean>(
        `(()=>{const e=Array.from(document.querySelectorAll('button,a,summary')).find(e=>e.textContent.trim()===${JSON.stringify(label)});if(!e)return false;const parents=[];for(let p=e.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS'&&!p.open&&p.querySelector('summary')!==e)parents.unshift(p);parents.forEach(p=>p.querySelector('summary').click());e.focus();e.click();return true})()`,
      );
      if (!found) throw new Error(`No control: ${label}`);
    };
    await command('Page.navigate', { url: origin + initialPath });
    await until('document.readyState === "complete"');
    return {
      evaluate,
      until,
      click,
      command,
      origin,
      close: async () => {
        const stopped =
          child.exitCode !== null || child.signalCode !== null
            ? Promise.resolve()
            : new Promise<void>(resolve => {
                child.once('exit', () => resolve());
              });
        socket!.send(JSON.stringify({ id: ++id, method: 'Browser.close' }));
        await stopped;
        socket?.close();
        server.closeAllConnections();
        await new Promise<void>(resolve => server.close(() => resolve()));
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      },
    };
  } catch (error) {
    socket?.close();
    child.kill();
    server.closeAllConnections();
    server.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    throw error;
  }
}
