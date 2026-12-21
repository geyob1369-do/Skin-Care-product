import assert from 'node:assert/strict';
import { once } from 'node:events';
import bcrypt from 'bcryptjs';
import { createApp } from '../app.js';
import { pool, closePool } from '../config/database.js';
import { config } from '../config/env.js';
import { removeReceiptFile } from '../services/receiptStorage.js';

// Integration test for the seller-side Order Management System (Task 7).
// Starts the real Express app and talks to the real local PostgreSQL database.
// Run with: npm run test:admin-orders
// All test rows are deleted, receipt files removed and product stock restored.

const app = createApp();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const adminEmail = `task7.admin.${suffix}@example.test`;
const customerEmail = `task7.customer.${suffix}@example.test`;
const password = 'TestPass123';
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=',
  'base64'
);

let adminToken = null;
let adminId = null;
let customerToken = null;
let customer = null;
let bankAccountId = null;
const testCustomerIds = [];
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
    recipientName: 'Task Seven Buyer',
    phone: '+251933333333',
    region: 'Addis Ababa',
    city: 'Addis Ababa',
    subcity: 'Bole',
    woreda: 'Woreda 07',
    address: 'Bole Road, Building 7, Office 2',
    instructions: 'Call before delivery',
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
    'SELECT id, name, stock_quantity, is_available FROM products WHERE id = $1',
    [id]
  );
  return result.rows[0];
}

async function addCartAndCheckout(productLines, deliveryOverrides = {}) {
  for (const line of productLines) {
    const add = await request('POST', '/api/cart/items', {
      token: customerToken,
      body: { productId: line.productId, quantity: line.quantity },
    });
    assert.equal(add.status, 201, `add cart item ${line.productId}`);
  }
  const checkout = await request('POST', '/api/orders/checkout', {
    token: customerToken,
    body: { delivery: makeDelivery(deliveryOverrides) },
  });
  assert.equal(checkout.status, 201, JSON.stringify(checkout.data));
  return checkout.data.order;
}

