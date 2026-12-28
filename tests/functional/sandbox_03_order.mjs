// Create a new test order for the sandbox customer, or start a retry payment
// on an existing pending order. Initializes a real Chapa TEST-mode checkout.
// Usage:
//   node tests/functional/sandbox_03_order.mjs <outfile.json> new
//   node tests/functional/sandbox_03_order.mjs <context.json> retry
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const API = process.env.API_BASE || 'http://127.0.0.1:5000';
const [file, mode, preferred] = process.argv.slice(2);
if (!file || !mode) throw new Error('Usage: sandbox_03_order.mjs <file.json> <new|retry> [preferredMethod]');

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

const main = JSON.parse(fs.readFileSync(path.join(ROOT, 'test-evidence', 'sandbox-context.json'), 'utf8'));
const login = await api('POST', '/api/auth/login', { body: { email: main.email, password: main.password } });
if (login.status !== 200) throw new Error(`login failed: ${login.status} ${login.text}`);
const token = login.data.token;
const target = path.resolve(ROOT, file);
let ctx;

if (mode === 'new') {
  ctx = { email: main.email, password: main.password, customerId: main.customerId, customerToken: token };
  const products = await api('GET', '/api/products?limit=50', { token });
  const product = (products.data.products || []).find((p) => p.isAvailable && p.stockQuantity >= 2);
  if (!product) throw new Error('No available product with stock');
  ctx.productId = product.id;
  ctx.productName = product.name;
  ctx.productPrice = product.price;
  await api('DELETE', '/api/cart', { token });
  const add = await api('POST', '/api/cart/items', { token, body: { productId: product.id, quantity: 1 } });
  if (add.status !== 201) throw new Error(`add cart failed: ${add.status} ${add.text}`);
  const checkout = await api('POST', '/api/orders/checkout', {
    token,
    body: {
      delivery: {
        recipientName: 'Sandbox Test Buyer', phone: '+251911223344', region: 'Addis Ababa',
        city: 'Addis Ababa', subcity: 'Bole', woreda: 'Woreda 05',
        address: 'Bole Road, Building 9, Apartment 3', instructions: 'Sandbox failure/retry test order',
      },
    },
  });
  if (checkout.status !== 201) throw new Error(`checkout failed: ${checkout.status} ${checkout.text}`);
  const order = checkout.data.order;
  ctx.orderId = order.id;
  ctx.orderReference = order.orderReference;
  ctx.orderTotal = order.total;
  console.log(`New test order: id=${ctx.orderId} ref=${ctx.orderReference} total=${ctx.orderTotal} product=${product.name} (${product.price} ETB)`);
} else {
  ctx = JSON.parse(fs.readFileSync(target, 'utf8'));
  ctx.customerToken = token;
  console.log(`Retry on existing order: id=${ctx.orderId} ref=${ctx.orderReference}`);
}

const init = await api('POST', '/api/payments/chapa/initiate', {
  token,
  body: { orderId: ctx.orderId, ...(preferred ? { preferredPaymentMethods: [preferred] } : {}) },
});
if (init.status !== 201) throw new Error(`chapa initiate failed: ${init.status} ${init.text}`);
ctx.paymentId = init.data.payment.id;
ctx.transactionReference = init.data.payment.transactionReference;
ctx.providerReference = init.data.providerReference;
ctx.checkoutUrl = init.data.checkoutUrl;
ctx.initiatedAt = new Date().toISOString();
ctx.initResponse = init.data;
if (!Array.isArray(ctx.attempts)) ctx.attempts = [];
ctx.attempts.push({
  paymentId: ctx.paymentId, transactionReference: ctx.transactionReference,
  providerReference: ctx.providerReference, checkoutUrl: ctx.checkoutUrl, initiatedAt: ctx.initiatedAt,
});
fs.writeFileSync(target, JSON.stringify(ctx, null, 2));
console.log(`Chapa checkout initialized: payment=${ctx.paymentId} providerRef=${ctx.providerReference}`);
console.log(`checkout_url=${ctx.checkoutUrl} mode=${init.data.mode}`);
