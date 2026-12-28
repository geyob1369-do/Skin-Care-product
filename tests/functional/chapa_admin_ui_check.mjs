// Admin dashboard browser check for a Chapa test-mode payment.
// MOCK ONLY: the Chapa payment in this check was created against the local
// mock Chapa server (tests/functional/chapa_admin_mock_seed.mjs). The admin UI
// itself is real: real dev server, real backend, real PostgreSQL, real Chromium.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://127.0.0.1:5500';
const API = 'http://127.0.0.1:5000';
const CHROME = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright', 'chromium-1148', 'chrome-win', 'chrome.exe');
const DEBUG_PORT = 9334;
const CONTEXT_FILE = path.join(ROOT, 'test-evidence', 'chapa-ui-context.json');
const RESULTS_FILE = path.join(ROOT, 'test-evidence', 'chapa-admin-ui-results.json');
const SCREEN_DIR = path.join(ROOT, 'screenshots', 'functional-testing', 'admin');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const checks = [];
function check(name, passed, detail) {
  checks.push({ name, passed: Boolean(passed), detail: detail ?? '' });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

async function api(method, route, { token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(API + route, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

class Browser {
  constructor(ws, chrome, userDataDir) {
    this.ws = ws; this.chrome = chrome; this.userDataDir = userDataDir;
    this.nextId = 1; this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
      }
    });
  }
  static async launch() {
    if (!fs.existsSync(CHROME)) throw new Error(`Chromium not found: ${CHROME}`);
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'luma-chapa-cdp-'));
    const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${userDataDir}`, '--window-size=1440,1050', 'about:blank'], { stdio: 'ignore' });
    let target = null;
    for (let i = 0; i < 60; i += 1) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
        if (target?.webSocketDebuggerUrl) break;
      } catch { /* not ready */ }
      await sleep(250);
    }
    if (!target) { chrome.kill(); throw new Error('Chromium DevTools endpoint did not start'); }
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', () => reject(new Error('CDP connect failed')), { once: true }); });
    const browser = new Browser(ws, chrome, userDataDir);
    await browser.send('Page.enable');
    await browser.send('Runtime.enable');
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false });
    return browser;
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); });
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
      await sleep(200);
    }
    throw new Error(`Timed out after ${timeout} ms waiting for: ${label} (last: ${JSON.stringify(last)})`);
  }
  async goto(url) { await this.send('Page.navigate', { url }); await sleep(900); }
  async screenshot(fileName) {
    fs.mkdirSync(path.dirname(fileName), { recursive: true });
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(fileName, Buffer.from(res.data, 'base64'));
    return path.relative(ROOT, fileName).replace(/\\/g, '/');
  }
  async close() {
    try { this.ws.close(); } catch { /* ignore */ }
    try { this.chrome.kill(); } catch { /* ignore */ }
    try { fs.rmSync(this.userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

const fill = (browser, selector, value) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('Missing ${selector}'); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
const click = (browser, selector) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('Missing ${selector}'); el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
const TOP_MODAL = `(() => { const all = [...document.querySelectorAll('.modal-overlay')]; return all[all.length - 1] || null; })()`;

const context = JSON.parse(fs.readFileSync(CONTEXT_FILE, 'utf8'));
const browser = await Browser.launch();
try {
  await browser.goto(BASE + '/');
  await fill(browser, '#login-email', 'owner@luma.demo');
  await fill(browser, '#login-password', 'LumaDemo2026');
  await click(browser, '#login-submit');
  await browser.waitFor(`!document.querySelector('#app-shell').hidden`, { timeout: 15000, label: 'admin shell' });
  await click(browser, '.nav-link[data-route="/payments"]');
  await browser.waitFor(`Boolean(document.querySelector('#payments-results table'))`, { timeout: 15000, label: 'payments table' });
  await fill(browser, '#payments-search', context.orderReference);
  await browser.waitFor(`(() => { const r = document.querySelector('#payments-results'); return Boolean(r && r.textContent.includes('Payment #${context.paymentId}')); })()`, { timeout: 8000, label: 'Chapa payment row' });
  const rowText = await browser.eval(`(() => { const rows = [...document.querySelectorAll('#payments-results tbody tr')]; const row = rows.find((tr) => tr.textContent.includes('Payment #${context.paymentId}')); return row ? row.textContent.replace(/\\s+/g, ' ').trim() : ''; })()`);
  check('Payments list shows the Chapa payment with a CHAPA badge', /CHAPA/.test(rowText) && /Chapa hosted checkout/.test(rowText), rowText);
  const listShot = await browser.screenshot(path.join(SCREEN_DIR, 'chapa-01-payments-list-mock.png'));

  await browser.waitFor(`(() => { const rows = [...document.querySelectorAll('#payments-results tbody tr')]; const row = rows.find((tr) => tr.textContent.includes('Payment #${context.paymentId}') && tr.querySelector('[data-action="view"]')); if (!row) return false; row.querySelector('[data-action="view"]').click(); return true; })()`, { timeout: 10000, label: 'click view on Chapa payment row' });
  await browser.waitFor(`(() => { const m = ${TOP_MODAL}; return Boolean(m && m.textContent.includes('Payment #${context.paymentId}')); })()`, { timeout: 12000, label: 'payment detail modal' });
  const modalText = await browser.eval(`(${TOP_MODAL}).textContent.replace(/\\s+/g, ' ').trim()`);
  check('Detail modal has the CHAPA · TEST badge', /CHAPA · TEST/.test(modalText));
  check('Detail modal shows Chapa test-mode banner', /CHAPA \(TEST MODE\)/.test(modalText) && /Admins cannot mark it paid manually/.test(modalText));
  check('Detail modal shows provider reference and Chapa status', modalText.includes(String(context.providerReference)) && /Chapa status/.test(modalText) && /initialized|pending/i.test(modalText));
  check('Detail modal shows the Verify with Chapa button and no manual approve/reject', await browser.eval(`(() => { const m = ${TOP_MODAL}; return Boolean(m.querySelector('[data-action="verify-chapa"]')) && !m.querySelector('[data-action="approve"]') && !m.querySelector('[data-action="reject"]'); })()`));
  const detailShot = await browser.screenshot(path.join(SCREEN_DIR, 'chapa-02-payment-detail-mock.png'));

  await browser.eval(`(() => { const m = ${TOP_MODAL}; m.querySelector('[data-action="verify-chapa"]').click(); return true; })()`);
  await browser.waitFor(`(() => { const toasts = [...document.querySelectorAll('.toast__text')]; return toasts.some((t) => /still pending/i.test(t.textContent)); })()`, { timeout: 12000, label: 'verify toast (mock pending)' });
  const toastText = await browser.eval(`[...document.querySelectorAll('.toast__text')].map((t) => t.textContent).join(' | ')`);
  check('Verify with Chapa reports the mock pending result', /still pending/i.test(toastText), toastText);
  await sleep(800);
  const afterShot = await browser.screenshot(path.join(SCREEN_DIR, 'chapa-03-payment-verify-pending-mock.png'));

  const adminLogin = await api('POST', '/api/admin/auth/login', { body: { email: 'owner@luma.demo', password: 'LumaDemo2026' } });
  const adminPayment = await api('GET', `/api/admin/payments/${context.paymentId}`, { token: adminLogin.data.token });
  check('Payment stayed pending after mock verification', adminPayment.data?.payment?.status === 'pending', `API status=${adminPayment.data?.payment?.status}, providerStatus=${adminPayment.data?.payment?.providerStatus}`);
  check('Payment record is Chapa test mode', adminPayment.data?.payment?.provider === 'chapa' && adminPayment.data?.payment?.providerMode === 'test');

  fs.writeFileSync(RESULTS_FILE, JSON.stringify({ mockOnly: true, context, checks, screenshots: [listShot, detailShot, afterShot], finishedAt: new Date().toISOString() }, null, 2));
  const failed = checks.filter((c) => !c.passed).length;
  console.log(`\n${checks.length - failed}/${checks.length} checks passed. Results: ${RESULTS_FILE}`);
  process.exitCode = failed > 0 ? 1 : 0;
} catch (err) {
  const failShot = await browser.screenshot(path.join(ROOT, 'test-evidence', 'debug', 'chapa-admin-ui-failure.png')).catch(() => null);
  fs.writeFileSync(RESULTS_FILE, JSON.stringify({ mockOnly: true, context, checks, error: err.message, failureScreenshot: failShot, finishedAt: new Date().toISOString() }, null, 2));
  console.error('CHECK RUN FAILED:', err.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
