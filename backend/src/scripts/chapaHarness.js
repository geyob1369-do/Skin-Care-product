import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Shared harness for testChapa.js.
//
// MOCKED SERVICES — CLEARLY LABELLED:
//   * Chapa API v2 is replaced by a local HTTP mock server that speaks the
//     documented /v2/payments/hosted, /v2/payments/{ref}/verify and
//     /v2/payments/methods request/response shapes. The backend uses its real
//     HTTP client, signature verification (HMAC-SHA256) and database logic.
//     No real Chapa sandbox request and no real money are involved.
//
// Everything else is real: Express app, PostgreSQL, auth, stock reservation,
// orders, payments, audit tables.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');

// Test-process environment only (never written to .env). backend/.env is
// loaded with override, so the real key from .env is used against the LOCAL
// mock server (see the base URL guard below); no real Chapa call is made.
process.env.PAYMENT_GATEWAY = 'chapa';
process.env.CHAPA_SECRET_KEY = 'CHAPA_TEST_mock_secret_key_for_local_tests';
process.env.CHAPA_WEBHOOK_SECRET = 'ft_mock_chapa_webhook_secret_0123456789';

let SECRET_KEY = null;
let WEBHOOK_SECRET = null;
const DEMO_ADMIN_EMAIL = 'owner@luma.demo';
const DEMO_ADMIN_PASSWORD = 'LumaDemo2026';
const PASSWORD = 'TestPass123';
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=',
  'base64'
);

const mockChapa = {
  requests: [],
  verifyRequests: [],
  verifyCalls: 0,
  methodsCalls: 0,
  initCounter: 0,
  initFailuresRemaining: 0,
  verifyUnavailable: false,
  payments: new Map(),
  idempotentResponses: new Map(),
};

const mockMethods = [
  {
    name: 'Telebirr', slug: 'telebirr', logo: 'https://cdn.example.test/telebirr.png',
    is_mobile_money: true, can_process_payments: true, can_process_direct_charge: true,
    supported_currencies: {
      ETB: { default_min: 100, default_max: 100000000, countries: { ET: { is_enabled: true, min_amount: 100, max_amount: 100000000 } } },
    },
  },
  {
    name: 'Card', slug: 'card', logo: null,
    is_mobile_money: false, can_process_payments: true, can_process_direct_charge: false,
    supported_currencies: { ETB: { default_min: 100, default_max: 50000000, countries: {} } },
  },
  {
    name: 'USD Bank', slug: 'usd_bank', logo: null,
    is_mobile_money: false, can_process_payments: true, can_process_direct_charge: false,
    supported_currencies: { USD: { default_min: 100, default_max: 1000000, countries: {} } },
  },
  {
    name: 'Disabled Method', slug: 'disabled_method', logo: null,
    is_mobile_money: false, can_process_payments: false, can_process_direct_charge: false,
    supported_currencies: { ETB: { default_min: 100, default_max: 1000000, countries: {} } },
  },
];

function mockJson(res, status, payload) {
  const text = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text) });
  res.end(text);
}

const mockServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  let raw = '';
  req.on('data', (chunk) => { raw += chunk; });
  req.on('end', () => {
    const authorized = req.headers.authorization === `Bearer ${SECRET_KEY}`;

    if (url.pathname === '/v2/payments/methods' && req.method === 'GET') {
      mockChapa.methodsCalls += 1;
      mockChapa.requests.push({ kind: 'methods', auth: req.headers.authorization });
      if (!authorized) {
        return mockJson(res, 401, { status: 'error', message: 'Invalid API key or User does not exist', error: { code: 'UNAUTHORIZED', details: null } });
      }
      return mockJson(res, 200, { status: 'success', message: 'Payment methods retrieved', data: mockMethods });
    }

    if (url.pathname === '/v2/payments/hosted' && req.method === 'POST') {
      let body = null;
      try { body = JSON.parse(raw); } catch { body = null; }
      const idempotencyKey = req.headers['idempotency-key'] ?? null;
      mockChapa.requests.push({ kind: 'init', idempotencyKey, auth: req.headers.authorization, body });
      if (!authorized) {
        return mockJson(res, 401, { status: 'error', message: 'Invalid API key or User does not exist', error: { code: 'UNAUTHORIZED', details: null } });
      }
      if (mockChapa.initFailuresRemaining > 0) {
        mockChapa.initFailuresRemaining -= 1;
        return mockJson(res, 500, { status: 'error', message: 'Temporary provider failure', error: { code: 'PROCESSING_FAILED', details: null } });
      }
      if (!idempotencyKey || !body || !Number.isInteger(body.amount) || body.amount < 100) {
        return mockJson(res, 400, { status: 'error', message: 'Invalid request', error: { code: 'MISSING_REQUIRED_FIELD', details: null } });
      }
      if (mockChapa.idempotentResponses.has(idempotencyKey)) {
        return mockJson(res, 200, mockChapa.idempotentResponses.get(idempotencyKey));
      }
      mockChapa.initCounter += 1;
      const chapaReference = `CHREF${String(mockChapa.initCounter).padStart(5, '0')}`;
      const now = new Date();
      const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      const payment = {
        chapaReference,
        merchant_reference: body.merchant_reference,
        amountCents: body.amount,
        currency: body.currency,
        method: typeof body.preferred_payment_methods?.[0] === 'string' ? body.preferred_payment_methods[0] : 'telebirr',
        status: 'pending',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      };
      mockChapa.payments.set(body.merchant_reference, payment);
      const payload = {
        status: 'success',
        message: 'Payment initiated successfully',
        data: {
          checkout_url: `https://checkout.chapa.global/${chapaReference}`,
          created_at: payment.createdAt,
          expires_at: expires.toISOString(),
        },
      };
      mockChapa.idempotentResponses.set(idempotencyKey, payload);
      return mockJson(res, 200, payload);
    }

    const verifyMatch = /^\/v2\/payments\/([^/]+)\/verify$/.exec(url.pathname);
    if (verifyMatch && req.method === 'GET') {
      mockChapa.verifyCalls += 1;
      const reference = decodeURIComponent(verifyMatch[1]);
      mockChapa.verifyRequests.push({ reference, auth: req.headers.authorization });
      if (!authorized) {
        return mockJson(res, 401, { status: 'error', message: 'Invalid API key', error: { code: 'UNAUTHORIZED', details: null } });
      }
      if (mockChapa.verifyUnavailable) {
        return mockJson(res, 500, { status: 'error', message: 'Temporary provider failure', error: { code: 'PROCESSING_FAILED', details: null } });
      }
      let payment = null;
      for (const candidate of mockChapa.payments.values()) {
        if (candidate.chapaReference === reference || candidate.merchant_reference === reference) {
          payment = candidate;
          break;
        }
      }
      if (!payment) {
        return mockJson(res, 404, { status: 'error', message: 'Payment not found', error: { code: 'NOT_FOUND', details: null } });
      }
      return mockJson(res, 200, {
        status: 'success',
        message: 'Payment retrieved successful',
        data: {
          chapa_reference: payment.chapaReference,
          merchant_reference: payment.merchantRefOverride ?? payment.merchant_reference,
          amount: payment.amountOverride ?? payment.amountCents,
          currency: payment.currencyOverride ?? payment.currency,
          status: payment.status,
          payment_method: payment.method,
          service_fee: payment.serviceFeeOverride ?? 500,
          customer: { first_name: 'Mock', email: 'mock@example.test' },
          created_at: payment.createdAt,
          updated_at: payment.updatedAt,
        },
      });
    }

    return mockJson(res, 404, { status: 'error', message: 'Not found', error: { code: 'NOT_FOUND', details: null } });
  });
});

mockServer.listen(0, '127.0.0.1');
await once(mockServer, 'listening');
const mockBaseUrl = `http://127.0.0.1:${mockServer.address().port}`;
process.env.CHAPA_BASE_URL = mockBaseUrl;

// Real modules (imported after the test environment is set).
const { config } = await import('../config/env.js');
if (config.payments.chapa.baseUrl !== mockBaseUrl) {
  throw new Error(
    'Test aborted: Chapa base URL is not the local mock server. Unset CHAPA_BASE_URL in backend/.env before running the mock tests.'
  );
}
SECRET_KEY = config.payments.chapa.secretKey;
WEBHOOK_SECRET = config.payments.chapa.webhookSecret;
if (!SECRET_KEY || !SECRET_KEY.startsWith('CHAPA_TEST_')) {
  throw new Error('Test aborted: CHAPA_SECRET_KEY must be a CHAPA_TEST_ key for the mock tests.');
}
const { createApp } = await import('../app.js');
const { pool, closePool } = await import('../config/database.js');
const { removeReceiptFile } = await import('../services/receiptStorage.js');

