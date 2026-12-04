// Shared headless Chrome harness for the screenshot capture and the judge demo
// check. It serves the app, drives it over the DevTools Protocol with real
// pointer input, and records console errors, page exceptions and failed requests.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const socket = net.createServer();
    socket.on('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const { port } = socket.address();
      socket.close(() => resolve(port));
    });
  });
}

class CDP {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url);
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('CDP socket failed'));
      this.ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.id !== undefined) {
          const pending = this.pending.get(message.id);
          if (!pending) return;
          this.pending.delete(message.id);
          clearTimeout(pending.timer);
          if (message.error) pending.reject(new Error(`${pending.method}: ${JSON.stringify(message.error)}`));
          else pending.resolve(message.result);
        } else {
          for (const handler of this.handlers.get(message.method) || []) handler(message.params);
        }
      };
    });
  }
  on(method, handler) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(handler);
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`timeout ${method}`));
      }, 30000);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const result = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error(`eval failed: ${result.exceptionDetails.text} ${result.exceptionDetails.exception?.description || ''}`.slice(0, 600));
    }
    return result.result.value;
  }
}

export async function launch({ chromePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', width = 1440, height = 900 } = {}) {
  if (!fs.existsSync(chromePath)) throw new Error(`Chrome not found at ${chromePath}`);
  const tmpRoot = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'shiftswap-browser-'));
  const server = spawn(process.execPath, [path.join(root, 'scripts', 'serve.mjs'), '--port', '0'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let serverOut = '';
  const port = await new Promise((resolvePort, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not print its port: ${serverOut}`)), 8000);
    server.stdout.on('data', (chunk) => {
      serverOut += chunk.toString();
      const match = serverOut.match(/127\.0\.0\.1:(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolvePort(Number(match[1]));
      }
    });
    server.stderr.on('data', (chunk) => { serverOut += chunk.toString(); });
    server.on('exit', () => reject(new Error(`server exited: ${serverOut}`)));
  });
  const origin = `http://127.0.0.1:${port}`;
  const debugPort = await freePort();
  const chrome = spawn(chromePath, [
    '--headless=new', '--mute-audio', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    `--user-data-dir=${path.join(tmpRoot, 'profile')}`, `--remote-debugging-port=${debugPort}`,
    '--disable-component-update', '--disable-sync', '--disable-background-networking', '--force-color-profile=srgb', 'about:blank'
  ], { stdio: 'ignore' });
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  const errors = [];

  const close = async () => {
    try { chrome.kill('SIGTERM'); } catch { /* already gone */ }
    server.kill('SIGTERM');
    await Promise.race([exited, sleep(3000)]);
    fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };

  try {
    let wsUrl = null;
    for (let attempt = 0; attempt < 150 && !wsUrl; attempt += 1) {
      try {
        const list = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((response) => response.json());
        wsUrl = list.find((target) => target.type === 'page')?.webSocketDebuggerUrl;
      } catch { /* chrome still starting */ }
      if (!wsUrl) await sleep(200);
    }
    if (!wsUrl) throw new Error('Chrome did not expose a page target');
    const cdp = new CDP(wsUrl);
    await cdp.connect();
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error' || p.type === 'assert') errors.push(p.args.map((arg) => arg.value ?? arg.description).join(' '));
    });
    cdp.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    cdp.on('Log.entryAdded', (p) => { if (p.entry.level === 'error') errors.push(`${p.entry.source}: ${p.entry.text}`); });
    cdp.on('Network.loadingFailed', (p) => { if (!p.canceled) errors.push(`request failed: ${p.errorText}`); });
    cdp.on('Network.responseReceived', (p) => { if (p.response.status >= 400) errors.push(`HTTP ${p.response.status} ${p.response.url}`); });
    await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable', 'Log.enable'].map((method) => cdp.send(method)));

    const viewport = (w, h, mobile = false) => cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    const load = async (urlPath = '/') => {
      await cdp.send('Page.navigate', { url: `${origin}${urlPath}` });
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await cdp.eval(`Boolean(window.__shiftswap) && document.fonts.status === 'loaded'`)) break;
        await sleep(100);
      }
      await sleep(300);
    };
    const click = async (selector) => {
      const point = await cdp.eval(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        el.scrollIntoView({ block: 'center', inline: 'center' });
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const hit = document.elementFromPoint(x, y);
        return { x, y, hit: Boolean(hit && (hit === el || el.contains(hit))) };
      })()`);
      if (!point) throw new Error(`click target missing: ${selector}`);
      if (!point.hit) throw new Error(`click target covered: ${selector}`);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
      await sleep(150);
    };
    const overflow = () => cdp.eval(`(() => {
      const width = document.documentElement.clientWidth;
      const wide = [...document.querySelectorAll('body *')].filter((el) => {
        if (el.closest('svg, .print-sheet, .toast')) return false;
        for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
          if (/(auto|scroll)/.test(getComputedStyle(a).overflowX)) return false;
        }
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.right > width + 1 || r.left < -1);
      }).slice(0, 5).map((el) => el.tagName + '.' + el.className);
      return { scroll: document.documentElement.scrollWidth, width, wide };
    })()`);
    const screenshot = async (params = {}) => {
      await cdp.send('Page.captureScreenshot', { format: 'png' });
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, ...params });
      return data;
    };

    await viewport(width, height);
    return { root, origin, cdp, errors, viewport, load, click, overflow, screenshot, close };
  } catch (error) {
    await close();
    throw error;
  }
}