async function submitBankTransfer(orderId, reference) {
  const res = await request('POST', '/api/payments/bank-transfer', {
    token: customerToken,
    body: {
      orderId,
      bankName: 'Task 7 Test Bank',
      transactionReference: reference,
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data.payment;
}

async function uploadTestReceipt(paymentId) {
  const form = new FormData();
  form.append('receipt', new Blob([PNG_BYTES], { type: 'image/png' }), 'receipt.png');
  const res = await fetch(`${baseUrl}/api/payments/${paymentId}/receipt`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${customerToken}` },
    body: form,
  });
  const data = await res.json().catch(() => null);
  assert.equal(res.status, 200, JSON.stringify(data));
  return data.payment;
}

async function cleanup() {
  try {
    if (testCustomerIds.length > 0) {
      const receiptRows = await pool.query(
        `SELECT receipt_storage_key FROM payments
         WHERE customer_id = ANY($1::int[]) AND receipt_storage_key IS NOT NULL`,
        [testCustomerIds]
      );
      for (const row of receiptRows.rows) {
        await removeReceiptFile(row.receipt_storage_key);
      }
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

    if (adminId !== null) {
      await pool.query('DELETE FROM admin_audit_logs WHERE admin_id = $1', [adminId]);
      await pool.query('DELETE FROM admins WHERE id = $1', [adminId]);
    }
    if (bankAccountId !== null) {
      await pool.query('DELETE FROM bank_accounts WHERE id = $1', [bankAccountId]);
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
  let order1;
  let order2;
  let order3;
  let payment1;
  let payment2;
  let payment3;
  let expectedDeliveryFee;
  let dbToday;
  let dbTomorrow;
  let dbYesterday;
  let stockAfterOrder1;
  let baselineSummary;
  let baselineTotalOrders;
  let baselinePendingOrders;
  let baselinePendingPaymentOrders;
  let baselineAwaitingReview;
  let baselineBankTransferOrders;
  let baselineOnlineGatewayOrders;
  let baselineUnderReviewOrders;
  let baselineTodayOrders;
  let baselinePastOrders;
  let baselineFutureOrders;

  await step('admin login works and admin order routes reject missing or customer tokens', async () => {
    const health = await request('GET', '/api/health');
    assert.equal(health.status, 200);

    const productRes = await request('GET', '/api/products?limit=100');
    assert.equal(productRes.status, 200);
    products = productRes.data.products.filter(
      (product) => product.isAvailable && product.stockQuantity >= 6
    );
    assert.ok(products.length >= 2, 'Need at least 2 available seeded products');
    p1 = products[0];
    p2 = products[1];
    await snapshotProduct(p1);
    await snapshotProduct(p2);

    const passwordHash = bcrypt.hashSync(password, 10);
    const adminRow = await pool.query(
      `INSERT INTO admins (full_name, email, password_hash, is_active)
       VALUES ('Task Seven Admin', $1, $2, TRUE)
       RETURNING id`,
      [adminEmail, passwordHash]
    );
    adminId = adminRow.rows[0].id;

    const badLogin = await request('POST', '/api/admin/auth/login', {
      body: { email: adminEmail, password: 'wrong-password' },
    });
    assert.equal(badLogin.status, 401);

    const login = await request('POST', '/api/admin/auth/login', {
      body: { email: adminEmail, password },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.admin.email, adminEmail);
    adminToken = login.data.token;
    assert.ok(adminToken);

    const reg = await request('POST', '/api/auth/register', {
      body: {
        fullName: 'Task Seven Buyer',
        email: customerEmail,
        phone: '+251933333333',
        password,
      },
    });
    assert.equal(reg.status, 201);
    customer = reg.data.customer;
    testCustomerIds.push(customer.id);
    customerToken = reg.data.token;
    assert.ok(customerToken);

    const protectedChecks = [
      ['GET', '/api/admin/orders'],
      ['GET', '/api/admin/orders/1'],
      ['GET', '/api/admin/orders/1/payments'],
      ['PATCH', '/api/admin/orders/1/status'],
    ];
    for (const [method, path] of protectedChecks) {
      const noToken = await request(method, path, method === 'PATCH' ? { body: { status: 'processing' } } : {});
      assert.equal(noToken.status, 401, `${method} ${path} without token`);
      const customerAuth = await request(method, path, {
        token: customerToken,
        ...(method === 'PATCH' ? { body: { status: 'processing' } } : {}),
      });
      assert.equal(customerAuth.status, 401, `${method} ${path} with customer token`);
    }

    const adminOnCustomerRoute = await request('GET', '/api/orders', { token: adminToken });
    assert.equal(adminOnCustomerRoute.status, 401);

    const bankCreate = await request('POST', '/api/admin/bank-accounts', {
      token: adminToken,
      body: {
        bankName: 'Task 7 Test Bank',
        accountHolderName: 'Task Seven Store',
        accountNumber: `T7-${suffix}`,
        instructions: 'Use the order reference.',
      },
    });
    assert.equal(bankCreate.status, 201);
    bankAccountId = bankCreate.data.bankAccount.id;
  });

  await step('checkout creates real orders for admin listing tests', async () => {
    expectedDeliveryFee = Number(config.deliveryFee);
    const todayRes = await pool.query(
      "SELECT CURRENT_DATE::text AS today, (CURRENT_DATE + 1)::text AS tomorrow, (CURRENT_DATE - 1)::text AS yesterday"
    );
    dbToday = todayRes.rows[0].today;
    dbTomorrow = todayRes.rows[0].tomorrow;
    dbYesterday = todayRes.rows[0].yesterday;

    // Snapshot pre-existing rows so the test passes even when demo data is seeded.
    const baseSummaryRes = await request('GET', '/api/admin/dashboard/summary', {
      token: adminToken,
    });
    assert.equal(baseSummaryRes.status, 200);
    baselineSummary = baseSummaryRes.data.summary;
    baselineTotalOrders = baselineSummary.totalOrders;
    baselinePendingOrders = (
      await request('GET', '/api/admin/orders?status=pending', { token: adminToken })
    ).data.pagination.total;
    baselinePendingPaymentOrders = baselineSummary.ordersPendingPayment;
    baselineAwaitingReview = (
      await request('GET', '/api/admin/payments/awaiting-review', { token: adminToken })
    ).data.pagination.total;
    baselineBankTransferOrders = (
      await request('GET', '/api/admin/orders?paymentMethod=bank_transfer', { token: adminToken })
    ).data.pagination.total;
    baselineOnlineGatewayOrders = (
      await request('GET', '/api/admin/orders?paymentMethod=online_gateway', { token: adminToken })
    ).data.pagination.total;
    baselineUnderReviewOrders = (
      await request('GET', '/api/admin/orders?paymentStatus=under_review', { token: adminToken })
    ).data.pagination.total;
    baselineTodayOrders = (
      await request('GET', `/api/admin/orders?dateFrom=${dbToday}&dateTo=${dbToday}`, {
        token: adminToken,
      })
    ).data.pagination.total;
    baselineFutureOrders = (
      await request('GET', `/api/admin/orders?dateFrom=${dbTomorrow}`, { token: adminToken })
    ).data.pagination.total;
    baselinePastOrders = (
      await request('GET', `/api/admin/orders?dateTo=${dbYesterday}`, { token: adminToken })
    ).data.pagination.total;

    order1 = await addCartAndCheckout([
      { productId: p1.id, quantity: 2 },
      { productId: p2.id, quantity: 1 },
    ]);
    order2 = await addCartAndCheckout([{ productId: p1.id, quantity: 1 }], {
      recipientName: 'Second Buyer Name',
      phone: '+251944444444',
      region: 'Oromia',
      city: 'Adama',
      subcity: 'Dabe',
      woreda: 'Woreda 02',
      address: 'Adama Main Road, Shop 3',
      instructions: '',
    });
    order3 = await addCartAndCheckout([{ productId: p2.id, quantity: 1 }]);

    stockAfterOrder1 = (await getProductFromDb(p1.id)).stock_quantity;

    assert.equal(order1.status, 'pending');
    assert.equal(order1.items.length, 2);
    assert.equal(order2.delivery.city, 'Adama');
    assert.notEqual(order1.orderReference, order2.orderReference);
    assert.notEqual(order2.orderReference, order3.orderReference);

    const history = await pool.query(
      `SELECT from_status, to_status, changed_by_admin_id
       FROM order_status_history WHERE order_id = $1 ORDER BY id ASC`,
      [order1.id]
    );
    assert.equal(history.rows.length, 1);
    assert.equal(history.rows[0].from_status, null);
    assert.equal(history.rows[0].to_status, 'pending');
    assert.equal(history.rows[0].changed_by_admin_id, null);
  });

  await step('admin lists real orders with pagination, sorting and required fields', async () => {
    const page1 = await request('GET', '/api/admin/orders?page=1&limit=2', {
      token: adminToken,
    });
    assert.equal(page1.status, 200);
    assert.equal(page1.data.orders.length, 2);
    assert.equal(page1.data.pagination.total, baselineTotalOrders + 3);
    assert.equal(page1.data.pagination.totalPages, Math.ceil((baselineTotalOrders + 3) / 2));
    assert.equal(page1.data.orders[0].id, order3.id, 'Newest order should be first');
    assert.equal(page1.data.orders[1].id, order2.id);

    const page2 = await request('GET', '/api/admin/orders?page=2&limit=2', {
      token: adminToken,
    });
    assert.equal(page2.status, 200);
    assert.ok(page2.data.orders.length >= 1);
    assert.equal(page2.data.orders[0].id, order1.id);

    const oldest = await request('GET', '/api/admin/orders?sort=oldest&limit=100', {
      token: adminToken,
    });
    assert.equal(oldest.status, 200);
    const oldestTestIds = oldest.data.orders
      .filter((o) => [order1.id, order2.id, order3.id].includes(o.id))
      .map((o) => o.id);
    assert.deepEqual(oldestTestIds, [order1.id, order2.id, order3.id]);

    const row = page2.data.orders[0];
    assert.equal(row.orderReference, order1.orderReference);
    assert.equal(row.status, 'pending');
    assert.equal(row.customer.fullName, 'Task Seven Buyer');
    assert.equal(row.customer.phone, '+251933333333');
    assert.equal(row.customer.email, customerEmail);
    assert.ok(row.createdAt);
    assert.equal(row.itemCount, 3);
    assert.equal(row.subtotal, order1.subtotal);
    assert.equal(row.deliveryFee, expectedDeliveryFee);
    assert.equal(row.total, order1.total);
    assert.equal(row.payment, null);
    assert.ok(Array.isArray(row.availableStatuses));
    assert.ok(row.availableStatuses.includes('cancelled'));
    assert.ok(!row.availableStatuses.includes('confirmed'));
    assert.ok(!JSON.stringify(row).includes('password'));

    const invalidQueries = [
      'page=0',
      'limit=1000',
      'status=unknown',
      'paymentStatus=unknown',
      'paymentMethod=cash',
      'sort=random',
      'dateFrom=2026-02-30',
      'dateTo=18-12-2026',
      `dateFrom=${dbToday}&dateTo=${dbYesterday}`,
    ];
    for (const query of invalidQueries) {
      const res = await request('GET', `/api/admin/orders?${query}`, { token: adminToken });
      assert.equal(res.status, 400, query);
      assert.ok(res.data.error.message);
    }
  });

  await step('search finds orders by reference, customer name and phone', async () => {
    const byRef = await request(
      'GET',
      `/api/admin/orders?search=${encodeURIComponent(order1.orderReference)}`,
      { token: adminToken }
    );
    assert.equal(byRef.status, 200);
    assert.equal(byRef.data.orders.length, 1);
    assert.equal(byRef.data.orders[0].id, order1.id);

    const byName = await request('GET', '/api/admin/orders?search=Seven%20Buyer', {
      token: adminToken,
    });
    assert.equal(byName.status, 200);
    assert.equal(byName.data.pagination.total, 3);

    const byPhone = await request('GET', '/api/admin/orders?search=933333333', {
      token: adminToken,
    });
    assert.equal(byPhone.status, 200);
    assert.equal(byPhone.data.pagination.total, 3);

    const byOtherPhone = await request('GET', '/api/admin/orders?search=944444444', {
      token: adminToken,
    });
    assert.equal(byOtherPhone.status, 200);
    assert.equal(byOtherPhone.data.pagination.total, 0);

    const noMatch = await request('GET', '/api/admin/orders?search=NO-SUCH-ORDER-ZZZ', {
      token: adminToken,
    });
    assert.equal(noMatch.status, 200);
    assert.equal(noMatch.data.orders.length, 0);
    assert.equal(noMatch.data.pagination.total, 0);

    const literalWildcard = await request('GET', '/api/admin/orders?search=%25', {
      token: adminToken,
    });
    assert.equal(literalWildcard.status, 200);
    assert.equal(literalWildcard.data.pagination.total, 0);
  });

  await step('order details include customer, delivery, items, payments and history', async () => {
    payment1 = await submitBankTransfer(order1.id, `T7-BT-1-${suffix}`);
    const uploaded = await uploadTestReceipt(payment1.id);
    assert.equal(uploaded.status, 'under_review');
    assert.equal(uploaded.hasReceipt, true);

    const detailRes = await request('GET', `/api/admin/orders/${order1.id}`, {
      token: adminToken,
    });
    assert.equal(detailRes.status, 200);
    const detail = detailRes.data.order;
    assert.equal(detail.orderReference, order1.orderReference);
    assert.equal(detail.customer.fullName, 'Task Seven Buyer');
    assert.equal(detail.customer.phone, '+251933333333');
    assert.equal(detail.delivery.recipientName, 'Task Seven Buyer');
    assert.equal(detail.delivery.phone, '+251933333333');
    assert.equal(detail.delivery.region, 'Addis Ababa');
    assert.equal(detail.delivery.city, 'Addis Ababa');
    assert.equal(detail.delivery.subcity, 'Bole');
    assert.equal(detail.delivery.woreda, 'Woreda 07');
    assert.equal(detail.delivery.address, 'Bole Road, Building 7, Office 2');
    assert.equal(detail.delivery.instructions, 'Call before delivery');
    assert.equal(detail.subtotal, order1.subtotal);
    assert.equal(detail.deliveryFee, expectedDeliveryFee);
    assert.equal(detail.total, order1.total);
    assert.equal(detail.items.length, 2);
    const line = detail.items.find((item) => item.productId === p1.id);
    assert.equal(line.productName, p1.name);
    assert.equal(line.unitPrice, p1.price);
    assert.equal(line.quantity, 2);
    assert.equal(line.lineSubtotal, roundMoney(p1.price * 2));
    assert.equal(line.imageUrl, p1.imageUrl);

    assert.equal(detail.payments.length, 1);
    const payment = detail.payments[0];
    assert.equal(payment.id, payment1.id);
    assert.equal(payment.paymentMethod, 'bank_transfer');
    assert.equal(payment.status, 'under_review');
    assert.equal(payment.amount, order1.total);
    assert.equal(payment.bankName, 'Task 7 Test Bank');
    assert.equal(payment.transactionReference, `T7-BT-1-${suffix}`);
    assert.equal(payment.hasReceipt, true);
    assert.ok(payment.receiptUploadedAt);
    assert.ok(payment.createdAt);
    assert.ok(!JSON.stringify(detail).includes('receipt_storage_key'));

    assert.ok(detail.statusHistory.length >= 1);
    assert.equal(detail.statusHistory[0].toStatus, 'pending');
    assert.ok(!detail.availableStatuses.includes('confirmed'));

    const paymentsRes = await request(
      'GET',
      `/api/admin/orders/${order1.id}/payments`,
      { token: adminToken }
    );
    assert.equal(paymentsRes.status, 200);
    assert.equal(paymentsRes.data.orderId, order1.id);
    assert.equal(paymentsRes.data.payments.length, 1);
    assert.ok(Array.isArray(paymentsRes.data.paymentHistory));

    const badId = await request('GET', '/api/admin/orders/not-an-id', {
      token: adminToken,
    });
    assert.equal(badId.status, 400);
    const missing = await request('GET', '/api/admin/orders/99999999', {
      token: adminToken,
    });
    assert.equal(missing.status, 404);
    const missingPayments = await request('GET', '/api/admin/orders/99999999/payments', {
      token: adminToken,
    });
    assert.equal(missingPayments.status, 404);
  });

  await step('filters work by order status, payment status, method and date range', async () => {
    const awaiting = await request('GET', '/api/admin/payments/awaiting-review', {
      token: adminToken,
    });
    assert.equal(awaiting.status, 200);
    assert.equal(awaiting.data.pagination.total, baselineAwaitingReview + 1);
    assert.equal(awaiting.data.payments[0].id, payment1.id);

    const byStatus = await request('GET', '/api/admin/orders?status=pending', {
      token: adminToken,
    });
    assert.equal(byStatus.status, 200);
    assert.equal(byStatus.data.pagination.total, baselinePendingOrders + 3);

    const byPaymentStatus = await request(
      'GET',
      '/api/admin/orders?paymentStatus=under_review',
      { token: adminToken }
    );
    assert.equal(byPaymentStatus.status, 200);
    assert.equal(byPaymentStatus.data.pagination.total, baselineUnderReviewOrders + 1);
    assert.equal(byPaymentStatus.data.orders[0].id, order1.id);
    assert.equal(byPaymentStatus.data.orders[0].payment.status, 'under_review');

    const byMethod = await request(
      'GET',
      '/api/admin/orders?paymentMethod=bank_transfer',
      { token: adminToken }
    );
    assert.equal(byMethod.status, 200);
    assert.equal(byMethod.data.pagination.total, baselineBankTransferOrders + 1);
    assert.equal(byMethod.data.orders[0].id, order1.id);

    const noOnline = await request('GET', '/api/admin/orders?paymentMethod=online_gateway', {
      token: adminToken,
    });
    assert.equal(noOnline.status, 200);
    assert.equal(noOnline.data.pagination.total, baselineOnlineGatewayOrders);

    const combined = await request(
      'GET',
      '/api/admin/orders?status=pending&paymentStatus=under_review&paymentMethod=bank_transfer&search=Seven%20Buyer',
      { token: adminToken }
    );
    assert.equal(combined.status, 200);
    assert.equal(combined.data.pagination.total, 1);
    assert.equal(combined.data.orders[0].id, order1.id);

    const todayRange = await request(
      'GET',
      `/api/admin/orders?dateFrom=${dbToday}&dateTo=${dbToday}`,
      { token: adminToken }
    );
    assert.equal(todayRange.status, 200);
    assert.equal(todayRange.data.pagination.total, baselineTodayOrders + 3);

    const future = await request('GET', `/api/admin/orders?dateFrom=${dbTomorrow}`, {
      token: adminToken,
    });
    assert.equal(future.status, 200);
    assert.equal(future.data.pagination.total, baselineFutureOrders);

    const past = await request('GET', `/api/admin/orders?dateTo=${dbYesterday}`, {
      token: adminToken,
    });
    assert.equal(past.status, 200);
    assert.equal(past.data.pagination.total, baselinePastOrders);
  });

  await step('receipt is private and viewable only with an admin token', async () => {
    const route = `/api/admin/payments/${payment1.id}/receipt`;

    const noToken = await fetch(`${baseUrl}${route}`);
    assert.equal(noToken.status, 401);

    const customerAuth = await fetch(`${baseUrl}${route}`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(customerAuth.status, 401);

    const adminAuth = await fetch(`${baseUrl}${route}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminAuth.status, 200);
    assert.match(adminAuth.headers.get('content-type') || '', /image\/png/);
    assert.match(adminAuth.headers.get('cache-control') || '', /no-store/);
    const buffer = Buffer.from(await adminAuth.arrayBuffer());
    assert.ok(buffer.equals(PNG_BYTES));

    const customerRouteWithAdmin = await fetch(
      `${baseUrl}/api/payments/${payment1.id}/receipt`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(customerRouteWithAdmin.status, 401);

    const paymentsRes = await request(
      'GET',
      `/api/admin/orders/${order1.id}/payments`,
      { token: adminToken }
    );
    assert.ok(
      paymentsRes.data.paymentHistory.some((entry) => entry.action === 'payment.receipt_view'),
      'Receipt view should be recorded in payment verification history'
    );
  });

  await step('invalid order status transitions are rejected', async () => {
    const confirmedTooEarly = await request(
      'PATCH',
      `/api/admin/orders/${order1.id}/status`,
      { token: adminToken, body: { status: 'confirmed' } }
    );
    assert.equal(confirmedTooEarly.status, 409);
    assert.match(confirmedTooEarly.data.error.message, /payment is verified/i);

    for (const status of ['processing', 'shipped', 'delivered', 'pending', 'paid']) {
      const res = await request('PATCH', `/api/admin/orders/${order1.id}/status`, {
        token: adminToken,
        body: { status },
      });
      assert.ok([409, 400].includes(res.status), `${status} should be rejected`);
      assert.ok(res.data.error.message);
    }

    const unknownStatus = await request('PATCH', `/api/admin/orders/${order1.id}/status`, {
      token: adminToken,
      body: { status: 'teleported' },
    });
    assert.equal(unknownStatus.status, 400);

    const missingStatus = await request('PATCH', `/api/admin/orders/${order1.id}/status`, {
      token: adminToken,
      body: { reason: 'no status' },
    });
    assert.equal(missingStatus.status, 400);

    const extraField = await request('PATCH', `/api/admin/orders/${order1.id}/status`, {
      token: adminToken,
      body: { status: 'processing', stockReserved: false },
    });
    assert.equal(extraField.status, 400);

    const stillPending = await request('GET', `/api/admin/orders/${order1.id}`, {
      token: adminToken,
    });
    assert.equal(stillPending.data.order.status, 'pending');
    assert.equal((await getProductFromDb(p1.id)).stock_quantity, stockAfterOrder1);
  });

  await step('approving a valid bank transfer confirms the order without double stock deduction', async () => {
    const p1Before = (await getProductFromDb(p1.id)).stock_quantity;
    const p2Before = (await getProductFromDb(p2.id)).stock_quantity;

    const approve = await request(
      'POST',
      `/api/admin/payments/${payment1.id}/approve`,
      { token: adminToken, body: {} }
    );
    assert.equal(approve.status, 200, JSON.stringify(approve.data));
    assert.equal(approve.data.outcome, 'paid');
    assert.equal(approve.data.payment.status, 'paid');
    assert.equal(approve.data.payment.reviewedBy.id, adminId);
    assert.ok(approve.data.payment.reviewedAt);
    assert.ok(approve.data.payment.verifiedAt);
    assert.equal(approve.data.payment.rejectionReason, null);

    const detail = await request('GET', `/api/admin/orders/${order1.id}`, {
      token: adminToken,
    });
    assert.equal(detail.data.order.status, 'confirmed');
    assert.ok(detail.data.order.availableStatuses.includes('processing'));
    assert.equal(detail.data.order.payments[0].status, 'paid');
    const lastHistory = detail.data.order.statusHistory.at(-1);
    assert.equal(lastHistory.fromStatus, 'pending');
    assert.equal(lastHistory.toStatus, 'confirmed');
    assert.equal(lastHistory.changedBy.id, adminId);
    assert.match(lastHistory.reason, /approved/i);
    assert.ok(
      detail.data.order.paymentHistory.some((entry) => entry.action === 'payment.approve')
    );

    assert.equal(
      (await getProductFromDb(p1.id)).stock_quantity,
      p1Before,
      'p1 stock must not be deducted twice'
    );
    assert.equal(
      (await getProductFromDb(p2.id)).stock_quantity,
      p2Before,
      'p2 stock must not be deducted twice'
    );

    const duplicate = await request(
      'POST',
      `/api/admin/payments/${payment1.id}/approve`,
      { token: adminToken, body: {} }
    );
    assert.equal(duplicate.status, 409);
    assert.match(duplicate.data.error.message, /already been approved/i);
  });

  await step('rejecting an invalid bank transfer stores the reason without changing stock', async () => {
    payment2 = await submitBankTransfer(order2.id, `T7-BT-2-${suffix}`);
    await uploadTestReceipt(payment2.id);
    const stockBefore = (await getProductFromDb(p1.id)).stock_quantity;

    const noReason = await request(
      'POST',
      `/api/admin/payments/${payment2.id}/reject`,
      { token: adminToken, body: {} }
    );
    assert.equal(noReason.status, 400);
    const shortReason = await request(
      'POST',
      `/api/admin/payments/${payment2.id}/reject`,
      { token: adminToken, body: { reason: 'x' } }
    );
    assert.equal(shortReason.status, 400);
    const extraField = await request(
      'POST',
      `/api/admin/payments/${payment2.id}/reject`,
      { token: adminToken, body: { reason: 'Invalid receipt', status: 'paid' } }
    );
    assert.equal(extraField.status, 400);

    const rejectReason = 'Receipt amount does not match the order total.';
    const reject = await request(
      'POST',
      `/api/admin/payments/${payment2.id}/reject`,
      { token: adminToken, body: { reason: rejectReason } }
    );
    assert.equal(reject.status, 200);
    assert.equal(reject.data.payment.status, 'rejected');
    assert.equal(reject.data.payment.rejectionReason, rejectReason);
    assert.equal(reject.data.payment.reviewedBy.id, adminId);
    assert.ok(reject.data.payment.reviewedAt);

    const detail = await request('GET', `/api/admin/orders/${order2.id}`, {
      token: adminToken,
    });
    assert.equal(detail.data.order.status, 'pending', 'Order status must not change on rejection');
    assert.equal(detail.data.order.payments[0].status, 'rejected');
    assert.equal(detail.data.order.payments[0].rejectionReason, rejectReason);
    assert.equal(detail.data.order.availableStatuses.includes('cancelled'), true);
    assert.ok(
      detail.data.order.paymentHistory.some((entry) => entry.action === 'payment.reject')
    );

    assert.equal((await getProductFromDb(p1.id)).stock_quantity, stockBefore);

    const approveRejected = await request(
      'POST',
      `/api/admin/payments/${payment2.id}/approve`,
      { token: adminToken, body: {} }
    );
    assert.equal(approveRejected.status, 409);
    const rejectAgain = await request(
      'POST',
      `/api/admin/payments/${payment2.id}/reject`,
      { token: adminToken, body: { reason: 'Already rejected.' } }
    );
    assert.equal(rejectAgain.status, 409);
  });

  await step('admin moves a confirmed order through processing, shipped and delivered', async () => {
    for (const status of ['processing', 'shipped', 'delivered']) {
      const res = await request('PATCH', `/api/admin/orders/${order1.id}/status`, {
        token: adminToken,
        body: { status },
      });
      assert.equal(res.status, 200, `${status}: ${JSON.stringify(res.data)}`);
      assert.equal(res.data.order.status, status);
      const lastHistory = res.data.order.statusHistory.at(-1);
      assert.equal(lastHistory.toStatus, status);
      assert.equal(lastHistory.changedBy.id, adminId);
    }

    const afterDelivered = await request('GET', `/api/admin/orders/${order1.id}`, {
      token: adminToken,
    });
    assert.deepEqual(afterDelivered.data.order.availableStatuses, []);
    const statuses = afterDelivered.data.order.statusHistory.map((entry) => entry.toStatus);
    assert.deepEqual(statuses, ['pending', 'confirmed', 'processing', 'shipped', 'delivered']);

    const impossibleCancel = await request(
      'PATCH',
      `/api/admin/orders/${order1.id}/status`,
      { token: adminToken, body: { status: 'cancelled' } }
    );
    assert.equal(impossibleCancel.status, 409);

    const revert = await request('PATCH', `/api/admin/orders/${order1.id}/status`, {
      token: adminToken,
      body: { status: 'processing' },
    });
    assert.equal(revert.status, 409);

    const auditRows = await pool.query(
      `SELECT action FROM admin_audit_logs
       WHERE admin_id = $1 AND entity_type = 'order' AND entity_id = $2
       ORDER BY id ASC`,
      [adminId, order1.id]
    );
    assert.equal(auditRows.rows.length, 3);
    assert.ok(auditRows.rows.every((row) => row.action === 'order.status_update'));
  });

  await step('admin cancels an unpaid order, restores stock once and blocks active-payment cancel', async () => {
    const p1BeforeCancel = (await getProductFromDb(p1.id)).stock_quantity;
    assert.equal(p1BeforeCancel, stockAfterOrder1, 'Order 2 item is still reserved');

    const cancel = await request('PATCH', `/api/admin/orders/${order2.id}/status`, {
      token: adminToken,
      body: { status: 'cancelled', reason: 'Customer asked to cancel before payment.' },
    });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.data.order.status, 'cancelled');
    assert.ok(cancel.data.order.cancelledAt);
    assert.deepEqual(cancel.data.order.availableStatuses, []);
    const cancelHistory = cancel.data.order.statusHistory.at(-1);
    assert.equal(cancelHistory.toStatus, 'cancelled');
    assert.equal(cancelHistory.reason, 'Customer asked to cancel before payment.');
    assert.equal((await getProductFromDb(p1.id)).stock_quantity, p1BeforeCancel + 1);

    const cancelAgain = await request('PATCH', `/api/admin/orders/${order2.id}/status`, {
      token: adminToken,
      body: { status: 'cancelled' },
    });
    assert.equal(cancelAgain.status, 409);

    payment3 = await submitBankTransfer(order3.id, `T7-BT-3-${suffix}`);
    const cancelWithActivePayment = await request(
      'PATCH',
      `/api/admin/orders/${order3.id}/status`,
      { token: adminToken, body: { status: 'cancelled' } }
    );
    assert.equal(cancelWithActivePayment.status, 409);
    assert.match(cancelWithActivePayment.data.error.message, /active or completed payment/i);

    const stillPending = await request('GET', `/api/admin/orders/${order3.id}`, {
      token: adminToken,
    });
    assert.equal(stillPending.data.order.status, 'pending');

    const rejectPayment = await request(
      'POST',
      `/api/admin/payments/${payment3.id}/reject`,
      { token: adminToken, body: { reason: 'No receipt uploaded for this transfer.' } }
    );
    assert.equal(rejectPayment.status, 200);
    assert.equal(rejectPayment.data.payment.status, 'rejected');
    assert.equal(rejectPayment.data.payment.rejectionReason, 'No receipt uploaded for this transfer.');
  });

  await step('dashboard statistics and existing admin features reflect real database records', async () => {
    const summaryRes = await request('GET', '/api/admin/dashboard/summary', {
      token: adminToken,
    });
    assert.equal(summaryRes.status, 200);
    const summary = summaryRes.data.summary;
    assert.equal(summary.totalOrders, baselineSummary.totalOrders + 3);
    assert.equal(summary.ordersPending, baselineSummary.ordersPending + 1);
    assert.equal(summary.ordersPendingPayment, baselinePendingPaymentOrders + 1);
    assert.equal(summary.ordersConfirmed, baselineSummary.ordersConfirmed);
    assert.equal(summary.ordersProcessing, baselineSummary.ordersProcessing);
    assert.equal(summary.ordersShipped, baselineSummary.ordersShipped);
    assert.equal(summary.ordersDelivered, baselineSummary.ordersDelivered + 1);
    assert.equal(summary.ordersCancelled, baselineSummary.ordersCancelled + 1);
    assert.equal(summary.paymentsAwaitingReview, baselineSummary.paymentsAwaitingReview);
    assert.equal(summary.pendingPayments, baselineSummary.pendingPayments);
    assert.equal(summary.verifiedPaidOrders, baselineSummary.verifiedPaidOrders + 1);
    assert.equal(
      roundMoney(summary.verifiedRevenue),
      roundMoney(baselineSummary.verifiedRevenue + order1.total)
    );
    assert.ok(summary.totalProducts >= 1);
    assert.ok(summary.totalCustomers >= 1);

    const recentOrder = summaryRes.data.recentOrders.find((row) => row.id === order1.id);
    assert.ok(recentOrder);
    assert.equal(recentOrder.orderReference, order1.orderReference);
    assert.equal(recentOrder.customer.phone, '+251933333333');
    assert.equal(recentOrder.itemCount, 3);
    assert.equal(recentOrder.payment.paymentMethod, 'bank_transfer');
    assert.equal(recentOrder.payment.status, 'paid');

    const recentPayment = summaryRes.data.recentPaymentActivity.find(
      (row) => row.id === payment1.id
    );
    assert.ok(recentPayment);
    assert.equal(recentPayment.status, 'paid');
    assert.equal(recentPayment.verifiedAt !== null, true);

    const awaitingAfter = await request('GET', '/api/admin/payments/awaiting-review', {
      token: adminToken,
    });
    assert.equal(awaitingAfter.status, 200);
    assert.equal(awaitingAfter.data.pagination.total, baselineAwaitingReview);

    const productsRes = await request('GET', '/api/admin/products?limit=5', {
      token: adminToken,
    });
    assert.equal(productsRes.status, 200);
    assert.ok(productsRes.data.products.length >= 1);

    const meRes = await request('GET', '/api/admin/auth/me', { token: adminToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.admin.email, adminEmail);

    const customerOrders = await request('GET', '/api/orders?limit=10', {
      token: customerToken,
    });
    assert.equal(customerOrders.status, 200);
    assert.equal(customerOrders.data.pagination.total, 3);
    const customerOrder1 = customerOrders.data.orders.find((row) => row.id === order1.id);
    assert.equal(customerOrder1.status, 'delivered');

    const adminWithoutToken = await request('GET', '/api/admin/dashboard/summary');
    assert.equal(adminWithoutToken.status, 401);

    const productsPublic = await request('GET', '/api/products?limit=3');
    assert.equal(productsPublic.status, 200);
  });
} catch {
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