const app = createApp();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const startedAt = new Date();
const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const results = [];
const testCustomerIds = [];
const testCategoryIds = [];
const testProductIds = [];
const receiptKeys = new Set();

const ctx = {
  SECRET_KEY, WEBHOOK_SECRET, PASSWORD, PNG_BYTES, mockBaseUrl, suffix,
  baseUrl, mockChapa, pool, results,
  testCustomerIds, testCategoryIds, testProductIds, receiptKeys,
  adminToken: null, product: null, customer: null, otherCustomer: null,
  orders: {}, pays: {}, ch18Raw: null,
  PRE_CHAPA: 'Mocked Chapa HTTP server active (Chapa test mode); real backend + PostgreSQL; test customer exists; test product price 150.00 ETB, delivery 100.00 ETB.',
};

ctx.tc = async function tc(meta, fn) {
  const started = Date.now();
  const base = {
    id: meta.id, component: meta.component, feature: meta.feature, title: meta.title,
    preconditions: meta.preconditions ?? 'Backend test app running against PostgreSQL with mocked Chapa HTTP server; test admin, category and product exist.',
    steps: meta.steps, expected: meta.expected,
  };
  try {
    const actual = await fn();
    results.push({ ...base, status: 'PASS', actual: typeof actual === 'string' && actual ? actual : 'As expected', durationMs: Date.now() - started });
    console.log(`PASS ${meta.id} ${meta.title}`);
  } catch (err) {
    const message = String(err?.message || err).slice(0, 1200);
    results.push({ ...base, status: 'FAIL', actual: message, durationMs: Date.now() - started });
    console.log(`FAIL ${meta.id} ${meta.title}`);
    console.log(`      ${message}`);
  }
};

