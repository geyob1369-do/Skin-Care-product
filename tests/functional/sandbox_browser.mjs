// Minimal Chrome DevTools Protocol browser helper (headless Chromium) used by
// the sandbox test scripts. Uses Node built-in WebSocket/fetch.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const CHROME = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium_headless_shell-1148', 'chrome-win', 'headless_shell.exe');

export class Browser {
  constructor(ws, chrome, userDataDir, debugPort) {
    this.ws = ws; this.chrome = chrome; this.userDataDir = userDataDir; this.debugPort = debugPort;
    this.nextId = 1; this.pending = new Map(); this.listeners = new Map(); this.console = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        if (msg.method === 'Runtime.consoleAPICalled') {
          this.console.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
        }
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    });
  }

  static async launch({ port = 9222, width = 1440, height = 1050 } = {}) {
    if (!fs.existsSync(CHROME)) throw new Error(`Chromium not found: ${CHROME}`);
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'luma-sandbox-cdp-'));
    const chrome = spawn(CHROME, [
      '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--hide-scrollbars', `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`, `--window-size=${width},${height}`, 'about:blank',
    ], { stdio: 'ignore' });
    let target = null;
    for (let i = 0; i < 80; i += 1) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
        if (target?.webSocketDebuggerUrl) break;
      } catch { /* not ready */ }
      await sleep(250);
    }
    if (!target) { chrome.kill(); throw new Error('Chromium DevTools endpoint did not start'); }
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('CDP connect failed')), { once: true });
    });
    const browser = new Browser(ws, chrome, userDataDir, port);
    await browser.send('Page.enable');
    await browser.send('Runtime.enable');
    await browser.send('Network.enable');
    await browser.send('Network.setUserAgentOverride', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      acceptLanguage: 'en-US,en;q=0.9',
      platform: 'Win32',
    });
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    return browser;
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(`Page JS error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
    return res.result.value;
  }

  async waitFor(expression, { timeout = 15000, label = expression } = {}) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
      try { const value = await this.eval(expression); if (value) return value; last = value; } catch (error) { last = error.message; }
      await sleep(250);
    }
    throw new Error(`Timed out after ${timeout} ms waiting for: ${label} (last: ${JSON.stringify(last)})`);
  }

  async goto(url, waitMs = 1500) {
    this.console = [];
    await this.send('Page.navigate', { url });
    await sleep(waitMs);
  }

  async screenshot(fileName) {
    fs.mkdirSync(path.dirname(fileName), { recursive: true });
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(fileName, Buffer.from(res.data, 'base64'));
    return path.relative(process.cwd(), fileName).replace(/\\/g, '/');
  }

  async clickAt(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }

  async typeText(text) {
    await this.send('Input.insertText', { text });
  }

  async close() {
    try { this.ws.close(); } catch { /* ignore */ }
    try { this.chrome.kill(); } catch { /* ignore */ }
    await sleep(500);
    try { fs.rmSync(this.userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

export { sleep };
