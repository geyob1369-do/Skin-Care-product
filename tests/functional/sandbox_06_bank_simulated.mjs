// Verify manual bank transfer (with receipt + admin approval) and simulated
// payment (failure + retry success) with real backend/PostgreSQL on 28 Dec 2026.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const API = process.env.API_BASE || 'http://127.0.0.1:5000';
const RESULTS_FILE = path.join(ROOT, 'test-evidence', 'sandbox-bank-simulated-results.json');
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=',
  'base64'
);

async function api(method, route, { token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(API + route, { method, headers, body: payload });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, text };
}

const results = { checks: [], startedAt: new Date().toISOString() };
function check(name, passed, detail) {
  results.checks.push({ name, passed: Boolean(passed), detail: detail ?? '' });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!passed) results.failed = (results.failed || 0) + 1;
}

const main = JSON.parse(fs.readFileSync(path.join(ROOT, 'test-evidence', 'sandbox-context.json'), 'utf8'));
const login = await api('POST', '/api/auth/login', { body: { email: main.email, password: main.password } });
if (login.status !== 200) throw new Error(`customer login failed: ${login.status} ${login.text}`);
const customerToken = login.data.token;
const adminLogin = await api('POST', '/api/admin/auth/login', { body: { email: 'owner@luma.demo', password: 'LumaDemo2026' } });
if (adminLogin.status !== 200) throw new Error(`admin login failed: ${adminLogin.status}`);
const adminToken = adminLogin.data.token;

async function newOrder(note) {
  const products = await api('GET', '/api/products?limit=50', { token: customerToken });
  const product = (products.data.products || []).find((p) => p.isAvailable && p.stockQuantity >= 2);
  if (!product) throw new Error('No available product');
  await api('DELETE', '/api/cart', { token: customerToken });
  const add = await api('POST', '/api/cart/items', { token: customerToken, body: { productId: product.id, quantity: 1 } });
  if (add.status !== 201) throw new Error(`cart add failed: ${add.status} ${add.text}`);
  const checkout = await api('POST', '/api/orders/checkout', {
    token: customerToken,
    body: {
      delivery: {
        recipientName: 'Sandbox Test Buyer', phone: '+251911223344', region: 'Addis Ababa',
        city: 'Addis Ababa', subcity: 'Bole', woreda: 'Woreda 05',
        address: 'Bole Road, Building 9, Apartment 3', instructions: note,
      },
    },
  });
  if (checkout.status !== 201) throw new Error(`checkout failed: ${checkout.status} ${checkout.text}`);
  return checkout.data.order;
}

// ---------------- Manual bank transfer ----------------
const bankOrder = await newOrder('Sandbox manual bank transfer test');
console.log(`Bank order created: id=${bankOrder.id} ref=${bankOrder.orderReference} total=${bankOrder.total} ETB`);
const accounts = await api('GET', '/api/payments/bank-transfer/accounts', { token: customerToken });
check('Active demo bank accounts are listed', accounts.status === 200 && Array.isArray(accounts.data.bankAccounts) && accounts.data.bankAccounts.length > 0, `${accounts.data?.bankAccounts?.length ?? 0} active account(s)`);
const bankName = accounts.data.bankAccounts[0].bankName;
const ref = `SB-BANK-${Date.now()}`;
const submit = await api('POST', '/api/payments/bank-transfer', {
  token: customerToken, body: { orderId: bankOrder.id, bankName, transactionReference: ref },
});
check('Bank transfer submitted (submitted, amount from order)', submit.status === 201 && submit.data.payment.status === 'submitted' && submit.data.payment.paymentMethod === 'bank_transfer' && submit.data.payment.amount === bankOrder.total, `payment=${submit.data?.payment?.id} status=${submit.data?.payment?.status} amount=${submit.data?.payment?.amount} ETB bank=${bankName} ref=${ref}`);
const bankPaymentId = submit.data.payment.id;

const form = new FormData();
form.append('receipt', new Blob([PNG_BYTES], { type: 'image/png' }), 'sandbox-receipt.png');
const upload = await api('POST', `/api/payments/${bankPaymentId}/receipt`, { token: customerToken, body: form });
check('Bank transfer receipt upload works (under_review, hasReceipt)', upload.status === 200 && upload.data.payment.status === 'under_review' && upload.data.payment.hasReceipt === true, `status=${upload.data?.payment?.status} hasReceipt=${upload.data?.payment?.hasReceipt}`);