ctx.request = async function request(method, requestPath, { token, body, headers: extraHeaders, rawBody } = {}) {
  const headers = { ...(extraHeaders ?? {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const options = { method, headers };
  if (rawBody !== undefined) {
    options.body = rawBody;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${requestPath}`, options);
  const buffer = Buffer.from(await res.arrayBuffer());
  let data = null;
  if (buffer.length > 0) {
    const text = buffer.toString('utf8');
    try { data = JSON.parse(text); } catch { data = text; }
  }
  return { status: res.status, data, headers: res.headers, text: buffer.toString('utf8') };
};

ctx.dbOne = async function dbOne(sql, params = []) {
  const result = await pool.query(sql, params);
  return result.rows[0];
};

ctx.stockOf = async function stockOf() {
  return (await ctx.dbOne('SELECT stock_quantity FROM products WHERE id = $1', [ctx.product.id])).stock_quantity;
};

ctx.makeDelivery = function makeDelivery(overrides = {}) {
  return {
    recipientName: 'Chapa Test Buyer', phone: '+251922334455', region: 'Addis Ababa',
    city: 'Addis Ababa', subcity: 'Bole', woreda: 'Woreda 05',
    address: 'Bole Road, Building 9, Apartment 3', instructions: 'Call on arrival', ...overrides,
  };
};

ctx.register = async function register(prefix) {
  const email = `ft.chapa.${prefix}.${suffix}@example.test`;
  const res = await ctx.request('POST', '/api/auth/register', {
    body: { fullName: `Chapa Tester ${prefix}`, email, phone: '+251911223344', password: ctx.PASSWORD },
  });
  assert.equal(res.status, 201, `register ${prefix}: ${res.text}`);
  testCustomerIds.push(res.data.customer.id);
  return { email, token: res.data.token, customer: res.data.customer, raw: res.data };
};

ctx.sha256 = (value) => crypto.createHash('sha256').update(value, 'utf8').digest('hex');

ctx.placeOrder = async function placeOrder(user, delivery = {}) {
  await ctx.request('DELETE', '/api/cart', { token: user.token });
  const add = await ctx.request('POST', '/api/cart/items', {
    token: user.token, body: { productId: ctx.product.id, quantity: 1 },
  });
  assert.equal(add.status, 201, `add cart item: ${add.text}`);
  const checkout = await ctx.request('POST', '/api/orders/checkout', {
    token: user.token, body: { delivery: ctx.makeDelivery(delivery) },
  });
  assert.equal(checkout.status, 201, `checkout: ${checkout.text}`);
  return checkout.data.order;
};

ctx.dbPayment = async function dbPayment(paymentId) {
  return ctx.dbOne(
    `SELECT id, order_id, customer_id, payment_method, status, amount::text AS amount, currency,
            transaction_reference, gateway_transaction_id, provider, provider_reference,
            provider_checkout_url, checkout_expires_at, provider_mode, provider_status,
            provider_payment_method, provider_service_fee_cents, idempotency_key,
            status_message, verified_at, receipt_storage_key
     FROM payments WHERE id = $1`,
    [paymentId]
  );
};

ctx.initChapa = (user, orderId, extras = {}) => ctx.request('POST', '/api/payments/chapa/initiate', {
  token: user.token, body: { orderId, ...extras },
});

ctx.setMockState = function setMockState(merchantReference, state, overrides = {}) {
  const payment = mockChapa.payments.get(merchantReference);
  assert.ok(payment, `mock Chapa payment not found for ${merchantReference}`);
  payment.status = state;
  payment.updatedAt = new Date().toISOString();
  if (overrides.amountOverride !== undefined) payment.amountOverride = overrides.amountOverride;
  if (overrides.currencyOverride !== undefined) payment.currencyOverride = overrides.currencyOverride;
  if (overrides.merchantRefOverride !== undefined) payment.merchantRefOverride = overrides.merchantRefOverride;
  if (overrides.serviceFeeOverride !== undefined) payment.serviceFeeOverride = overrides.serviceFeeOverride;
  return payment;
};

ctx.signWebhook = (rawBody) => crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawBody).digest('hex');

ctx.sendWebhook = async function sendWebhook(payload, { rawBody = null, signature = undefined } = {}) {
  const raw = rawBody ?? JSON.stringify(payload);
  const headers = { 'Content-Type': 'application/json' };
  if (signature === undefined) headers['x-chapa-signature'] = ctx.signWebhook(raw);
  else if (signature !== null) headers['x-chapa-signature'] = signature;
  const res = await fetch(`${baseUrl}/api/payments/webhooks/chapa`, { method: 'POST', headers, body: raw });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, raw, bodyHash: ctx.sha256(raw) };
};

ctx.webhookPayload = function webhookPayload(payment, overrides = {}) {
  const mock = mockChapa.payments.get(payment.transaction_reference);
  return {
    webhook_type: 'payment', event: 'payment.success', status: 'success', mode: 'test', payment_type: 'API',
    currency: 'ETB', amount: String(Math.round(Number(payment.amount) * 100)), service_fee: '500',
    merchant_reference: payment.transaction_reference,
    chapa_reference: payment.provider_reference ?? mock?.chapaReference ?? 'CHREF00000',
    payment_method: 'telebirr',
    customer: { first_name: 'Chapa', last_name: 'Tester', email: 'chapa.tester@example.test' },
    meta: { payment_id: String(payment.id), order_id: String(payment.order_id) },
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    ...overrides,
  };
};

ctx.setup = async function setup() {
  const adminLogin = await ctx.request('POST', '/api/admin/auth/login', {
    body: { email: DEMO_ADMIN_EMAIL, password: DEMO_ADMIN_PASSWORD },
  });
  if (adminLogin.status !== 200 || !adminLogin.data?.token) {
    throw new Error(`Setup: demo admin login failed: ${adminLogin.text}`);
  }
  ctx.adminToken = adminLogin.data.token;

  const categoryCreate = await ctx.request('POST', '/api/admin/categories', {
    token: ctx.adminToken,
    body: { name: `FT Chapa Cat ${suffix}`, description: 'Chapa test category.' },
  });
  if (categoryCreate.status !== 201) throw new Error(`Setup category failed: ${categoryCreate.text}`);
  testCategoryIds.push(categoryCreate.data.category.id);

  const productCreate = await ctx.request('POST', '/api/admin/products', {
    token: ctx.adminToken,
    body: {
      name: `FT Chapa Serum ${suffix}`, price: '150.00', stockQuantity: 20,
      categoryId: categoryCreate.data.category.id, isAvailable: true, rating: 4.5,
      description: 'Test product for Chapa tests.',
    },
  });
  if (productCreate.status !== 201) throw new Error(`Setup product failed: ${productCreate.text}`);
  ctx.product = productCreate.data.product;
  testProductIds.push(ctx.product.id);

  ctx.customer = await ctx.register('main');
  ctx.otherCustomer = await ctx.register('other');
};

let cleanupFailed = false;

async function cleanup() {
  try {
    const paymentRows = await pool.query(
      'SELECT id, receipt_storage_key FROM payments WHERE customer_id = ANY($1::int[])',
      [testCustomerIds.length ? testCustomerIds : [-1]]
    );
    const paymentIds = paymentRows.rows.map((r) => r.id);
    for (const row of paymentRows.rows) {
      if (row.receipt_storage_key) receiptKeys.add(row.receipt_storage_key);
    }
    const orderRows = await pool.query(
      'SELECT id FROM orders WHERE customer_id = ANY($1::int[])',
      [testCustomerIds.length ? testCustomerIds : [-1]]
    );
    const orderIds = orderRows.rows.map((r) => r.id);

    await pool.query('DELETE FROM payment_webhook_events WHERE received_at >= $1', [startedAt]);
    if (paymentIds.length > 0) {
      await pool.query(
        "DELETE FROM admin_audit_logs WHERE created_at >= $1 AND entity_type = 'payment' AND entity_id = ANY($2::int[])",
        [startedAt, paymentIds]
      );
      await pool.query('DELETE FROM payment_reconciliation_issues WHERE payment_id = ANY($1::int[]) OR order_id = ANY($2::int[])', [paymentIds, orderIds.length ? orderIds : [-1]]);
      await pool.query('DELETE FROM simulated_payment_events WHERE payment_id = ANY($1::int[])', [paymentIds]);
      await pool.query('DELETE FROM payments WHERE id = ANY($1::int[])', [paymentIds]);
    }
    if (orderIds.length > 0) {
      await pool.query('DELETE FROM order_status_history WHERE order_id = ANY($1::int[])', [orderIds]);
      await pool.query('DELETE FROM order_items WHERE order_id = ANY($1::int[])', [orderIds]);
      await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [orderIds]);
    }
    if (testCustomerIds.length > 0) {
      await pool.query('DELETE FROM carts WHERE customer_id = ANY($1::int[])', [testCustomerIds]);
      await pool.query('DELETE FROM customer_addresses WHERE customer_id = ANY($1::int[])', [testCustomerIds]);
      await pool.query('DELETE FROM email_verification_tokens WHERE customer_id = ANY($1::int[])', [testCustomerIds]);
      await pool.query('DELETE FROM customers WHERE id = ANY($1::int[])', [testCustomerIds]);
    }
    if (testProductIds.length > 0) {
      await pool.query('DELETE FROM inventory_adjustments WHERE product_id = ANY($1::int[])', [testProductIds]);
      await pool.query('DELETE FROM product_images WHERE product_id = ANY($1::int[])', [testProductIds]);
      await pool.query('DELETE FROM products WHERE id = ANY($1::int[])', [testProductIds]);
    }
    if (testCategoryIds.length > 0) {
      await pool.query('DELETE FROM categories WHERE id = ANY($1::int[])', [testCategoryIds]);
    }
    for (const key of receiptKeys) {
      await removeReceiptFile(key).catch(() => {});
    }
  } catch (err) {
    cleanupFailed = true;
    console.error('Cleanup failed:', err.message);
  }
}

ctx.finish = async function finish() {
  await cleanup();
  const resultsFile =
    process.env.CHAPA_RESULTS_FILE ||
    path.join(repoRoot, 'test-evidence', 'chapa-results.json');
  const summary = {
    total: results.length,
    passed: results.filter((r) => r.status === 'PASS').length,
    failed: results.filter((r) => r.status === 'FAIL').length,
    cleanupFailed,
    generatedAt: new Date().toISOString(),
    services: {
      chapa: 'MOCKED locally via HTTP server speaking documented Chapa API v2 shapes; no real Chapa sandbox call',
      backend: 'Real Express app',
      database: 'Real PostgreSQL local_skincare',
    },
  };
  await mkdir(path.dirname(resultsFile), { recursive: true });
  await writeFile(resultsFile, JSON.stringify({ ...summary, results }, null, 2));
  console.log(`\n${summary.total} test cases: ${summary.passed} passed, ${summary.failed} failed. Results: ${resultsFile}`);
  server.close();
  await new Promise((resolve) => mockServer.close(resolve));
  await closePool();
  process.exit(summary.failed > 0 || cleanupFailed ? 1 : 0);
};

export const harness = ctx;
