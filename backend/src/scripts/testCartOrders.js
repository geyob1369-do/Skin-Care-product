import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../app.js';
import { pool, closePool } from '../config/database.js';
import { config } from '../config/env.js';
import { getAdminDashboardSummary } from '../services/adminDashboardService.js';
import { approveManualPayment } from '../services/paymentService.js';

// Integration test for the Cart & Orders API (Task 6B).
// Starts the real Express app and talks to the real local PostgreSQL database.
// Run with: npm run test:cart-orders
// All test rows are deleted and product stock is restored at the end.

const app = createApp();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const emailA = `task6b.a.${suffix}@example.test`;
const emailB = `task6b.b.${suffix}@example.test`;
const password = 'TestPass123';

let tokenA = null;
let tokenB = null;
let customerA = null;
let customerB = null;
const testCustomerIds = [];
let testAdminId = null;
let testBankAccountId = null;
const productBaseline = new Map();

let passed = 0;
let failed = 0;
let cleanupFailed = false;

async function step(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}`);
    console.log(`      ${err?.message || err}`);
    throw err;
  }
}

async function request(method, path, { token, body } = {}) {
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const options = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${path}`, options);
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: res.status, data };
}

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function makeDelivery(overrides = {}) {
  return {
    recipientName: 'Test Buyer One',
    phone: '+251911111111',
    region: 'Addis Ababa',
    city: 'Addis Ababa',
    subcity: 'Bole',
    woreda: 'Woreda 03',
    address: 'Bole Road, Building 12, Apartment 4',
    instructions: 'Call when arriving',
    ...overrides,
  };
}

async function snapshotProduct(product) {
  if (!productBaseline.has(product.id)) {
    const result = await pool.query(
      'SELECT stock_quantity, is_available FROM products WHERE id = $1',
      [product.id]
    );
    const row = result.rows[0];
    productBaseline.set(product.id, {
      stockQuantity: row.stock_quantity,
      isAvailable: row.is_available,
    });
  }
}

async function getProductFromDb(id) {
  const result = await pool.query(
    'SELECT id, name, price::text AS price, stock_quantity, is_available FROM products WHERE id = $1',
    [id]
  );
  return result.rows[0];
}

async function cleanup() {
  try {
    if (testCustomerIds.length > 0) {
      await pool.query(
        `DELETE FROM payment_reconciliation_issues
         WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ANY($1::int[]))`,
        [testCustomerIds]
      );
      await pool.query(
        `DELETE FROM payment_webhook_events
         WHERE payment_id IN (SELECT id FROM payments WHERE customer_id = ANY($1::int[]))`,
        [testCustomerIds]
      );
      await pool.query('DELETE FROM payments WHERE customer_id = ANY($1::int[])', [
        testCustomerIds,
      ]);
      await pool.query('DELETE FROM orders WHERE customer_id = ANY($1::int[])', [
        testCustomerIds,
      ]);
      await pool.query('DELETE FROM carts WHERE customer_id = ANY($1::int[])', [
        testCustomerIds,
      ]);
      await pool.query('DELETE FROM customers WHERE id = ANY($1::int[])', [
        testCustomerIds,
      ]);
    }

    if (testAdminId !== null) {
      await pool.query('DELETE FROM admin_audit_logs WHERE admin_id = $1', [testAdminId]);
      await pool.query('DELETE FROM admins WHERE id = $1', [testAdminId]);
    }
    if (testBankAccountId !== null) {
      await pool.query('DELETE FROM bank_accounts WHERE id = $1', [testBankAccountId]);
    }

    for (const [id, baseline] of productBaseline.entries()) {
      await pool.query(
        'UPDATE products SET stock_quantity = $1, is_available = $2 WHERE id = $3',
        [baseline.stockQuantity, baseline.isAvailable, id]
      );
    }
  } catch (err) {
    cleanupFailed = true;
    console.error(`Cleanup failed: ${err.message}`);
  }
}

let exitCode = 0;

