// Sandbox stage (real Chapa test environment, no live credentials):
// create a test customer, a test order, and initialize one ETB hosted checkout.
// Saves context after each step so a disconnect does not lose progress.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const API = process.env.API_BASE || 'http://127.0.0.1:5000';
const CONTEXT_FILE = path.join(ROOT, 'test-evidence', 'sandbox-context.json');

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

function save(ctx) {
  fs.mkdirSync(path.dirname(CONTEXT_FILE), { recursive: true });
  fs.writeFileSync(CONTEXT_FILE, JSON.stringify(ctx, null, 2));
}

const suffix = `${Date.now()}`;
const email = process.env.SANDBOX_EMAIL || `sandbox.buyer.${suffix}@example.test`;
const password = process.env.SANDBOX_PASSWORD || 'SandboxPass123';

let ctx = {};
if (fs.existsSync(CONTEXT_FILE) && process.argv.includes('--reuse')) {
  ctx = JSON.parse(fs.readFileSync(CONTEXT_FILE, 'utf8'));
}

if (process.env.SANDBOX_EMAIL && process.env.SANDBOX_PASSWORD) {
  const login = await api('POST', '/api/auth/login', { body: { email, password } });
  if (login.status !== 200) throw new Error(`login failed: ${login.status} ${login.text}`);
  ctx.email = email;
  ctx.password = password;
  ctx.customerId = login.data.customer?.id ?? ctx.customerId;
  ctx.customerToken = login.data.token;
  save(ctx);
  console.log(`Existing test customer logged in: id=${ctx.customerId} email=${email}`);
}

if (!ctx.customerToken) {
  const reg = await api('POST', '/api/auth/register', {
    body: { fullName: 'Sandbox Test Buyer', email, phone: '+251911223344', password },
  });
  if (reg.status !== 201) throw new Error(`register failed: ${reg.status} ${reg.text}`);
  ctx.email = email;
  ctx.password = password;
  ctx.customerId = reg.data.customer.id;
  ctx.customerToken = reg.data.token;
  save(ctx);
  console.log(`Test customer registered: id=${ctx.customerId} email=${email} emailVerified=${reg.data.customer.emailVerified}`);
}

if (!ctx.orderId) {
  // Reuse an existing pending order for this customer when present.
  const orders = await api('GET', '/api/orders?limit=10', { token: ctx.customerToken });
  const existing = (orders.data?.orders || []).find((o) => ['pending', 'pending_payment'].includes(o.status));
  if (existing && process.argv.includes('--reuse')) {
    ctx.orderId = existing.id;
    ctx.orderReference = existing.orderReference;
    ctx.orderTotal = existing.totalAmount;
    save(ctx);
    console.log(`Reusing existing pending order: id=${ctx.orderId} ref=${ctx.orderReference}`);
  } else {
    const products = await api('GET', '/api/products?limit=50', { token: ctx.customerToken });
    if (products.status !== 200) throw new Error(`products failed: ${products.status}`);
    const product = (products.data.products || []).find((p) => p.isAvailable && p.stockQuantity >= 2);
    if (!product) throw new Error('No available product with stock');
    ctx.productId = product.id;
    ctx.productName = product.name;
    ctx.productPrice = product.price;

    await api('DELETE', '/api/cart', { token: ctx.customerToken });
    const add = await api('POST', '/api/cart/items', { token: ctx.customerToken, body: { productId: product.id, quantity: 1 } });
    if (add.status !== 201) throw new Error(`add cart failed: ${add.status} ${add.text}`);
    const checkout = await api('POST', '/api/orders/checkout', {
      token: ctx.customerToken,
      body: {
        delivery: {
          recipientName: 'Sandbox Test Buyer', phone: '+251911223344', region: 'Addis Ababa',
          city: 'Addis Ababa', subcity: 'Bole', woreda: 'Woreda 05',
          address: 'Bole Road, Building 9, Apartment 3', instructions: 'Sandbox test order',
        },
      },
    });
    if (checkout.status !== 201) throw new Error(`checkout failed: ${checkout.status} ${checkout.text}`);
    const order = checkout.data.order;
    ctx.orderId = order.id;
    ctx.orderReference = order.orderReference;
    ctx.orderTotal = order.totalAmount ?? order.total ?? order.totalAmountFormatted ?? null;
    save(ctx);
    console.log(`Test order created: id=${ctx.orderId} ref=${ctx.orderReference} keys=${Object.keys(order).join(',')}`);
  }
}

if (!ctx.checkoutUrl) {
  const init = await api('POST', '/api/payments/chapa/initiate', {
    token: ctx.customerToken, body: { orderId: ctx.orderId },
  });
  if (init.status !== 201) throw new Error(`chapa initiate failed: ${init.status} ${init.text}`);
  ctx.paymentId = init.data.payment.id;
  ctx.transactionReference = init.data.payment.transactionReference;
  ctx.providerReference = init.data.providerReference;
  ctx.checkoutUrl = init.data.checkoutUrl;
  ctx.initiatedAt = new Date().toISOString();
  ctx.initResponse = init.data;
  save(ctx);
  console.log(`Chapa checkout initialized: payment=${ctx.paymentId} providerRef=${ctx.providerReference}`);
  console.log(`checkout_url=${ctx.checkoutUrl}`);
  console.log(`mode=${init.data.mode} provider=${init.data.provider} expiresAt=${init.data.expiresAt}`);
}

console.log(`Context saved: ${CONTEXT_FILE}`);