const approve = await api('POST', `/api/admin/payments/${bankPaymentId}/approve`, { token: adminToken, body: {} });
check('Admin approval marks bank transfer paid', approve.status === 200 && approve.data.payment.status === 'paid', `HTTP ${approve.status} status=${approve.data?.payment?.status ?? approve.text.slice(0, 200)}`);
const bankOrderAfter = await api('GET', `/api/orders/${bankOrder.id}`, { token: customerToken });
check('Order confirmed after bank transfer approval', bankOrderAfter.status === 200 && bankOrderAfter.data.order.status === 'confirmed', `order=${bankOrderAfter.data?.order?.status}`);
results.bankTransfer = { orderId: bankOrder.id, orderReference: bankOrder.orderReference, paymentId: bankPaymentId, transactionReference: ref, bankName, paymentStatus: approve.data?.payment?.status, orderStatus: bankOrderAfter.data?.order?.status };

// ---------------- Simulated payment (failure + retry) ----------------
const simOrder = await newOrder('Sandbox simulated payment test');
console.log(`Simulated order created: id=${simOrder.id} ref=${simOrder.orderReference} total=${simOrder.total} ETB`);
const simInit = await api('POST', '/api/payments/simulated/initiate', { token: customerToken, body: { orderId: simOrder.id } });
check('Simulated payment starts pending with SIMULATED notice', simInit.status === 201 && simInit.data.payment.provider === 'simulated' && simInit.data.payment.status === 'pending' && /SIMULATED PAYMENT/.test(simInit.data.simulation?.notice || ''), `payment=${simInit.data?.payment?.id} notice="${simInit.data?.simulation?.notice}"`);
const simFail = await api('POST', `/api/payments/simulated/${simInit.data.payment.id}/complete`, { token: customerToken, body: { result: 'failure' } });
check('Simulated failure marks payment failed and order stays pending', simFail.status === 200 && simFail.data.outcome === 'failed' && simFail.data.payment.status === 'failed' && simFail.data.order.status === 'pending', `outcome=${simFail.data?.outcome} payment=${simFail.data?.payment?.status} order=${simFail.data?.order?.status}`);

const simRetry = await api('POST', '/api/payments/simulated/initiate', { token: customerToken, body: { orderId: simOrder.id } });
check('Simulated retry starts a new pending payment', simRetry.status === 201 && simRetry.data.payment.status === 'pending' && simRetry.data.payment.id !== simInit.data.payment.id, `new payment=${simRetry.data?.payment?.id}`);
const simSuccess = await api('POST', `/api/payments/simulated/${simRetry.data.payment.id}/complete`, { token: customerToken, body: { result: 'success' } });
check('Simulated success marks payment paid and order confirmed', simSuccess.status === 200 && simSuccess.data.outcome === 'paid' && simSuccess.data.payment.status === 'paid' && simSuccess.data.order.status === 'confirmed', `outcome=${simSuccess.data?.outcome} payment=${simSuccess.data?.payment?.status} order=${simSuccess.data?.order?.status} gatewayRef=${simSuccess.data?.gatewayReference}`);
check('Simulated payment remains clearly separate from Chapa', simSuccess.data.payment.provider === 'simulated' && simSuccess.data.payment.simulated === true && simSuccess.data.simulated === true, `provider=${simSuccess.data?.payment?.provider} simulated=${simSuccess.data?.payment?.simulated}`);
results.simulated = { orderId: simOrder.id, orderReference: simOrder.orderReference, failedPaymentId: simInit.data.payment.id, retryPaymentId: simRetry.data.payment.id, finalPaymentStatus: simSuccess.data?.payment?.status, orderStatus: simSuccess.data?.order?.status, gatewayReference: simSuccess.data?.gatewayReference };

const total = results.checks.length;
const failed = results.checks.filter((c) => !c.passed).length;
results.total = total;
results.passed = total - failed;
results.finishedAt = new Date().toISOString();
fs.writeFileSync(RESULTS_FILE, JSON.stringify(results, null, 2));
console.log(`\n${total - failed}/${total} checks passed. Results: ${RESULTS_FILE}`);
process.exitCode = failed > 0 ? 1 : 0;