try {
  let products = [];
  let p1;
  let p2;
  let p3;
  let order1;
  let order2;
  let order3;
  let expectedP1StockAfterOrder;
  let expectedP2StockAfterOrder;
  const expectedDeliveryFee = Number(config.deliveryFee);

  await step('health and existing product endpoints respond', async () => {
    const health = await request('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.status, 'ok');

    const productRes = await request('GET', '/api/products?limit=100');
    assert.equal(productRes.status, 200);
    products = productRes.data.products.filter(
      (product) => product.isAvailable && product.stockQuantity >= 5
    );
    assert.ok(products.length >= 3, 'Need at least 3 available seeded products');
    p1 = products[0];
    p2 = products[1];
    p3 = products[2];
    for (const product of [p1, p2, p3]) {
      await snapshotProduct(product);
    }
  });

  await step('register and login customers', async () => {
    const regA = await request('POST', '/api/auth/register', {
      body: {
        fullName: 'Test Buyer One',
        email: emailA,
        phone: '+251911111111',
        password,
      },
    });
    assert.equal(regA.status, 201);
    assert.ok(regA.data.token);
    customerA = regA.data.customer;
    testCustomerIds.push(customerA.id);

    const loginA = await request('POST', '/api/auth/login', {
      body: { email: emailA, password },
    });
    assert.equal(loginA.status, 200);
    assert.ok(loginA.data.token);
    tokenA = loginA.data.token;

    const regB = await request('POST', '/api/auth/register', {
      body: {
        fullName: 'Test Buyer Two',
        email: emailB,
        phone: '+251922222222',
        password,
      },
    });
    assert.equal(regB.status, 201);
    assert.ok(regB.data.token);
    customerB = regB.data.customer;
    testCustomerIds.push(customerB.id);
    tokenB = regB.data.token;
  });

  await step('cart and order routes reject missing or invalid tokens', async () => {
    const checks = [
      ['GET', '/api/cart'],
      ['POST', '/api/cart/items'],
      ['PATCH', '/api/cart/items/1'],
      ['DELETE', '/api/cart/items/1'],
      ['DELETE', '/api/cart'],
      ['GET', '/api/orders'],
      ['POST', '/api/orders/checkout'],
      ['POST', '/api/orders/1/cancel'],
    ];
    for (const [method, path] of checks) {
      const res = await request(method, path, method === 'GET' ? {} : { body: {} });
      assert.equal(res.status, 401, `${method} ${path} should require auth`);
      assert.equal(res.data.error.status, 401);
    }
    const bad = await request('GET', '/api/cart', { token: 'not-a-real-token' });
    assert.equal(bad.status, 401);
  });

  await step('new customer gets an empty persistent cart', async () => {
    const res = await request('GET', '/api/cart', { token: tokenA });
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.cart.items, []);
    assert.equal(res.data.cart.totalItems, 0);
    assert.equal(res.data.cart.subtotal, 0);
  });

  let itemId;
  await step('add cart item validates input and ignores client price', async () => {
    const invalid = [
      [{ productId: p1.id, quantity: 0 }, 400],
      [{ productId: p1.id, quantity: -2 }, 400],
      [{ productId: p1.id, quantity: 1.5 }, 400],
      [{ quantity: 1 }, 400],
      [{ productId: 99999999, quantity: 1 }, 404],
    ];
    for (const [body, status] of invalid) {
      const res = await request('POST', '/api/cart/items', { token: tokenA, body });
      assert.equal(res.status, status, JSON.stringify(body));
      assert.ok(res.data.error.message);
    }

    const res = await request('POST', '/api/cart/items', {
      token: tokenA,
      body: { productId: p1.id, quantity: 2, price: 1, subtotal: 1, customerId: customerB.id },
    });
    assert.equal(res.status, 201);
    assert.equal(res.data.cart.items.length, 1);
    const item = res.data.cart.items[0];
    itemId = item.id;
    assert.equal(item.productId, p1.id);
    assert.equal(item.productName, p1.name);
    assert.equal(item.imageUrl, p1.imageUrl);
    assert.equal(item.unitPrice, p1.price);
    assert.equal(item.quantity, 2);
    assert.equal(item.subtotal, roundMoney(p1.price * 2));
    assert.equal(res.data.cart.totalItems, 2);
    assert.equal(res.data.cart.subtotal, roundMoney(p1.price * 2));
  });

  await step('adding the same product increases quantity without duplicates', async () => {
    const res = await request('POST', '/api/cart/items', {
      token: tokenA,
      body: { productId: p1.id, quantity: 1 },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.cart.items.length, 1);
    assert.equal(res.data.cart.items[0].quantity, 3);
    assert.equal(res.data.cart.items[0].subtotal, roundMoney(p1.price * 3));
  });

  await step('cart quantities can increase and decrease with validation', async () => {
    let res = await request('PATCH', `/api/cart/items/${itemId}`, {
      token: tokenA,
      body: { quantity: 5 },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.cart.items[0].quantity, 5);

    res = await request('PATCH', `/api/cart/items/${itemId}`, {
      token: tokenA,
      body: { quantity: 4 },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.cart.items[0].quantity, 4);
    assert.equal(res.data.cart.items[0].subtotal, roundMoney(p1.price * 4));

    const badQuantity = await request('PATCH', `/api/cart/items/${itemId}`, {
      token: tokenA,
      body: { quantity: -1 },
    });
    assert.equal(badQuantity.status, 400);

    const zero = await request('PATCH', `/api/cart/items/${itemId}`, {
      token: tokenA,
      body: { quantity: 0 },
    });
    assert.equal(zero.status, 400);

    const tooMany = await request('PATCH', `/api/cart/items/${itemId}`, {
      token: tokenA,
      body: { quantity: p1.stockQuantity + 100 },
    });
    assert.equal(tooMany.status, 409);
  });

  await step('cart item can be removed and missing item returns 404', async () => {
    const res = await request('DELETE', `/api/cart/items/${itemId}`, { token: tokenA });
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.cart.items, []);

    const again = await request('DELETE', `/api/cart/items/${itemId}`, { token: tokenA });
    assert.equal(again.status, 404);
  });

  await step('customers cannot modify another customer cart', async () => {
    const bAdd = await request('POST', '/api/cart/items', {
      token: tokenB,
      body: { productId: p1.id, quantity: 1 },
    });
    assert.equal(bAdd.status, 201);
    const bItemId = bAdd.data.cart.items[0].id;

    const patchOther = await request('PATCH', `/api/cart/items/${bItemId}`, {
      token: tokenA,
      body: { quantity: 2 },
    });
    assert.equal(patchOther.status, 404);

    const deleteOther = await request('DELETE', `/api/cart/items/${bItemId}`, {
      token: tokenA,
    });
    assert.equal(deleteOther.status, 404);

    const bCart = await request('GET', '/api/cart', { token: tokenB });
    assert.equal(bCart.data.cart.items.length, 1);
    assert.equal(bCart.data.cart.items[0].quantity, 1);

    const bClear = await request('DELETE', `/api/cart/items/${bItemId}`, { token: tokenB });
    assert.equal(bClear.status, 200);
  });

  await step('checkout creates one order from concurrent duplicate requests', async () => {
    const addP1 = await request('POST', '/api/cart/items', {
      token: tokenA,
      body: { productId: p1.id, quantity: 2 },
    });
    assert.equal(addP1.status, 201);
    const addP2 = await request('POST', '/api/cart/items', {
      token: tokenA,
      body: { productId: p2.id, quantity: 1 },
    });
    assert.equal(addP2.status, 201);
    assert.equal(addP2.data.cart.items.length, 2);

    const delivery = makeDelivery();
    const [first, second] = await Promise.all([
      request('POST', '/api/orders/checkout', {
        token: tokenA,
        body: {
          delivery,
          subtotal: 1,
          total: 1,
          items: [{ productId: p1.id, quantity: 99, unitPrice: 1 }],
        },
      }),
      request('POST', '/api/orders/checkout', {
        token: tokenA,
        body: { delivery },
      }),
    ]);

    const successes = [first, second].filter((res) => res.status === 201);
    const emptyCart = [first, second].filter((res) => res.status === 400);
    assert.equal(successes.length, 1, 'Exactly one checkout should succeed');
    assert.equal(emptyCart.length, 1, 'The duplicate checkout should see an empty cart');
    assert.equal(emptyCart[0].data.error.message, 'Cart is empty.');

    order1 = successes[0].data.order;
    assert.match(order1.orderReference, /^LS-\d{8}-[A-F0-9]{8}$/);
    assert.equal(order1.status, 'pending');
    assert.equal(order1.currency, 'ETB');

    const expectedSubtotal = roundMoney(p1.price * 2 + p2.price * 1);
    assert.equal(order1.subtotal, expectedSubtotal);
    assert.equal(order1.deliveryFee, expectedDeliveryFee);
    assert.equal(order1.total, roundMoney(expectedSubtotal + expectedDeliveryFee));
    assert.deepEqual(order1.delivery, delivery);
    assert.equal(order1.items.length, 2);

    const line1 = order1.items.find((item) => item.productId === p1.id);
    const line2 = order1.items.find((item) => item.productId === p2.id);
    assert.equal(line1.unitPrice, p1.price);
    assert.equal(line1.quantity, 2);
    assert.equal(line1.lineSubtotal, roundMoney(p1.price * 2));
    assert.equal(line2.unitPrice, p2.price);
    assert.equal(line2.quantity, 1);
    assert.equal(line2.lineSubtotal, roundMoney(p2.price * 1));
  });

  await step('checkout reduces inventory once and clears the cart', async () => {
    expectedP1StockAfterOrder = p1.stockQuantity - 2;
    expectedP2StockAfterOrder = p2.stockQuantity - 1;

    const p1Now = await getProductFromDb(p1.id);
    const p2Now = await getProductFromDb(p2.id);
    assert.equal(p1Now.stock_quantity, expectedP1StockAfterOrder);
    assert.equal(p2Now.stock_quantity, expectedP2StockAfterOrder);

    const cart = await request('GET', '/api/cart', { token: tokenA });
    assert.equal(cart.status, 200);
    assert.deepEqual(cart.data.cart.items, []);
    assert.equal(cart.data.cart.totalItems, 0);
  });

  await step('order history and single order details work for the owner only', async () => {
    const list = await request('GET', '/api/orders?page=1&limit=10', { token: tokenA });
    assert.equal(list.status, 200);
    assert.equal(list.data.orders.length, 1);
    assert.equal(list.data.orders[0].id, order1.id);
    assert.equal(list.data.orders[0].orderReference, order1.orderReference);
    assert.equal(list.data.pagination.total, 1);

    const badPage = await request('GET', '/api/orders?page=0', { token: tokenA });
    assert.equal(badPage.status, 400);
    const badLimit = await request('GET', '/api/orders?limit=1000', { token: tokenA });
    assert.equal(badLimit.status, 400);

    const detail = await request('GET', `/api/orders/${order1.id}`, { token: tokenA });
    assert.equal(detail.status, 200);
    assert.equal(detail.data.order.orderReference, order1.orderReference);
    assert.equal(detail.data.order.items.length, 2);
    assert.equal(detail.data.order.delivery.city, 'Addis Ababa');

    const badId = await request('GET', '/api/orders/not-an-id', { token: tokenA });
    assert.equal(badId.status, 400);
    const missing = await request('GET', '/api/orders/99999999', { token: tokenA });
    assert.equal(missing.status, 404);

    const otherDetail = await request('GET', `/api/orders/${order1.id}`, { token: tokenB });
    assert.equal(otherDetail.status, 404);
    const otherCancel = await request('POST', `/api/orders/${order1.id}/cancel`, {
      token: tokenB,
    });
    assert.equal(otherCancel.status, 404);
    const otherList = await request('GET', '/api/orders', { token: tokenB });
    assert.equal(otherList.status, 200);
    assert.deepEqual(otherList.data.orders, []);
  });

  await step('invalid checkout requests fail and roll back all changes', async () => {
    const empty = await request('POST', '/api/orders/checkout', {
      token: tokenA,
      body: { delivery: makeDelivery() },
    });
    assert.equal(empty.status, 400);
    assert.equal(empty.data.error.message, 'Cart is empty.');

    const badDelivery = await request('POST', '/api/orders/checkout', {
      token: tokenA,
      body: { delivery: makeDelivery({ region: '' }) },
    });
    assert.equal(badDelivery.status, 400);
    assert.match(badDelivery.data.error.message, /delivery\.region/);

    const badPhone = await request('POST', '/api/orders/checkout', {
      token: tokenA,
      body: { delivery: makeDelivery({ phone: 'abc' }) },
    });
    assert.equal(badPhone.status, 400);

    const addP1 = await request('POST', '/api/cart/items', {
      token: tokenA,
      body: { productId: p1.id, quantity: 1 },
    });
    assert.equal(addP1.status, 201);
    const addP3 = await request('POST', '/api/cart/items', {
      token: tokenA,
      body: { productId: p3.id, quantity: 1 },
    });
    assert.equal(addP3.status, 201);

    // Unavailable product: checkout fails after locking; nothing changes.
    await pool.query('UPDATE products SET is_available = FALSE WHERE id = $1', [p3.id]);
    const unavailable = await request('POST', '/api/orders/checkout', {
      token: tokenA,
      body: { delivery: makeDelivery() },
    });
    assert.equal(unavailable.status, 409);
    assert.match(unavailable.data.error.message, /not available/);
    await pool.query('UPDATE products SET is_available = TRUE WHERE id = $1', [p3.id]);

    const p1AfterFail = await getProductFromDb(p1.id);
    const p3AfterFail = await getProductFromDb(p3.id);
    assert.equal(p1AfterFail.stock_quantity, expectedP1StockAfterOrder);
    assert.equal(p3AfterFail.stock_quantity, p3.stockQuantity);

    let cart = await request('GET', '/api/cart', { token: tokenA });
    assert.equal(cart.data.cart.items.length, 2);
    const p1Item = cart.data.cart.items.find((item) => item.productId === p1.id);
    const p1ItemId = p1Item.id;
    const p3ItemId = cart.data.cart.items.find((item) => item.productId === p3.id).id;

    // Insufficient stock: raise cart quantity above current stock.
    const higher = await request('PATCH', `/api/cart/items/${p1ItemId}`, {
      token: tokenA,
      body: { quantity: 3 },
    });
    assert.equal(higher.status, 200);
    await pool.query('UPDATE products SET stock_quantity = 1 WHERE id = $1', [p1.id]);

    const insufficient = await request('POST', '/api/orders/checkout', {
      token: tokenA,
      body: { delivery: makeDelivery() },
    });
    assert.equal(insufficient.status, 409);
    assert.match(insufficient.data.error.message, /Insufficient stock/);

    const p1AfterInsufficient = await getProductFromDb(p1.id);
    const p3AfterInsufficient = await getProductFromDb(p3.id);
    assert.equal(p1AfterInsufficient.stock_quantity, 1);
    assert.equal(p3AfterInsufficient.stock_quantity, p3.stockQuantity);

    const orderCount = await pool.query(
      'SELECT COUNT(*)::int AS total FROM orders WHERE customer_id = $1',
      [customerA.id]
    );
    assert.equal(orderCount.rows[0].total, 1, 'No order should exist after failed checkout');

    cart = await request('GET', '/api/cart', { token: tokenA });
    assert.equal(cart.data.cart.items.length, 2);
    const cartP3 = cart.data.cart.items.find((item) => item.productId === p3.id);
    assert.equal(cartP3.quantity, 1);

    await pool.query('UPDATE products SET stock_quantity = $1 WHERE id = $2', [
      expectedP1StockAfterOrder,
      p1.id,
    ]);

    const removeP1 = await request('DELETE', `/api/cart/items/${p1ItemId}`, { token: tokenA });
    assert.equal(removeP1.status, 200);
    const removeP3 = await request('DELETE', `/api/cart/items/${p3ItemId}`, { token: tokenA });
    assert.equal(removeP3.status, 200);
    assert.deepEqual(removeP3.data.cart.items, []);
  });

  await step('customer can cancel a pending order and stock is restored', async () => {
    const cancel = await request('POST', `/api/orders/${order1.id}/cancel`, {
      token: tokenA,
    });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.data.order.status, 'cancelled');
    assert.equal(cancel.data.order.orderReference, order1.orderReference);
    assert.ok(cancel.data.order.cancelledAt);

    const p1Restored = await getProductFromDb(p1.id);
    const p2Restored = await getProductFromDb(p2.id);
    assert.equal(p1Restored.stock_quantity, p1.stockQuantity);
    assert.equal(p2Restored.stock_quantity, p2.stockQuantity);

    const detail = await request('GET', `/api/orders/${order1.id}`, { token: tokenA });
    assert.equal(detail.data.order.status, 'cancelled');

    const again = await request('POST', `/api/orders/${order1.id}/cancel`, {
      token: tokenA,
    });
    assert.equal(again.status, 409);
    assert.equal(again.data.error.message, 'Order is already cancelled.');

    const payCancelled = await request('POST', '/api/payments/bank-transfer', {
      token: tokenA,
      body: {
        orderId: order1.id,
        bankName: 'Commercial Bank of Ethiopia',
        transactionReference: `TEST-${suffix}`,
      },
    });
    assert.equal(payCancelled.status, 409);
    assert.equal(payCancelled.data.error.message, 'Order is not eligible for payment.');
  });

  await step('cancel is rejected for non-cancellable status and active payments', async () => {
    const add1 = await request('POST', '/api/cart/items', {
      token: tokenA,
      body: { productId: p1.id, quantity: 1 },
    });
    assert.equal(add1.status, 201);
    const checkout2 = await request('POST', '/api/orders/checkout', {
      token: tokenA,
      body: { delivery: makeDelivery() },
    });
    assert.equal(checkout2.status, 201);
    order2 = checkout2.data.order;
    assert.equal(order2.status, 'pending');

    await pool.query("UPDATE orders SET status = 'confirmed' WHERE id = $1", [order2.id]);
    const cancelConfirmed = await request('POST', `/api/orders/${order2.id}/cancel`, {
      token: tokenA,
    });
    assert.equal(cancelConfirmed.status, 409);
    assert.equal(
      cancelConfirmed.data.error.message,
      'Order cannot be cancelled in its current status.'
    );

    const add2 = await request('POST', '/api/cart/items', {
      token: tokenA,
      body: { productId: p1.id, quantity: 1 },
    });
    assert.equal(add2.status, 201);
    const checkout3 = await request('POST', '/api/orders/checkout', {
      token: tokenA,
      body: { delivery: makeDelivery() },
    });
    assert.equal(checkout3.status, 201);
    order3 = checkout3.data.order;

    await pool.query(
      `INSERT INTO payments (
         order_id, customer_id, payment_method, status, amount, currency,
         bank_name, transaction_reference
       )
       VALUES ($1, $2, 'bank_transfer', 'submitted', $3, 'ETB', 'Test Bank', $4)`,
      [order3.id, customerA.id, `${order3.total.toFixed(2)}`, `REF-${suffix}`]
    );

    const cancelWithPayment = await request('POST', `/api/orders/${order3.id}/cancel`, {
      token: tokenA,
    });
    assert.equal(cancelWithPayment.status, 409);
    assert.equal(
      cancelWithPayment.data.error.message,
      'Order has an active or completed payment and cannot be cancelled.'
    );

    const stillPending = await request('GET', `/api/orders/${order3.id}`, { token: tokenA });
    assert.equal(stillPending.data.order.status, 'pending');
  });

  await step('payment approval confirms the order without deducting stock twice', async () => {
    const stockBefore = (await getProductFromDb(p1.id)).stock_quantity;
    const add = await request('POST', '/api/cart/items', {
      token: tokenA,
      body: { productId: p1.id, quantity: 1 },
    });
    assert.equal(add.status, 201);
    const checkout = await request('POST', '/api/orders/checkout', {
      token: tokenA,
      body: { delivery: makeDelivery() },
    });
    assert.equal(checkout.status, 201);
    const order4 = checkout.data.order;
    assert.equal(order4.status, 'pending');

    const afterCheckoutStock = (await getProductFromDb(p1.id)).stock_quantity;
    assert.equal(afterCheckoutStock, stockBefore - 1);

    const bank = await pool.query(
      `INSERT INTO bank_accounts (bank_name, account_holder_name, account_number)
       VALUES ('Task 6B Test Bank', 'Test Holder', $1)
       RETURNING id`,
      [`TEST-${suffix}`]
    );
    testBankAccountId = bank.rows[0].id;

    const admin = await pool.query(
      `INSERT INTO admins (full_name, email, password_hash, is_active)
       VALUES ('Task 6B Test Admin', $1, 'test-only-not-a-login-hash', TRUE)
       RETURNING id`,
      [`task6b.admin.${suffix}@example.test`]
    );
    testAdminId = admin.rows[0].id;

    const transfer = await request('POST', '/api/payments/bank-transfer', {
      token: tokenA,
      body: {
        orderId: order4.id,
        bankName: 'Task 6B Test Bank',
        transactionReference: `BT-${suffix}`,
      },
    });
    assert.equal(transfer.status, 201);
    const payment = transfer.data.payment;
    assert.equal(payment.status, 'submitted');
    assert.equal(payment.amount, order4.total);

    await pool.query(
      `UPDATE payments
       SET receipt_storage_key = $2,
           receipt_mime_type = 'image/png',
           receipt_size_bytes = 1
       WHERE id = $1`,
      [payment.id, `task6b-test-receipt-${suffix}`]
    );

    const approval = await approveManualPayment(payment.id, testAdminId, {
      ipAddress: '127.0.0.1',
    });
    assert.equal(approval.outcome, 'paid');
    assert.equal(approval.payment.status, 'paid');

    const paidOrder = await request('GET', `/api/orders/${order4.id}`, { token: tokenA });
    assert.equal(paidOrder.status, 200);
    assert.equal(paidOrder.data.order.status, 'confirmed');

    const afterApprovalStock = (await getProductFromDb(p1.id)).stock_quantity;
    assert.equal(afterApprovalStock, afterCheckoutStock, 'Stock must not be deducted twice');

    const paymentView = await request('GET', `/api/payments/${payment.id}`, {
      token: tokenA,
    });
    assert.equal(paymentView.status, 200);
    assert.equal(paymentView.data.payment.status, 'paid');

    const summary = await getAdminDashboardSummary();
    assert.ok(summary.summary);
    assert.equal(typeof summary.summary.totalOrders, 'number');
    assert.equal(typeof summary.summary.ordersPendingPayment, 'number');
    assert.ok(summary.summary.totalOrders >= 4);
    assert.ok(summary.summary.verifiedPaidOrders >= 1);
    assert.ok(summary.summary.verifiedRevenue >= order4.total);
    assert.ok(Array.isArray(summary.recentOrders));
  });
} catch {
  // The failing step already logged its message.
  exitCode = 1;
}

await cleanup();
await new Promise((resolve) => server.close(resolve));
await closePool();

console.log('');
console.log(`${passed} passed, ${failed} failed`);
if (failed > 0 || cleanupFailed) {
  exitCode = 1;
}
process.exit(exitCode);
