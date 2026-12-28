// Admin dashboard check using the REAL Chapa sandbox payment (payment 255,
// order 344) created by sandbox_01/02. Real admin dev server, real backend,
// real PostgreSQL, real headless Chromium. No mock data.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, sleep } from './sandbox_browser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://127.0.0.1:5500';
const API = 'http://127.0.0.1:5000';
const SCREEN_DIR = path.join(ROOT, 'screenshots', 'functional-testing', 'sandbox');
const RESULTS_FILE = path.join(ROOT, 'test-evidence', 'sandbox-admin-ui-results.json');
const ctx = JSON.parse(fs.readFileSync(path.join(ROOT, 'test-evidence', 'sandbox-context.json'), 'utf8'));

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
  return { status: res.status, data, text };
}

const browser = await Browser.launch({ port: 9222 });
const results = { context: { paymentId: ctx.paymentId, orderId: ctx.orderId, orderReference: ctx.orderReference, providerReference: ctx.providerReference }, checks, screenshots: [] };

const fill = (selector, value) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('Missing ${selector}'); const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
const click = (selector) => browser.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) throw new Error('Missing ${selector}'); el.scrollIntoView({ block: 'center' }); el.click(); return true; })()`);
const TOP_MODAL = `(() => { const all = [...document.querySelectorAll('.modal-overlay')]; return all[all.length - 1] || null; })()`;

try {
  const adminLogin = await api('POST', '/api/admin/auth/login', { body: { email: 'owner@luma.demo', password: 'LumaDemo2026' } });
  if (adminLogin.status !== 200) throw new Error(`admin API login failed: ${adminLogin.status}`);
  const adminToken = adminLogin.data.token;

  // Resolve the reconciliation issue opened before the service-fee amount fix.
  const issues = await api('GET', '/api/admin/reconciliation-issues?status=open&limit=50', { token: adminToken });
  const issue = (issues.data?.issues || []).find((i) => i.paymentId === ctx.paymentId && i.issueType === 'verification_amount_mismatch');
  if (issue) {
    const resolved = await api('POST', `/api/admin/reconciliation-issues/${issue.id}/resolve`, {
      token: adminToken,
      body: { resolutionNote: 'Real Chapa sandbox verify returned 213200 cents (order 208000 + Chapa service fee 5200; receipt total 2132.00 ETB). Strict amount check fixed to accept order total + reported service fee; payment re-verified as paid and order confirmed.' },
    });
    results.reconciliation = { issueId: issue.id, resolveStatus: resolved.status, resolvedAt: resolved.data?.issue?.resolvedAt ?? null, resolutionNote: resolved.data?.issue?.resolutionNote ?? null };
    check('Open amount-mismatch reconciliation issue resolved after the fix', resolved.status === 200 && resolved.data?.issue?.status === 'resolved', `issue #${issue.id} → ${resolved.data?.issue?.status}`);
  } else {
    check('No open amount-mismatch reconciliation issue remains for payment', true, 'none open');
  }

  const adminPayment = await api('GET', `/api/admin/payments/${ctx.paymentId}`, { token: adminToken });
  const adminOrder = await api('GET', `/api/admin/orders/${ctx.orderId}`, { token: adminToken });
  check('Admin API payment is paid Chapa test mode', adminPayment.status === 200 && adminPayment.data.payment.status === 'paid' && adminPayment.data.payment.provider === 'chapa' && adminPayment.data.payment.providerMode === 'test', `status=${adminPayment.data?.payment?.status} provider=${adminPayment.data?.payment?.provider} mode=${adminPayment.data?.payment?.providerMode}`);
  check('Admin API order is confirmed', adminOrder.status === 200 && adminOrder.data.order.status === 'confirmed', `order=${adminOrder.data?.order?.status}`);
  results.adminApi = { payment: adminPayment.data?.payment, orderStatus: adminOrder.data?.order?.status };

  await browser.goto(BASE + '/', 1200);
  await fill('#login-email', 'owner@luma.demo');
  await fill('#login-password', 'LumaDemo2026');
  await click('#login-submit');
  await browser.waitFor(`!document.querySelector('#app-shell').hidden`, { timeout: 15000, label: 'admin shell' });
  await click('.nav-link[data-route="/payments"]');
  await browser.waitFor(`Boolean(document.querySelector('#payments-results table'))`, { timeout: 15000, label: 'payments table' });
  await fill('#payments-search', ctx.orderReference);
  await browser.waitFor(`(() => { const r = document.querySelector('#payments-results'); return Boolean(r && r.textContent.includes('Payment #${ctx.paymentId}')); })()`, { timeout: 10000, label: 'Chapa payment row' });
  const rowText = await browser.eval(`(() => { const rows = [...document.querySelectorAll('#payments-results tbody tr')]; const row = rows.find((tr) => tr.textContent.includes('Payment #${ctx.paymentId}')); return row ? row.textContent.replace(/\\s+/g, ' ').trim() : ''; })()`);
  check('Payments list shows Payment #255 as Chapa hosted checkout, CHAPA · TEST, Paid', /CHAPA · TEST/.test(rowText) && /Chapa hosted checkout/i.test(rowText) && /Paid/i.test(rowText) && /2,080\.00/.test(rowText) && /ETB/.test(rowText), rowText);
  results.screenshots.push(await browser.screenshot(path.join(SCREEN_DIR, 'admin-01-payments-list-sandbox.png')));

  await browser.waitFor(`Boolean(document.querySelector('#payments-results [data-action="view"][data-id="${ctx.paymentId}"]'))`, { timeout: 10000, label: 'payment view button' });
  await browser.eval(`(() => { const button = document.querySelector('#payments-results [data-action="view"][data-id="${ctx.paymentId}"]'); if (!button) throw new Error('view button not found for payment ${ctx.paymentId}'); button.scrollIntoView({ block: 'center' }); button.click(); return true; })()`);
  await browser.waitFor(`(() => { const m = ${TOP_MODAL}; return Boolean(m && m.textContent.includes('Payment #${ctx.paymentId}') && m.textContent.includes('Chapa reference')); })()`, { timeout: 15000, label: 'payment detail modal' });
  await sleep(400);
  const modalText = await browser.eval(`(${TOP_MODAL}).textContent.replace(/\\s+/g, ' ').trim()`);
  results.paymentModalText = modalText;
  check('Detail modal shows Paid, CHAPA · TEST badge and test-mode banner', /Paid/.test(modalText) && /CHAPA · TEST/.test(modalText) && /CHAPA \(TEST MODE\)/.test(modalText), 'Paid + CHAPA · TEST + CHAPA (TEST MODE)');
  check('Detail modal shows provider chapa, mode test, Chapa status success', /Provider chapa/.test(modalText) && /Provider mode test/.test(modalText) && /Chapa status success/i.test(modalText));
  check('Detail modal shows the real Chapa reference, gateway transaction ID and merchant reference', modalText.includes(ctx.providerReference) && modalText.includes('HCEfe1BXSx3C') && modalText.includes(ctx.transactionReference), `Chapa ref ${ctx.providerReference}; gateway HCEfe1BXSx3C; merchant ref ${ctx.transactionReference}`);
  check('Detail modal shows amount 2,080.00 ETB, order Confirmed, verified timestamp, and no manual approve/reject or Verify button', /2,080\.00/.test(modalText) && /ETB/.test(modalText) && /Order status Confirmed/i.test(modalText) && /Verified at Dec 28, 2026/.test(modalText) && await browser.eval(`(() => { const m = ${TOP_MODAL}; return !m.querySelector('[data-action="approve"]') && !m.querySelector('[data-action="reject"]') && !m.querySelector('[data-action="verify-chapa"]'); })()`));
  results.screenshots.push(await browser.screenshot(path.join(SCREEN_DIR, 'admin-02-payment-detail-sandbox.png')));

  await browser.eval(`(() => { const m = ${TOP_MODAL}; const btn = m.querySelector('[data-action="close"]'); if (btn) btn.click(); return true; })()`);
  await sleep(600);
  await click('.nav-link[data-route="/orders"]');
  await browser.waitFor(`Boolean(document.querySelector('#orders-results table'))`, { timeout: 15000, label: 'orders table' });
  await fill('#orders-search', ctx.orderReference);
  await browser.waitFor(`(() => { const r = document.querySelector('#orders-results'); return Boolean(r && r.textContent.includes(${JSON.stringify(ctx.orderReference)})); })()`, { timeout: 10000, label: 'order row' });
  const orderRowText = await browser.eval(`(() => { const rows = [...document.querySelectorAll('#orders-results tbody tr')]; const row = rows.find((tr) => tr.textContent.includes(${JSON.stringify(ctx.orderReference)})); return row ? row.textContent.replace(/\\s+/g, ' ').trim() : ''; })()`);
  check('Orders list shows the sandbox order as Confirmed with total 2,080.00 ETB', /Confirmed/i.test(orderRowText) && /2,080\.00/.test(orderRowText) && /ETB/.test(orderRowText), orderRowText);
  await browser.waitFor(`Boolean(document.querySelector('#orders-results [data-action="view"][data-id="${ctx.orderId}"]'))`, { timeout: 10000, label: 'order view button' });
  await browser.eval(`(() => { const button = document.querySelector('#orders-results [data-action="view"][data-id="${ctx.orderId}"]'); if (!button) throw new Error('order view button not found for order ${ctx.orderId}'); button.scrollIntoView({ block: 'center' }); button.click(); return true; })()`);
  await browser.waitFor(`(() => { const m = ${TOP_MODAL}; return Boolean(m && m.textContent.includes(${JSON.stringify(ctx.orderReference)}) && m.textContent.includes('Payment information')); })()`, { timeout: 15000, label: 'order detail modal' });
  await sleep(400);
  const orderModalText = await browser.eval(`(${TOP_MODAL}).textContent.replace(/\\s+/g, ' ').trim()`);
  results.orderModalText = orderModalText;
  check('Order detail shows Confirmed, Sandbox Test Buyer, Citrus Glow Essence, 2,080.00 ETB, and the paid online payment with gateway ID', /Confirmed/.test(orderModalText) && /Sandbox Test Buyer/.test(orderModalText) && /Citrus Glow Essence/.test(orderModalText) && /2,080\.00/.test(orderModalText) && /ETB/.test(orderModalText) && /Paid/.test(orderModalText) && /Online Gateway/.test(orderModalText) && /HCEfe1BXSx3C/.test(orderModalText));
  results.screenshots.push(await browser.screenshot(path.join(SCREEN_DIR, 'admin-03-order-detail-sandbox.png')));

  const failed = checks.filter((c) => !c.passed).length;
  results.finishedAt = new Date().toISOString();
  results.failed = failed;
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
  console.log(`\n${checks.length - failed}/${checks.length} checks passed. Results: ${RESULTS_FILE}`);
  process.exitCode = failed > 0 ? 1 : 0;
} catch (err) {
  results.error = err.message;
  results.screenshots.push(await browser.screenshot(path.join(ROOT, 'test-evidence', 'debug', 'sandbox-admin-ui-failure.png')).catch(() => null));
  results.finishedAt = new Date().toISOString();
  fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
  console.error('ADMIN UI CHECK FAILED:', err.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
