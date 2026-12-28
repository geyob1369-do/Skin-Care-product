// Functional browser tests for the Luma Skin Care admin dashboard.
// Drives real headless Chromium (Playwright's bundled Chromium build) through
// the raw Chrome DevTools Protocol using Node's built-in WebSocket and fetch.
//
// Run after the Android phase 1 tests (it uses the test customer and orders
// from test-evidence/android-context.json):
//   node tests/functional/admin_ui_test.mjs
//
// Requirements: backend on http://127.0.0.1:5000 and admin dev server on
// http://127.0.0.1:5500 (cd frontend/admin && node dev-server.js).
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
const DEBUG_PORT = 9333;
const ADMIN_EMAIL = 'owner@luma.demo';
const ADMIN_PASSWORD = 'LumaDemo2026';
const SCREEN_DIR = path.join(ROOT, 'screenshots', 'functional-testing', 'admin');
const EVIDENCE_DIR = path.join(ROOT, 'test-evidence');
const DEBUG_DIR = path.join(EVIDENCE_DIR, 'debug');
const CONTEXT_FILE = path.join(EVIDENCE_DIR, 'android-context.json');
const RESULTS_FILE = path.join(EVIDENCE_DIR, 'admin-ui-results.json');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];

function log(message) {
  console.log(message);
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

async function adminLogin() {
  const res = await api('POST', '/api/admin/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } });
  if (res.status !== 200 || !res.data?.token) throw new Error(`Admin API login failed: ${res.status} ${JSON.stringify(res.data)}`);
  return res.data.token;
}

class Browser {
  constructor(ws, chrome, userDataDir) {
    this.ws = ws;
    this.chrome = chrome;
    this.userDataDir = userDataDir;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    });
  }

  static async launch() {
    if (!fs.existsSync(CHROME)) throw new Error(`Chromium not found: ${CHROME}`);
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'luma-admin-cdp-'));
    const chrome = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--hide-scrollbars', `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${userDataDir}`, '--window-size=1440,1050', 'about:blank',
    ], { stdio: 'ignore' });
    let target = null;
    for (let i = 0; i < 60; i += 1) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
        if (target?.webSocketDebuggerUrl) break;
      } catch { /* not ready yet */ }
      await sleep(250);
    }
    if (!target) {
      chrome.kill();
      throw new Error('Chromium DevTools endpoint did not start');
    }
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', () => reject(new Error('CDP WebSocket connect failed')), { once: true });
    });
    const browser = new Browser(ws, chrome, userDataDir);
    await browser.send('Page.enable');
    await browser.send('Runtime.enable');
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false });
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
    if (res.exceptionDetails) {
      throw new Error(`Page JS error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
    }
    return res.result.value;
  }

  async waitFor(expression, { timeout = 15000, label = expression } = {}) {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
      try {
        const value = await this.eval(expression);
        if (value) return value;
        last = value;
      } catch (error) {
        last = error.message;
      }
      await sleep(200);
    }
    throw new Error(`Timed out after ${timeout} ms waiting for: ${label} (last: ${JSON.stringify(last)})`);
  }

  async goto(url) {
    await this.send('Page.navigate', { url });
    await sleep(900);
  }

  async screenshot(fileName) {
    fs.mkdirSync(path.dirname(fileName), { recursive: true });
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(fileName, Buffer.from(res.data, 'base64'));
    return path.relative(ROOT, fileName).replace(/\\/g, '/');
  }

  async close() {
    try { this.ws.close(); } catch { /* ignore */ }
    try { this.chrome.kill(); } catch { /* ignore */ }
    await sleep(500);
    try { fs.rmSync(this.userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

let browser = null;
let token = null;
let context = null;
let suffix = '';

const shot = (name) => browser.screenshot(path.join(SCREEN_DIR, name));

const js = (expr) => browser.eval(expr);

async function click(selector) {
  await js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('Missing element: ${selector.replace(/'/g, "\\'")}'); el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
}

async function fill(selector, value) {
  return js(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('Missing field: ' + ${JSON.stringify(selector)});
    el.focus();
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  })()`);
}

