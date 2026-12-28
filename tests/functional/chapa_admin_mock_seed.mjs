// Local mock Chapa API + seed for the admin dashboard browser check.
// MOCK ONLY: this file talks to a fake Chapa server on 127.0.0.1:5199.
// It does not use real Chapa credentials and moves no real money.
//
// Usage:
//   1. Start the backend with:
//        CHAPA_SECRET_KEY=CHAPA_TEST_mock_secret_key_for_ui_check
//        CHAPA_BASE_URL=http://127.0.0.1:5199
//        CHAPA_WEBHOOK_SECRET=mock_webhook_secret_ui_check_0123456789
//        CHAPA_CALLBACK_URL=https://example.test/api/payments/webhooks/chapa
//        CHAPA_RETURN_URL=https://example.test/return
//   2. node tests/functional/chapa_admin_mock_seed.mjs
//   3. Run tests/functional/chapa_admin_ui_check.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const API = process.env.API_BASE || 'http://127.0.0.1:5000';
const MOCK_PORT = Number(process.env.MOCK_CHAPA_PORT || 5199);
const CONTEXT_FILE = path.join(ROOT, 'test-evidence', 'chapa-ui-context.json');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

// ---------- Mock Chapa server ----------
const payments = new Map();
let mockCounter = 0;

const mockServer = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  let body = {};
  try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
  const url = new URL(req.url, `http://127.0.0.1:${MOCK_PORT}`);
  const send = (status, payload) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  };
  if (req.headers.authorization !== 'Bearer CHAPA_TEST_mock_secret_key_for_ui_check') {
    return send(401, { status: 'error', error: { code: 'UNAUTHORIZED', message: 'Bad test key' } });
  }
  if (req.method === 'GET' && url.pathname === '/v2/payments/methods') {
    return send(200, {
      status: 'success',
      data: [
        { slug: 'telebirr', name: 'Telebirr', logo: null, is_mobile_money: true, can_process_payments: true, can_process_direct_charge: false, supported_currencies: { ETB: { default_min: 1000, default_max: 5000000 } } },
        { slug: 'card', name: 'Card', logo: null, is_mobile_money: false, can_process_payments: true, can_process_direct_charge: false, supported_currencies: { ETB: { default_min: 1000, default_max: 5000000 } } },
      ],
    });
  }
  if (req.method === 'POST' && url.pathname === '/v2/payments/hosted') {
    if (!req.headers['idempotency-key']) {
      return send(400, { status: 'error', error: { code: 'MISSING_IDEMPOTENCY_KEY', message: 'Idempotency-Key is required' } });
    }
    mockCounter += 1;
    const chapaReference = `MOCKCHAPA${Date.now()}${mockCounter}`;
    payments.set(chapaReference, {
      chapa_reference: chapaReference,
      merchant_reference: body.merchant_reference || null,
      amount: body.amount,
      currency: body.currency || 'ETB',
      payment_method: Array.isArray(body.preferred_payment_methods) && body.preferred_payment_methods[0] ? body.preferred_payment_methods[0] : 'telebirr',
      status: 'pending',
      service_fee: 0,
    });
    const now = new Date();
    return send(200, {
      status: 'success',
      data: {
        checkout_url: `http://127.0.0.1:${MOCK_PORT}/checkout/${chapaReference}`,
        created_at: now.toISOString(),
        expires_at: new Date(now.getTime() + 30 * 60 * 1000).toISOString(),
      },
    });
  }
  const verifyMatch = url.pathname.match(/^\/v2\/payments\/([^/]+)\/verify$/);
  if (req.method === 'GET' && verifyMatch) {
    const ref = decodeURIComponent(verifyMatch[1]);
    let record = payments.get(ref);
    if (!record) {
      record = [...payments.values()].find((p) => p.merchant_reference === ref);
    }
    if (!record) {
      return send(404, { status: 'error', error: { code: 'NOT_FOUND', message: 'Unknown reference' } });
    }
    return send(200, { status: 'success', data: { ...record, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } });
  }
  return send(404, { status: 'error', error: { code: 'NOT_FOUND', message: 'Mock route not found' } });
});

await new Promise((resolve) => mockServer.listen(MOCK_PORT, '127.0.0.1', resolve));
console.log(`Mock Chapa listening on http://127.0.0.1:${MOCK_PORT}`);

// ---------- Seed one Chapa test-mode payment as the demo customer ----------
const login = await api('POST', '/api/auth/login', {
  body: { email: 'customer@luma.demo', password: process.env.DEMO_CUSTOMER_PASSWORD || 'LumaDemo2026' },
});
if (login.status !== 200) {
  console.error('Demo customer login failed:', login.status, JSON.stringify(login.data));
  process.exit(1);
}
const token = login.data.token;
const productsRes = await api('GET', '/api/products?limit=50', { token });
const products = productsRes.data?.products || [];
const product = products.find((p) => p.isAvailable && p.stockQuantity >= 1);
if (!product) {
  console.error('No available product with stock found.');
  process.exit(1);
}
await api('DELETE', '/api/cart', { token });
const added = await api('POST', '/api/cart/items', { token, body: { productId: product.id, quantity: 1 } });
if (added.status !== 200 && added.status !== 201) {
  console.error('Add to cart failed:', added.status, JSON.stringify(added.data));
  process.exit(1);
}
const checkout = await api('POST', '/api/orders/checkout', {
  token,
  body: {
    delivery: {
      recipientName: 'Demo Customer',
      phone: '+251911000100',
      region: 'Addis Ababa',
      city: 'Addis Ababa',
      subcity: 'Bole',
      woreda: '03',
      address: 'Chapa admin UI mock check street',
      instructions: 'Created by the local mock UI check',
    },
  },
});
if (checkout.status !== 201 && checkout.status !== 200) {
  console.error('Checkout failed:', checkout.status, JSON.stringify(checkout.data));
  process.exit(1);
}
const order = checkout.data.order;
const init = await api('POST', '/api/payments/chapa/initiate', {
  token,
  body: { orderId: order.id, preferredPaymentMethods: ['telebirr'] },
});
if (init.status !== 201) {
  console.error('Chapa initiate failed:', init.status, JSON.stringify(init.data));
  process.exit(1);
}
const context = {
  mockOnly: true,
  createdAt: new Date().toISOString(),
  productId: product.id,
  productName: product.name,
  orderId: order.id,
  orderReference: order.orderReference,
  orderTotal: order.total,
  paymentId: init.data.payment.id,
  transactionReference: init.data.payment.transactionReference,
  providerReference: init.data.providerReference,
  checkoutUrl: init.data.checkoutUrl,
};
fs.mkdirSync(path.dirname(CONTEXT_FILE), { recursive: true });
fs.writeFileSync(CONTEXT_FILE, JSON.stringify(context, null, 2));
console.log('READY ' + JSON.stringify(context));

// Keep serving the mock verify endpoint until the check script is done.
const keepAlive = setInterval(() => {}, 1 << 30);
const stop = () => {
  clearInterval(keepAlive);
  mockServer.close(() => process.exit(0));
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
await sleep(30 * 60 * 1000);
stop();
