// Failure/retry path on the real Chapa sandbox:
// 1) new order, 2) start real Chapa checkout, 3) cancel the pending attempt
// (payment becomes failed, order stays pending), 4) start a new attempt.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const API = process.env.API_BASE || 'http://127.0.0.1:5000';
const OUT = path.join(ROOT, 'test-evidence', 'sandbox-orderD.json');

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

const products = await api('GET', '/api/products?limit=50', { token });
const product = (products.data.products || []).find((p) => p.isAvailable && p.stockQuantity >= 2);
if (!product) throw new Error('No available product with stock');
await api('DELETE', '/api/cart', { token });
const add = await api('POST', '/api/cart/items', { token, body: { productId: product.id, quantity: 1 } });
if (add.status !== 201) throw new Error(`cart add failed: ${add.status} ${add.text}`);
const checkout = await api('POST', '/api/orders/checkout', {
  token,
  body: {
    delivery: {
      recipientName: 'Sandbox Test Buyer', phone: '+251911223344', region: 'Addis Ababa',
      city: 'Addis Ababa', subcity: 'Bole', woreda: 'Woreda 05',
      address: 'Bole Road, Building 9, Apartment 3', instructions: 'Sandbox cancel/retry test order',
    },
  },
});
if (checkout.status !== 201) throw new Error(`checkout failed: ${checkout.status} ${checkout.text}`);
const order = checkout.data.order;
const ctx = {
  email: main.email, password: main.password, customerId: main.customerId, customerToken: token,
  productId: product.id, productName: product.name, productPrice: product.price,
  orderId: order.id, orderReference: order.orderReference, orderTotal: order.total, attempts: [],
};
console.log(`Order D created: id=${ctx.orderId} ref=${ctx.orderReference} total=${ctx.orderTotal}`);

const first = await api('POST', '/api/payments/chapa/initiate', { token, body: { orderId: ctx.orderId } });
if (first.status !== 201) throw new Error(`init 1 failed: ${first.status} ${first.text}`);
ctx.attempts.push({
  paymentId: first.data.payment.id, transactionReference: first.data.payment.transactionReference,
  providerReference: first.data.providerReference, checkoutUrl: first.data.checkoutUrl, step: 'first (cancelled)',
});
console.log(`Attempt 1 started: payment=${first.data.payment.id} ref=${first.data.providerReference} url=${first.data.checkoutUrl}`);

const cancel = await api('POST', `/api/payments/${first.data.payment.id}/cancel`, { token, body: {} });
if (cancel.status !== 200) throw new Error(`cancel failed: ${cancel.status} ${cancel.text}`);
console.log(`Attempt 1 cancelled: HTTP ${cancel.status} status=${cancel.data.payment.status} message="${cancel.data.payment.statusMessage}" providerStatus=${cancel.data.payment.providerStatus}`);

const afterCancel = await api('GET', `/api/orders/${ctx.orderId}`, { token });
console.log(`After cancel: order status=${afterCancel.data.order.status} payment status=${afterCancel.data.order.payment.status}`);

const second = await api('POST', '/api/payments/chapa/initiate', { token, body: { orderId: ctx.orderId } });
if (second.status !== 201) throw new Error(`retry init failed: ${second.status} ${second.text}`);
ctx.attempts.push({
  paymentId: second.data.payment.id, transactionReference: second.data.payment.transactionReference,
  providerReference: second.data.providerReference, checkoutUrl: second.data.checkoutUrl, step: 'retry',
});
ctx.paymentId = second.data.payment.id;
ctx.transactionReference = second.data.payment.transactionReference;
ctx.providerReference = second.data.providerReference;
ctx.checkoutUrl = second.data.checkoutUrl;
console.log(`Attempt 2 (retry) started: payment=${ctx.paymentId} ref=${ctx.providerReference} url=${ctx.checkoutUrl}`);

fs.writeFileSync(OUT, JSON.stringify(ctx, null, 2));
console.log(`Context saved: ${OUT}`);