async function selectOption(selector, value) {
  return js(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) throw new Error('Missing select: ' + ${JSON.stringify(selector)});
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  })()`);
}

const TOP_MODAL = `(() => { const all = [...document.querySelectorAll('.modal-overlay')]; return all[all.length - 1] || null; })()`;

async function waitModalText(text, timeout = 12000) {
  await browser.waitFor(`(() => { const m = ${TOP_MODAL}; return Boolean(m && m.textContent.includes(${JSON.stringify(text)})); })()`, { timeout, label: `modal text ${JSON.stringify(text)}` });
}

async function clickConfirm() {
  await browser.waitFor(`(() => { const m = ${TOP_MODAL}; return Boolean(m && m.querySelector('[data-confirm]')); })()`, { label: 'confirm dialog' });
  await js(`(() => { const m = ${TOP_MODAL}; m.querySelector('[data-confirm]').click(); return true; })()`);
}

async function clickTopModal(selector) {
  return js(`(() => { const m = ${TOP_MODAL}; if (!m) throw new Error('No modal open'); const el = m.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('Missing modal element: ' + ${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
}

async function closeModals() {
  for (let i = 0; i < 4; i += 1) {
    const closed = await js(`(() => {
      const all = [...document.querySelectorAll('.modal-overlay')];
      const top = all[all.length - 1];
      if (!top) return false;
      const btn = top.querySelector('[data-modal-close]') || top.querySelector('[data-action="close"]') || top.querySelector('[data-details-close]');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    if (!closed) break;
    await sleep(400);
  }
}

async function clickRowAction(rowText, action) {
  return js(`(() => {
    const rows = [...document.querySelectorAll('tr')];
    const row = rows.find((tr) => tr.textContent.includes(${JSON.stringify(rowText)}) && tr.querySelector('[data-action="${action}"]'));
    if (!row) throw new Error('Row not found for ' + ${JSON.stringify(rowText)} + ' action ' + ${JSON.stringify(action)});
    const btn = row.querySelector('[data-action="${action}"]');
    btn.scrollIntoView({ block: 'center' });
    btn.click();
    return true;
  })()`);
}

async function waitToastOr(expression) {
  await browser.waitFor(expression, { label: String(expression).slice(0, 100) });
}

async function record(id, component, feature, title, steps, expected, fn) {
  const started = Date.now();
  try {
    const actual = await fn();
    results.push({
      id, component, feature, title,
      preconditions: 'Admin dev server on http://127.0.0.1:5500 proxying to backend http://127.0.0.1:5000; headless Chromium 1148 (1440x1050); admin owner@luma.demo; test data from Android phase 1.',
      steps, expected, status: 'PASS', actual: String(actual || 'As expected'),
      screenshots: Array.isArray(actual) ? [] : [],
      durationMs: Date.now() - started,
    });
    log(`PASS ${id} ${title}`);
  } catch (error) {
    let failureShot = null;
    try {
      failureShot = await browser.screenshot(path.join(DEBUG_DIR, `${id}-failure.png`));
    } catch { /* ignore */ }
    results.push({
      id, component, feature, title,
      preconditions: 'Admin dev server on http://127.0.0.1:5500; headless Chromium; admin owner@luma.demo.',
      steps, expected, status: 'FAIL',
      actual: `${error.name}: ${error.message}`.slice(0, 900),
      screenshots: failureShot ? [failureShot] : [],
      durationMs: Date.now() - started,
    });
    log(`FAIL ${id} ${title}\n      ${error.name}: ${error.message}`);
    try {
      await closeModals();
    } catch { /* ignore */ }
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function fetchProduct() {
  const res = await api('GET', `/api/products/${context.productId}`);
  assert(res.status === 200, 'could not read test product');
  return res.data.product;
}

async function fetchAdminOrder(orderId) {
  const res = await api('GET', `/api/admin/orders/${orderId}`, { token });
  assert(res.status === 200, `could not read order ${orderId}: ${res.status}`);
  return res.data.order;
}

async function fetchAdminPayment(paymentId) {
  const res = await api('GET', `/api/admin/payments/${paymentId}`, { token });
  assert(res.status === 200, `could not read payment ${paymentId}: ${res.status}`);
  return res.data.payment;
}

async function main() {
  fs.mkdirSync(SCREEN_DIR, { recursive: true });
  fs.mkdirSync(DEBUG_DIR, { recursive: true });
  if (!fs.existsSync(CONTEXT_FILE)) {
    console.error('Missing test-evidence/android-context.json. Run the Android phase 1 tests first.');
    process.exit(2);
  }
  context = JSON.parse(fs.readFileSync(CONTEXT_FILE, 'utf8'));
  suffix = context.suffix;
  token = await adminLogin();
  browser = await Browser.launch();
  const uiCategory = `FT UI Cat ${suffix}`;
  const uiBank = `FT Bank UI ${suffix}`;

  // ------------------------------------------------------------------ WEB-01
  await record('WEB-01', 'Admin dashboard', 'Authentication', 'Unauthenticated access redirects to login', 'Open http://127.0.0.1:5500/#/orders in a fresh browser profile.', 'App shell is hidden and the login form is shown.', async () => {
    await browser.goto(`${BASE}/#/orders`);
    await browser.waitFor(`Boolean(document.querySelector('#login-email')) && !document.querySelector('#login-view').hidden && document.querySelector('#app-shell').hidden`, { label: 'login form visible' });
    const hash = await js('window.location.hash');
    assert(hash.startsWith('#/login'), `expected login hash, got ${hash}`);
    return `Fresh visit to #/orders redirected to ${hash}; login form shown, app shell hidden.`.replace('{hash}', hash) + ` Screenshot: ${await shot('01-login.png')}`;
  });

  // ------------------------------------------------------------------ WEB-02
  await record('WEB-02', 'Admin dashboard', 'Authentication', 'Invalid credentials are rejected', 'Enter owner@luma.demo with password WrongPass1 and submit.', 'Login stays on screen and an "Invalid email or password." alert is shown.', async () => {
    await fill('#login-email', ADMIN_EMAIL);
    await fill('#login-password', 'WrongPass1');
    await click('#login-submit');
    await browser.waitFor(`(() => { const a = document.querySelector('#login-form .form-alert'); return Boolean(a && !a.hidden && /invalid/i.test(a.textContent)); })()`, { label: 'login error alert' });
    const alert = await js(`document.querySelector('#login-form .form-alert').textContent.trim()`);
    const shellHidden = await js(`document.querySelector('#app-shell').hidden`);
    assert(shellHidden, 'app shell opened after invalid login');
    await shot('02-invalid-login.png');
    return `Error alert shown: "${alert}"`;
  });

  // ------------------------------------------------------------------ WEB-03
  await record('WEB-03', 'Admin dashboard', 'Authentication', 'Valid admin login opens the dashboard', 'Enter owner@luma.demo / LumaDemo2026 and submit.', 'Dashboard shell opens on Overview with KPI cards and recent orders/payments from the API.', async () => {
    await fill('#login-password', ADMIN_PASSWORD);
    await click('#login-submit');
    await browser.waitFor(`!document.querySelector('#app-shell').hidden && !document.querySelector('#login-view').hidden === false`, { timeout: 15000, label: 'dashboard shell visible' });
    await browser.waitFor(`(() => { const c = document.querySelector('#dashboard-content'); return Boolean(c && c.textContent.includes('Verified revenue') && c.textContent.includes('Recent orders')); })()`, { timeout: 15000, label: 'dashboard content loaded' });
    const title = await js('document.querySelector("#page-title").textContent.trim()');
    assert(title === 'Overview', `page title is ${title}`);
    await shot('03-dashboard.png');
    return `Signed in; Overview dashboard loaded with KPI cards ("Verified revenue", "Recent orders").`;
  });

  // ------------------------------------------------------------------ WEB-04
  await record('WEB-04', 'Admin dashboard', 'Dashboard', 'Dashboard KPIs match the backend summary', 'Read /api/admin/dashboard/summary and compare the displayed total orders KPI; click Refresh.', 'Displayed KPI numbers equal API summary values and refresh reloads them.', async () => {
    const summaryRes = await api('GET', '/api/admin/dashboard/summary', { token });
    assert(summaryRes.status === 200, 'summary API failed');
    const summary = summaryRes.data.summary || summaryRes.data;
    const totalOrders = summary.totalOrders;
    const content = await js(`document.querySelector('#dashboard-content').textContent`);
    assert(content.includes(String(totalOrders)), `dashboard does not show totalOrders ${totalOrders}`);
    assert(content.includes(String(summary.paymentsAwaitingReview ?? 0)), 'dashboard does not show awaiting review count');
    await click('#dashboard-refresh');
    await browser.waitFor(`document.querySelector('#dashboard-refresh') && !document.querySelector('#dashboard-refresh').disabled`, { label: 'refresh finished' });
    await sleep(600);
    const updated = await js(`document.querySelector('#dashboard-updated')?.textContent || ''`);
    return `API totalOrders=${totalOrders}, awaiting review=${summary.paymentsAwaitingReview ?? 0}; both shown in dashboard KPIs; refresh completed (${updated.trim().slice(0, 80) || 'refreshed'}).`;
  });

  // ------------------------------------------------------------------ WEB-05
  await record('WEB-05', 'Admin dashboard', 'Products', 'Search products, inspect details and toggle availability', 'Open Products, search the FT test product, open Edit, then Deactivate and Activate it with confirmation.', 'Search returns the test product; edit form shows its data; availability toggles off and back on and persists in the API.', async () => {
    await click('.nav-link[data-route="/products"]');
    await browser.waitFor(`Boolean(document.querySelector('#products-results table'))`, { timeout: 15000, label: 'products table' });
    const allText = await js(`document.querySelector('#products-results').textContent`);
    assert(allText.includes('Gentle Oat Cleanser'), 'existing product not listed');
    await fill('#product-search', context.productName);
    await browser.waitFor(`(() => { const t = document.querySelector('#products-results'); return t && t.textContent.includes(${JSON.stringify(context.productName)}) && !t.textContent.includes('Gentle Oat Cleanser'); })()`, { timeout: 8000, label: 'filtered product result' });
    await shot('04-products-search.png');
    await clickRowAction(context.productName, 'edit');
    await waitModalText('Edit product');
    const nameValue = await js(`document.querySelector('#product-name').value`);
    const priceValue = await js(`document.querySelector('#product-price').value`);
    assert(nameValue === context.productName, `edit form name mismatch: ${nameValue}`);
    assert(priceValue === '120.00' || priceValue === '120', `edit form price mismatch: ${priceValue}`);
    await clickTopModal('[data-cancel]');
    await sleep(500);
    // Deactivate
    await clickRowAction(context.productName, 'toggle');
    await clickConfirm();
    await browser.waitFor(`(async () => (await (await fetch('/api/products/${context.productId}')).json()).product.isAvailable === false)()`, { timeout: 8000, label: 'product deactivated in API' }).catch(async () => {
      // fetch('/api/...') from the browser goes to the dev server proxy (port 5500), which is fine too.
      throw new Error('product was not deactivated in API');
    });
    await sleep(800);
    // Activate again
    await browser.waitFor(`Boolean(document.querySelector('#products-results').textContent.includes(${JSON.stringify(context.productName)}))`, { timeout: 8000, label: 'product row after deactivate' });
    await clickRowAction(context.productName, 'toggle');
    await clickConfirm();
    const start = Date.now();
    while (Date.now() - start < 8000) {
      const product = await fetchProduct();
      if (product.isAvailable === true) break;
      await sleep(300);
    }
    const product = await fetchProduct();
    assert(product.isAvailable === true, 'product was not reactivated');
    return `Products list showed real catalog; search filtered to "${context.productName}"; Edit form showed name and price 120.00; Deactivate then Activate persisted in API (isAvailable true). Screenshot: 04-products-search.png`;
  });

  // ------------------------------------------------------------------ WEB-06
  await record('WEB-06', 'Admin dashboard', 'Categories', 'Create, duplicate-check, search and delete a category', `Create category "${uiCategory}", retry with lowercase name (duplicate must be rejected), then delete it.`, 'Category is created; case-variant duplicate returns a 409 error shown in the form; delete removes it after confirmation.', async () => {
    await click('.nav-link[data-route="/categories"]');
    await browser.waitFor(`(() => { const c = document.querySelector('#categories-content'); return Boolean(c && c.textContent.includes('Facial Care')); })()`, { timeout: 15000, label: 'categories list' });
    await click('#add-category');
    await waitModalText('Add category');
    await fill('#category-name', uiCategory);
    await fill('#category-description', 'Functional UI category (temporary).');
    await clickTopModal('[data-submit]');
    await browser.waitFor(`(() => { const c = document.querySelector('#categories-content'); return Boolean(c && c.textContent.includes(${JSON.stringify(uiCategory)})); })()`, { timeout: 10000, label: 'new category listed' });
    // Duplicate with different letter case
    await click('#add-category');
    await waitModalText('Add category');
    await fill('#category-name', uiCategory.toLowerCase());
    await clickTopModal('[data-submit]');
    await browser.waitFor(`(() => { const m = ${TOP_MODAL}; if (!m) return false; const err = m.querySelector('.field__error'); const alert = m.querySelector('.form-alert'); const text = ((err && err.textContent) || '') + ' ' + ((alert && !alert.hidden && alert.textContent) || ''); return /already exists/i.test(text); })()`, { timeout: 8000, label: 'duplicate category error' });
    const dupError = await js(`(() => { const m = ${TOP_MODAL}; const err = m.querySelector('.field__error'); const alert = m.querySelector('.form-alert'); return (((err && err.textContent) || '') + ' ' + ((alert && !alert.hidden && alert.textContent) || '')).trim(); })()`);
    await shot('05-category-duplicate-error.png');
    await clickTopModal('[data-cancel]');
    await sleep(400);
    // Search and delete
    await fill('#category-search', 'FT UI Cat');
    await sleep(500);
    await browser.waitFor(`document.querySelector('#categories-content').textContent.includes(${JSON.stringify(uiCategory)})`, { timeout: 6000, label: 'search shows category' });
    await clickRowAction(uiCategory, 'delete');
    await clickConfirm();
    const start = Date.now();
    while (Date.now() - start < 8000) {
      const res = await api('GET', '/api/admin/categories?limit=100', { token });
      const still = (res.data?.categories || []).some((c) => c.name === uiCategory);
      if (!still) break;
      await sleep(300);
    }
    const res = await api('GET', '/api/admin/categories?limit=100', { token });
    assert(!(res.data?.categories || []).some((c) => c.name === uiCategory), 'category still exists after delete');
    await click('#categories-content [data-action="clear-search"]').catch(() => {});
    await shot('06-categories.png');
    return `Created "${uiCategory}"; lowercase duplicate was rejected with: "${dupError}"; delete confirmation removed it (API confirms absence).`;
  });

  // ------------------------------------------------------------------ WEB-07
  let stockBeforeAdjust = null;
  await record('WEB-07', 'Admin dashboard', 'Inventory', 'Inventory page shows stock and records adjustments', 'Open Inventory, find the FT test product, adjust stock +2, check history, then restore the original stock.', 'Stock updates in the API and UI, history shows the adjustments, and stock is restored to its original value.', async () => {
    const productBefore = await fetchProduct();
    stockBeforeAdjust = productBefore.stockQuantity;
    await click('.nav-link[data-route="/inventory"]');
    await browser.waitFor(`(() => { const r = document.querySelector('#inventory-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(context.productName)})); })()`, { timeout: 15000, label: 'inventory row' });
    await clickRowAction(context.productName, 'adjust');
    await waitModalText('Adjust stock');
    await fill('#inventory-quantity', String(stockBeforeAdjust + 2));
    await fill('#inventory-reason', 'FT UI stock adjustment test');
    await shot('07-inventory-adjust.png');
    await clickTopModal('[data-submit]');
    const start = Date.now();
    let updated = null;
    while (Date.now() - start < 8000) {
      updated = await fetchProduct();
      if (updated.stockQuantity === stockBeforeAdjust + 2) break;
      await sleep(300);
    }
    assert(updated.stockQuantity === stockBeforeAdjust + 2, `stock did not increase: ${updated.stockQuantity}`);
    await sleep(700);
    await clickRowAction(context.productName, 'history');
    await waitModalText('FT UI stock adjustment test');
    const historyShot = await shot('08-inventory-history.png');
    await closeModals();
    await sleep(300);
    // Restore original stock
    await clickRowAction(context.productName, 'adjust');
    await waitModalText('Adjust stock');
    await fill('#inventory-quantity', String(stockBeforeAdjust));
    await fill('#inventory-reason', 'FT UI restore original stock');
    await clickTopModal('[data-submit]');
    const start2 = Date.now();
    let restored = null;
    while (Date.now() - start2 < 8000) {
      restored = await fetchProduct();
      if (restored.stockQuantity === stockBeforeAdjust) break;
      await sleep(300);
    }
    assert(restored.stockQuantity === stockBeforeAdjust, `stock not restored: ${restored.stockQuantity}`);
    return `Stock ${stockBeforeAdjust} → ${stockBeforeAdjust + 2} via UI adjustment ("FT UI stock adjustment test"), history modal listed the adjustment, then restored to ${stockBeforeAdjust}. Screenshot: ${historyShot}`;
  });

  // ------------------------------------------------------------------ WEB-08
  await record('WEB-08', 'Admin dashboard', 'Orders', 'Order search, detail view and status filter', 'Open Orders, search the simulated-paid order reference, open its detail, then filter by status cancelled and search a non-existent reference.', 'Order detail shows customer, item, total and Paid status; cancelled filter lists the cancelled order; unknown search shows an empty state.', async () => {
    await click('.nav-link[data-route="/orders"]');
    await browser.waitFor(`Boolean(document.querySelector('#orders-results table'))`, { timeout: 15000, label: 'orders table' });
    await fill('#orders-search', context.orders.simRef);
    await browser.waitFor(`(() => { const r = document.querySelector('#orders-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(context.orders.simRef)}) && r.textContent.includes('FT Android Updated')); })()`, { timeout: 8000, label: 'filtered order row' });
    await shot('09-orders-search.png');
    await clickRowAction(context.orders.simRef, 'view');
    await waitModalText(context.orders.simRef);
    const detailText = await js(`${TOP_MODAL}.textContent`);
    assert(detailText.includes(context.productName), 'order detail missing product item');
    assert(/220[.,]00/.test(detailText), 'order detail missing total 220.00');
    assert(detailText.includes('Paid'), 'order detail missing Paid status');
    assert(detailText.includes('FT Android Updated'), 'order detail missing customer');
    await closeModals();
    // status filter: cancelled
    await fill('#orders-search', '');
    await selectOption('#orders-status-filter', 'cancelled');
    await browser.waitFor(`(() => { const r = document.querySelector('#orders-results'); if (!r || !r.textContent.includes(${JSON.stringify(context.orders.firstRef)})) return false; const rows = [...r.querySelectorAll('tbody tr')]; return rows.length > 0 && rows.every((tr) => tr.textContent.includes('Cancelled')); })()`, { timeout: 8000, label: 'cancelled orders filter' });
    const cancelledRows = await js(`document.querySelectorAll('#orders-results tbody tr').length`);
    await shot('10-orders-filter-cancelled.png');
    // unknown search
    await selectOption('#orders-status-filter', '');
    await fill('#orders-search', 'ZZ-NO-SUCH-ORDER-999');
    await browser.waitFor(`(() => { const r = document.querySelector('#orders-results'); return Boolean(r && !r.querySelector('table') && r.textContent.trim().length > 0 && /no|empty|nothing|found/i.test(r.textContent)); })()`, { timeout: 8000, label: 'empty search state' });
    const emptyText = (await js(`document.querySelector('#orders-results').textContent`)).replace(/\s+/g, ' ').trim().slice(0, 120);
    await fill('#orders-search', '');
    await sleep(600);
    return `Order ${context.orders.simRef} detail showed item, total 220.00, Paid and customer; cancelled filter showed ${cancelledRows} cancelled row(s) including ${context.orders.firstRef}; unknown reference showed empty state ("${emptyText}").`;
  });

  // ------------------------------------------------------------------ WEB-09
  await record('WEB-09', 'Admin dashboard', 'Payments', 'Review receipt and approve a bank transfer payment', 'Open Payments, search the bank-transfer order, open the payment, click View receipt, then Approve with confirmation.', 'Receipt image loads from the private endpoint; approval confirms the order and marks the payment Paid without deducting stock again.', async () => {
    const stockBefore = (await fetchProduct()).stockQuantity;
    await click('.nav-link[data-route="/payments"]');
    await browser.waitFor(`Boolean(document.querySelector('#payments-results table'))`, { timeout: 15000, label: 'payments table' });
    await fill('#payments-status-filter', 'under_review');
    await fill('#payments-method-filter', 'bank_transfer');
    await sleep(700);
    await fill('#payments-search', context.orders.bank1Ref);
    await browser.waitFor(`(() => { const r = document.querySelector('#payments-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(context.orders.bank1Ref)}) && r.textContent.includes('Payment #${context.payments.bank1}')); })()`, { timeout: 8000, label: 'bank payment row' });
    const allUnderReview = await js(`[...document.querySelectorAll('#payments-results tbody tr')].every((tr) => /under.?review|submitted/i.test(tr.textContent) && /bank transfer/i.test(tr.textContent))`);
    assert(allUnderReview, 'status/method filter returned non-matching rows');
    await shot('11-payments-filtered.png');
    await clickRowAction(context.orders.bank1Ref, 'view');
    await waitModalText(`Payment #${context.payments.bank1}`);
    await waitModalText('FT Android Updated');
    const beforeText = await js(`${TOP_MODAL}.textContent`);
    assert(/220[.,]00/.test(beforeText), 'payment modal missing amount 220.00');
    assert(/under review|submitted/i.test(beforeText), 'payment modal missing Under review status');
    // Load private receipt image through the admin session
    await clickTopModal('[data-action="receipt"]');
    await browser.waitFor(`(() => { const img = document.querySelector('.modal img.receipt-image'); return Boolean(img && img.complete && img.naturalWidth > 0); })()`, { timeout: 12000, label: 'receipt image loaded' });
    const imgInfo = await js(`(() => { const img = document.querySelector('.modal img.receipt-image'); return { width: img.naturalWidth, height: img.naturalHeight, alt: img.alt }; })()`);
    const receiptShot = await shot('12-payment-receipt.png');
    // Approve
    await clickTopModal('[data-action="approve"]');
    await clickConfirm();
    let payment = null;
    const start = Date.now();
    while (Date.now() - start < 10000) {
      payment = await fetchAdminPayment(context.payments.bank1);
      if (payment.status === 'paid') break;
      await sleep(300);
    }
    assert(payment.status === 'paid', `payment not paid: ${payment.status}`);
    const order = await fetchAdminOrder(context.orders.bank1);
    assert(order.status === 'confirmed', `order not confirmed: ${order.status}`);
    const stockAfter = (await fetchProduct()).stockQuantity;
    assert(stockAfter === stockBefore, `stock changed on approval: ${stockBefore} -> ${stockAfter}`);
    await browser.waitFor(`(() => { const m = ${TOP_MODAL}; return Boolean(m && m.textContent.includes('Paid') && !m.querySelector('[data-action="approve"]')); })()`, { timeout: 10000, label: 'payment modal shows Paid' });
    await shot('13-payment-approved.png');
    await closeModals();
    await fill('#payments-search', '');
    await fill('#payments-status-filter', '');
    await fill('#payments-method-filter', '');
    await sleep(400);
    return `Receipt image loaded (${imgInfo.width}x${imgInfo.height}px); approval marked payment #${context.payments.bank1} paid, order ${context.orders.bank1Ref} confirmed, stock unchanged at ${stockAfter}. Screenshots: ${receiptShot}, 13-payment-approved.png`;
  });

  // ------------------------------------------------------------------ WEB-10
  await record('WEB-10', 'Admin dashboard', 'Payments', 'Reject a bank transfer payment with a reason', 'Open the second bank transfer payment, click Reject payment, enter a reason and submit.', 'Payment becomes rejected with the reason; order stays pending and stock is unchanged.', async () => {
    const stockBefore = (await fetchProduct()).stockQuantity;
    const reason = 'FT UI: receipt amount does not match the order total.';
    await fill('#payments-search', context.orders.bank2Ref);
    await browser.waitFor(`(() => { const r = document.querySelector('#payments-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(context.orders.bank2Ref)}) && r.textContent.includes('Payment #${context.payments.bank2}')); })()`, { timeout: 8000, label: 'second bank payment row' });
    await clickRowAction(context.orders.bank2Ref, 'view');
    await waitModalText(`Payment #${context.payments.bank2}`);
    await clickTopModal('[data-action="reject"]');
    await waitModalText('Reject payment');
    // Submitting an empty reason must be blocked
    await clickTopModal('[data-submit]');
    await browser.waitFor(`(() => { const m = ${TOP_MODAL}; const err = m.querySelector('.field__error'); return Boolean(err && err.textContent.length > 0); })()`, { timeout: 5000, label: 'empty reject reason validation' });
    const emptyErr = await js(`${TOP_MODAL}.querySelector('.field__error').textContent.trim()`);
    await fill('#payment-reject-reason', reason);
    await clickTopModal('[data-submit]');
    let payment = null;
    const start = Date.now();
    while (Date.now() - start < 10000) {
      payment = await fetchAdminPayment(context.payments.bank2);
      if (payment.status === 'rejected') break;
      await sleep(300);
    }
    assert(payment.status === 'rejected', `payment not rejected: ${payment.status}`);
    assert(payment.rejectionReason === reason, `reason mismatch: ${payment.rejectionReason}`);
    const order = await fetchAdminOrder(context.orders.bank2);
    assert(order.status === 'pending', `order should stay pending after rejection, got ${order.status}`);
    const stockAfter = (await fetchProduct()).stockQuantity;
    assert(stockAfter === stockBefore, 'stock changed after rejection');
    await waitModalText('Rejected');
    const modalText = await js(`${TOP_MODAL}.textContent`);
    assert(modalText.includes(reason), 'rejection reason not shown in modal');
    await waitModalText('Payment status');
    await shot('14-payment-rejected.png');
    await closeModals();
    await fill('#payments-search', '');
    await sleep(400);
    return `Empty reason blocked ("${emptyErr}"); rejection saved with reason; API payment #${context.payments.bank2} rejected, order ${context.orders.bank2Ref} stayed pending, stock ${stockAfter} unchanged.`;
  });

  // ------------------------------------------------------------------ WEB-11
  await record('WEB-11', 'Admin dashboard', 'Orders / Delivery', 'Advance an order through all delivery statuses', 'Open the approved order and set Processing, Ready for delivery, Out for delivery and Delivered, confirming each dialog.', 'Each valid transition succeeds in order and is recorded in history; after Delivered no further status button is offered.', async () => {
    await click('.nav-link[data-route="/orders"]');
    await browser.waitFor(`Boolean(document.querySelector('#orders-results table'))`, { timeout: 15000, label: 'orders table' });
    await fill('#orders-search', context.orders.bank1Ref);
    await browser.waitFor(`(() => { const r = document.querySelector('#orders-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(context.orders.bank1Ref)})); })()`, { timeout: 8000, label: 'bank1 order row' });
    await clickRowAction(context.orders.bank1Ref, 'view');
    await waitModalText(context.orders.bank1Ref);
    const transitions = [
      ['processing', 'Processing'],
      ['ready_for_delivery', 'Ready for delivery'],
      ['out_for_delivery', 'Out for delivery'],
      ['delivered', 'Delivered'],
    ];
    for (const [status, label] of transitions) {
      await browser.waitFor(`(() => { const m = ${TOP_MODAL}; return Boolean(m && m.querySelector('[data-action="status"][data-status="${status}"]')); })()`, { timeout: 8000, label: `status button ${status}` });
      await clickTopModal(`[data-action="status"][data-status="${status}"]`);
      await clickConfirm();
      let order = null;
      const start = Date.now();
      while (Date.now() - start < 10000) {
        order = await fetchAdminOrder(context.orders.bank1);
        if (order.status === status) break;
        await sleep(300);
      }
      assert(order.status === status, `transition to ${status} failed (status ${order.status})`);
      await browser.waitFor(`(() => { const m = ${TOP_MODAL}; return Boolean(m && !m.querySelector('[data-action="status"][data-status="${status}"]')); })()`, { timeout: 8000, label: `modal refreshed after ${status}` });
      await sleep(300);
      if (status === 'delivered') {
        await waitModalText('No status changes available.');
        const text = await js(`${TOP_MODAL}.textContent`);
        for (const expectedText of ['Manual bank transfer approved.', 'Processing', 'Ready for delivery', 'Out for delivery', 'Delivered']) {
          assert(text.includes(expectedText), `status history missing "${expectedText}"`);
        }
        await shot('15-order-delivered.png');
      }
    }
    await closeModals();
    await fill('#orders-search', '');
    return `Order ${context.orders.bank1Ref} moved Processing → Ready for delivery → Out for delivery → Delivered; modal then showed "No status changes available." and history included the approval and all delivery steps. Screenshot: 15-order-delivered.png`;
  });

  // ------------------------------------------------------------------ WEB-12
  await record('WEB-12', 'Admin dashboard', 'Orders / Inventory', 'Cancel an unpaid order and restore stock', 'Open the pending order with the rejected payment, click Cancel order and confirm.', 'Order becomes cancelled, reserved stock increases by one, and no further status buttons remain.', async () => {
    const before = await fetchProduct();
    await fill('#orders-search', context.orders.bank2Ref);
    await browser.waitFor(`(() => { const r = document.querySelector('#orders-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(context.orders.bank2Ref)})); })()`, { timeout: 8000, label: 'bank2 order row' });
    await clickRowAction(context.orders.bank2Ref, 'view');
    await waitModalText(context.orders.bank2Ref);
    await clickTopModal('[data-action="status"][data-status="cancelled"]');
    await clickConfirm();
    let order = null;
    const start = Date.now();
    while (Date.now() - start < 10000) {
      order = await fetchAdminOrder(context.orders.bank2);
      if (order.status === 'cancelled') break;
      await sleep(300);
    }
    assert(order.status === 'cancelled', `order not cancelled: ${order.status}`);
    let after = null;
    const start2 = Date.now();
    while (Date.now() - start2 < 8000) {
      after = await fetchProduct();
      if (after.stockQuantity === before.stockQuantity + 1) break;
      await sleep(300);
    }
    assert(after.stockQuantity === before.stockQuantity + 1, `stock not restored: ${before.stockQuantity} -> ${after.stockQuantity}`);
    await browser.waitFor(`(() => { const m = ${TOP_MODAL}; return Boolean(m && m.textContent.includes('Cancelled') && m.textContent.includes('No status changes available.')); })()`, { timeout: 10000, label: 'cancelled order modal' });
    await shot('16-order-cancelled-admin.png');
    await closeModals();
    await fill('#orders-search', '');
    return `Order ${context.orders.bank2Ref} cancelled; product stock restored ${before.stockQuantity} → ${after.stockQuantity}; modal shows Cancelled with no further status actions.`;
  });

  // ------------------------------------------------------------------ WEB-13
  await record('WEB-13', 'Admin dashboard', 'Customers', 'Customer search and detail view', 'Open Customers, search "FT Android", open the customer detail.', 'Detail shows contact details, saved default address and the test orders.', async () => {
    await click('.nav-link[data-route="/customers"]');
    await browser.waitFor(`Boolean(document.querySelector('#customers-search'))`, { timeout: 10000, label: 'customers page' });
    await fill('#customers-search', 'FT Android');
    await browser.waitFor(`(() => { const r = document.querySelector('#customers-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(context.email)})); })()`, { timeout: 8000, label: 'customer row' });
    await clickRowAction(context.email, 'view');
    await waitModalText('FT Android Updated');
    await waitModalText('Office FT Main');
    const text = await js(`${TOP_MODAL}.textContent`);
    assert(text.includes(context.email), 'customer email missing in detail');
    assert(text.includes('+251922000222'), 'customer phone missing in detail');
    assert(text.includes(context.orders.simRef) || text.includes(context.orders.bank1Ref), 'customer orders missing in detail');
    await shot('17-customer-detail.png');
    await closeModals();
    await fill('#customers-search', '');
    return `Customer detail modal showed FT Android Updated, ${context.email}, +251922000222, saved address "Office FT Main" and order history. Screenshot: 17-customer-detail.png`;
  });

  // ------------------------------------------------------------------ WEB-14
  await record('WEB-14', 'Admin dashboard', 'Bank accounts', 'Bank account list, create, deactivate and edit', `Open Bank Accounts, verify demo accounts, add "${uiBank}", deactivate it and rename it.`, 'New bank account is created and listed; deactivate and edit persist in the API.', async () => {
    await click('.nav-link[data-route="/bank-accounts"]');
    await browser.waitFor(`(() => { const r = document.querySelector('#bank-accounts-results'); return Boolean(r && r.textContent.includes('Commercial Bank of Ethiopia (DEMO)') && r.textContent.includes('Dashen Bank (DEMO)')); })()`, { timeout: 15000, label: 'bank accounts list' });
    await click('#add-bank-account');
    await waitModalText('Add bank account');
    await fill('#bank-name', uiBank);
    await fill('#bank-holder', 'FT Demo Holder');
    await fill('#bank-number', '1000000009999');
    await fill('#bank-instructions', 'Temporary functional test account. Do not use for real transfers.');
    await clickTopModal('[data-submit]');
    await browser.waitFor(`(() => { const r = document.querySelector('#bank-accounts-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(uiBank)})); })()`, { timeout: 10000, label: 'new bank account row' });
    const listRes = await api('GET', '/api/admin/bank-accounts?limit=100', { token });
    const created = (listRes.data?.bankAccounts || []).find((account) => account.bankName === uiBank);
    assert(created, 'created bank account not found in API');
    assert(created.isActive === true, 'new bank account should be active');
    // Deactivate
    await clickRowAction(uiBank, 'toggle');
    const confirmVisible = await js(`Boolean((${TOP_MODAL}) && (${TOP_MODAL}).querySelector('[data-confirm]'))`).catch(() => false);
    if (confirmVisible) await clickConfirm();
    const start = Date.now();
    let updated = null;
    while (Date.now() - start < 8000) {
      const res = await api('GET', '/api/admin/bank-accounts?limit=100', { token });
      updated = (res.data?.bankAccounts || []).find((account) => account.id === created.id);
      if (updated && updated.isActive === false) break;
      await sleep(300);
    }
    assert(updated && updated.isActive === false, 'bank account was not deactivated');
    await sleep(700);
    // Edit name
    await clickRowAction(uiBank, 'edit');
    await waitModalText('Edit bank account');
    await fill('#bank-name', `${uiBank} Edited`);
    await clickTopModal('[data-submit]');
    const start2 = Date.now();
    let renamed = null;
    while (Date.now() - start2 < 8000) {
      const res = await api('GET', '/api/admin/bank-accounts?limit=100', { token });
      renamed = (res.data?.bankAccounts || []).find((account) => account.id === created.id);
      if (renamed && renamed.bankName === `${uiBank} Edited`) break;
      await sleep(300);
    }
    assert(renamed && renamed.bankName === `${uiBank} Edited`, 'bank account rename not persisted');
    await browser.waitFor(`(() => { const r = document.querySelector('#bank-accounts-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(`${uiBank} Edited`)})); })()`, { timeout: 8000, label: 'renamed bank row' });
    await shot('18-bank-accounts.png');
    return `Demo accounts listed; created "${uiBank}" (id ${created.id}); deactivated (isActive=false); renamed to "${uiBank} Edited". Screenshot: 18-bank-accounts.png`;
  });

  // ------------------------------------------------------------------ WEB-15
  await record('WEB-15', 'Admin dashboard', 'Reconciliation', 'Reconciliation page loads without errors', 'Open Reconciliation and read its results area; compare with /api/admin/reconciliation-issues.', 'Page lists issues or a clear empty state; no error banner; counts match the API.', async () => {
    await click('.nav-link[data-route="/reconciliation"]');
    await browser.waitFor(`(() => { const r = document.querySelector('#reconciliation-results'); return Boolean(r && r.textContent.trim().length > 0 && !/loading/i.test(r.textContent)); })()`, { timeout: 15000, label: 'reconciliation results' });
    const text = (await js(`document.querySelector('#reconciliation-results').textContent`)).replace(/\s+/g, ' ').trim();
    const res = await api('GET', '/api/admin/reconciliation-issues?limit=10', { token });
    assert(res.status === 200, 'reconciliation API failed');
    const issues = res.data?.issues || [];
    assert(!/could not load|failed|error/i.test(text), `reconciliation page shows an error: ${text.slice(0, 120)}`);
    if (issues.length === 0) {
      assert(/no|empty|nothing|clear/i.test(text), `expected empty state text, got: ${text.slice(0, 160)}`);
    } else {
      assert(text.includes(issues[0].orderReference || `#${issues[0].orderId}`) || text.includes(`#${issues[0].id}`), 'issue row not rendered');
    }
    await shot('19-reconciliation.png');
    return `Reconciliation page rendered ${issues.length === 0 ? 'its empty state' : `${issues.length} issue row(s)`}: "${text.slice(0, 110)}"`;
  });

  // ------------------------------------------------------------------ WEB-16
  await record('WEB-16', 'Admin dashboard', 'Authentication', 'Admin profile, logout and route guard after logout', 'Open Admin Profile, verify account data, click Log out in the top bar and confirm; then navigate to #/orders.', 'Profile shows the signed-in owner; after logout the login form appears and protected routes stay gated.', async () => {
    await click('.nav-link[data-route="/profile"]');
    await browser.waitFor(`(() => { const c = document.querySelector('#profile-content'); return Boolean(c && c.textContent.includes(${JSON.stringify(ADMIN_EMAIL)})); })()`, { timeout: 12000, label: 'profile content' });
    await shot('20-profile.png');
    await click('#topbar-logout');
    await clickConfirm();
    await browser.waitFor(`!document.querySelector('#login-view').hidden && document.querySelector('#app-shell').hidden && Boolean(document.querySelector('#login-email'))`, { timeout: 10000, label: 'login view after logout' });
    await js(`window.location.hash = '#/orders'`);
    await sleep(800);
    const after = await js(`({ loginVisible: !document.querySelector('#login-view').hidden, shellHidden: document.querySelector('#app-shell').hidden, hasLogin: Boolean(document.querySelector('#login-email')), hash: window.location.hash })`);
    assert(after.loginVisible && after.shellHidden && after.hasLogin, 'protected route not gated after logout');
    await shot('21-logged-out.png');
    return `Profile showed ${ADMIN_EMAIL}; logout returned to the login form; navigating to #/orders after logout stayed on login (hash ${after.hash}).`;
  });

  // ------------------------------------------------------------------ Summary
  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  const output = {
    phase: 'admin-ui',
    updatedAt: new Date().toISOString(),
    environment: `Headless Chromium (Playwright build 1148) at 1440x1050 via CDP; dashboard ${BASE}; backend ${API}`,
    results,
  };
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(output, null, 2));
  log(`Admin UI: ${passed} passed, ${failed} failed (${results.length} total). Results: ${path.relative(ROOT, RESULTS_FILE)}`);
}

let exitCode = 0;
try {
  await main();
  if (results.some((r) => r.status === 'FAIL')) exitCode = 1;
} catch (error) {
  console.error('Admin UI test run aborted:', error);
  exitCode = 2;
  try {
    fs.writeFileSync(RESULTS_FILE, JSON.stringify({ phase: 'admin-ui', updatedAt: new Date().toISOString(), results, aborted: String(error) }, null, 2));
  } catch { /* ignore */ }
} finally {
  if (browser) await browser.close();
}
process.exit(exitCode);
