import assert from 'node:assert/strict';
import { once } from 'node:events';
import bcrypt from 'bcryptjs';
import { createApp } from '../app.js';
import { pool, closePool } from '../config/database.js';
import { config } from '../config/env.js';
import { removeReceiptFile } from '../services/receiptStorage.js';

// Integration test for the complete customer workflow added for the academic
// completion task: profile editing, saved addresses, SIMULATED online payments,
// manual bank transfer with receipt upload and admin review, rejection retry,
// and delivery status updates. Runs against the real Express app and the real
// local PostgreSQL database. Run with: npm run test:customer-workflow
// All test rows, receipt files and product stock are restored at the end.

const app = createApp();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const adminEmail = `completion.admin.${suffix}@example.test`;
const customerEmail = `completion.a.${suffix}@example.test`;
const otherEmail = `completion.b.${suffix}@example.test`;
const password = 'TestPass123';
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=',
  'base64'
);

let adminToken = null;
let adminId = null;
let customerToken = null;
let otherToken = null;
const customerIds = [];
let bankAccountId = null;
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
    console.log(`      ${err?.stack || err?.message || err}`);
    throw err;
  }
}

async function request(method, path, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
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

function makeDelivery(overrides = {}) {
  return {
    recipientName: 'Completion Tester',
    phone: '+251922334455',
    region: 'Addis Ababa',
    city: 'Addis Ababa',
    subcity: 'Bole',
    woreda: 'Woreda 05',
    address: 'Bole Road, Building 9, Apartment 3',
    instructions: 'Call on arrival',
    ...overrides,
  };
}

async function snapshotProduct(product) {
  if (productBaseline.has(product.id)) return;
  const result = await pool.query(
    'SELECT stock_quantity, is_available FROM products WHERE id = $1',
    [product.id]
  );
  productBaseline.set(product.id, {
    stockQuantity: result.rows[0].stock_quantity,
    isAvailable: result.rows[0].is_available,
  });
}

async function getStock(productId) {
  const result = await pool.query('SELECT stock_quantity FROM products WHERE id = $1', [productId]);
  return result.rows[0].stock_quantity;
}

async function addCartAndCheckout(token, lines, deliveryOverrides = {}) {
  for (const line of lines) {
    const add = await request('POST', '/api/cart/items', {
      token,
      body: { productId: line.productId, quantity: line.quantity },
    });
    assert.equal(add.status, 201, JSON.stringify(add.data));
  }
  const checkout = await request('POST', '/api/orders/checkout', {
    token,
    body: { delivery: makeDelivery(deliveryOverrides) },
  });
  assert.equal(checkout.status, 201, JSON.stringify(checkout.data));
  return checkout.data.order;
}

async function submitBankTransfer(orderId, reference, { token = customerToken, bankName = 'Completion Demo Bank' } = {}) {
  return request('POST', '/api/payments/bank-transfer', {
    token,
    body: { orderId, bankName, transactionReference: reference },
  });
}

async function uploadReceipt(paymentId, { token = customerToken, bytes = PNG_BYTES, type = 'image/png', name = 'receipt.png' } = {}) {
  const form = new FormData();
  form.append('receipt', new Blob([bytes], { type }), name);
  const res = await fetch(`${baseUrl}/api/payments/${paymentId}/receipt`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

async function cleanup() {
  try {
    if (customerIds.length > 0) {
      const receiptRows = await pool.query(
        `SELECT receipt_storage_key FROM payments
         WHERE customer_id = ANY($1::int[]) AND receipt_storage_key IS NOT NULL`,
        [customerIds]
      );
      for (const row of receiptRows.rows) {
        await removeReceiptFile(row.receipt_storage_key);
      }
      await pool.query(
        `DELETE FROM payment_reconciliation_issues
         WHERE order_id IN (SELECT id FROM orders WHERE customer_id = ANY($1::int[]))`,
        [customerIds]
      );
      await pool.query(
        `DELETE FROM payment_webhook_events
         WHERE payment_id IN (SELECT id FROM payments WHERE customer_id = ANY($1::int[]))`,
        [customerIds]
      );
      await pool.query('DELETE FROM payments WHERE customer_id = ANY($1::int[])', [customerIds]);
      await pool.query('DELETE FROM orders WHERE customer_id = ANY($1::int[])', [customerIds]);
      await pool.query('DELETE FROM carts WHERE customer_id = ANY($1::int[])', [customerIds]);
      await pool.query('DELETE FROM customers WHERE id = ANY($1::int[])', [customerIds]);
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
  let p1;
  let p2;
  let order1;
  let order2;
  let order3;
  let order4;
  let simulatedPayment1;
  let bankPayment;
  let expectedDeliveryFee;
  let stockAfterOrder1;

  await step('setup: admin, bank account and two customers exist', async () => {
    const health = await request('GET', '/api/health');
    assert.equal(health.status, 200);

    const productsRes = await request('GET', '/api/products?limit=100');
    assert.equal(productsRes.status, 200);
    const products = productsRes.data.products.filter(
      (product) => product.isAvailable && product.stockQuantity >= 10
    );
    assert.ok(products.length >= 2, 'Need at least 2 available seeded products with stock');
    p1 = products[0];
    p2 = products[1];
    await snapshotProduct(p1);
    await snapshotProduct(p2);
    expectedDeliveryFee = Number(config.deliveryFee);

    const passwordHash = bcrypt.hashSync(password, 10);
    const adminRow = await pool.query(
      `INSERT INTO admins (full_name, email, password_hash, is_active)
       VALUES ('Completion Admin', $1, $2, TRUE) RETURNING id`,
      [adminEmail, passwordHash]
    );
    adminId = adminRow.rows[0].id;
    const login = await request('POST', '/api/admin/auth/login', {
      body: { email: adminEmail, password },
    });
    assert.equal(login.status, 200);
    adminToken = login.data.token;

    const bank = await request('POST', '/api/admin/bank-accounts', {
      token: adminToken,
      body: {
        bankName: 'Completion Demo Bank',
        accountHolderName: 'Completion Store (DEMO)',
        accountNumber: `CDB-${suffix}`,
        instructions: 'DEMO ACCOUNT - use the order reference as transfer reference.',
      },
    });
    assert.equal(bank.status, 201, JSON.stringify(bank.data));
    bankAccountId = bank.data.bankAccount.id;

    const regA = await request('POST', '/api/auth/register', {
      body: { fullName: 'Completion Alpha', email: customerEmail, phone: '+251911000001', password },
    });
    assert.equal(regA.status, 201);
    customerToken = regA.data.token;
    customerIds.push(regA.data.customer.id);

    const regB = await request('POST', '/api/auth/register', {
      body: { fullName: 'Completion Beta', email: otherEmail, phone: '+251911000002', password },
    });
    assert.equal(regB.status, 201);
    otherToken = regB.data.token;
    customerIds.push(regB.data.customer.id);
  });

  await step('customer profile can be viewed and edited, with validation and auth protection', async () => {
    const noAuth = await request('GET', '/api/users/me');
    assert.equal(noAuth.status, 401);
    const adminOnCustomer = await request('GET', '/api/users/me', { token: adminToken });
    assert.equal(adminOnCustomer.status, 401);

    const me = await request('GET', '/api/users/me', { token: customerToken });
    assert.equal(me.status, 200);
    assert.equal(me.data.customer.email, customerEmail);

    const updated = await request('PATCH', '/api/users/me', {
      token: customerToken,
      body: { fullName: 'Completion Alpha Edited', phone: '+251922000001' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.customer.fullName, 'Completion Alpha Edited');
    assert.equal(updated.data.customer.phone, '+251922000001');

    const after = await request('GET', '/api/users/me', { token: customerToken });
    assert.equal(after.data.customer.fullName, 'Completion Alpha Edited');

    const forbidden = await request('PATCH', '/api/users/me', {
      token: customerToken,
      body: { email: 'hacker@example.test' },
    });
    assert.equal(forbidden.status, 400);
    const badPhone = await request('PATCH', '/api/users/me', {
      token: customerToken,
      body: { phone: 'abc' },
    });
    assert.equal(badPhone.status, 400);
    const empty = await request('PATCH', '/api/users/me', { token: customerToken, body: {} });
    assert.equal(empty.status, 400);

    const badLogin = await request('POST', '/api/auth/login', {
      body: { email: customerEmail, password: 'wrong-password-1' },
    });
    assert.equal(badLogin.status, 401);
    const login = await request('POST', '/api/auth/login', {
      body: { email: customerEmail, password },
    });
    assert.equal(login.status, 200);
    assert.equal(login.data.customer.fullName, 'Completion Alpha Edited');
  });

  await step('saved delivery addresses can be created, edited, set as default and deleted by the owner only', async () => {
    const empty = await request('GET', '/api/users/me/addresses', { token: customerToken });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.data.addresses, []);

    const noAuth = await request('GET', '/api/users/me/addresses');
    assert.equal(noAuth.status, 401);

    const invalid = await request('POST', '/api/users/me/addresses', {
      token: customerToken,
      body: { recipientName: 'X', phone: 'abc', region: 'Addis Ababa' },
    });
    assert.equal(invalid.status, 400);

    const first = await request('POST', '/api/users/me/addresses', {
      token: customerToken,
      body: {
        label: 'Home',
        recipientName: 'Completion Alpha Edited',
        phone: '+251922000001',
        region: 'Addis Ababa',
        city: 'Addis Ababa',
        subcity: 'Bole',
        woreda: 'Woreda 05',
        address: 'Bole Road, Building 9, Apartment 3',
        instructions: 'Gate code 42',
      },
    });
    assert.equal(first.status, 201, JSON.stringify(first.data));
    assert.equal(first.data.address.isDefault, true, 'The first address becomes the default');
    const firstId = first.data.address.id;

    const second = await request('POST', '/api/users/me/addresses', {
      token: customerToken,
      body: {
        label: 'Office',
        recipientName: 'Completion Alpha Edited',
        phone: '+251922000001',
        region: 'Addis Ababa',
        city: 'Addis Ababa',
        subcity: 'Kirkos',
        woreda: 'Woreda 02',
        address: 'Africa Avenue, Office 5',
        isDefault: true,
      },
    });
    assert.equal(second.status, 201, JSON.stringify(second.data));
    assert.equal(second.data.address.isDefault, true);
    const secondId = second.data.address.id;

    const list = await request('GET', '/api/users/me/addresses', { token: customerToken });
    assert.equal(list.data.addresses.length, 2);
    assert.equal(list.data.addresses[0].id, secondId, 'Default address is listed first');
    assert.equal(list.data.addresses[1].isDefault, false);

    const edited = await request('PATCH', `/api/users/me/addresses/${firstId}`, {
      token: customerToken,
      body: { label: 'Family home', instructions: 'Call first' },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.data.address.label, 'Family home');
    assert.equal(edited.data.address.instructions, 'Call first');

    const otherEdit = await request('PATCH', `/api/users/me/addresses/${firstId}`, {
      token: otherToken,
      body: { label: 'Stolen' },
    });
    assert.equal(otherEdit.status, 404);
    const otherDelete = await request('DELETE', `/api/users/me/addresses/${firstId}`, {
      token: otherToken,
    });
    assert.equal(otherDelete.status, 404);

    const deleted = await request('DELETE', `/api/users/me/addresses/${secondId}`, {
      token: customerToken,
    });
    assert.equal(deleted.status, 200);

    const afterDelete = await request('GET', '/api/users/me/addresses', { token: customerToken });
    assert.equal(afterDelete.data.addresses.length, 1);
    assert.equal(afterDelete.data.addresses[0].id, firstId);
    assert.equal(afterDelete.data.addresses[0].isDefault, true, 'Another address becomes default');

    const missing = await request('DELETE', `/api/users/me/addresses/99999999`, {
      token: customerToken,
    });
    assert.equal(missing.status, 404);
  });

  await step('SIMULATED online payment: failed attempt is recorded and a successful retry confirms the order', async () => {
    order1 = await addCartAndCheckout(customerToken, [{ productId: p1.id, quantity: 2 }]);
    stockAfterOrder1 = await getStock(p1.id);
    assert.equal(order1.status, 'pending');
    assert.equal(order1.canPay, true);
    assert.equal(order1.canCancel, true);
    assert.deepEqual(order1.payments, []);
    assert.equal(order1.total, Math.round((order1.subtotal + expectedDeliveryFee) * 100) / 100);

    const initiated = await request('POST', '/api/payments/simulated/initiate', {
      token: customerToken,
      body: { orderId: order1.id },
    });
    assert.equal(initiated.status, 201, JSON.stringify(initiated.data));
    simulatedPayment1 = initiated.data.payment;
    assert.equal(simulatedPayment1.paymentMethod, 'online_gateway');
    assert.equal(simulatedPayment1.provider, 'simulated');
    assert.equal(simulatedPayment1.simulated, true);
    assert.equal(simulatedPayment1.status, 'pending');
    assert.equal(simulatedPayment1.amount, order1.total, 'Amount comes from the order, not the client');
    assert.match(initiated.data.simulation.notice, /SIMULATED PAYMENT/);

    const duplicate = await request('POST', '/api/payments/simulated/initiate', {
      token: customerToken,
      body: { orderId: order1.id },
    });
    assert.equal(duplicate.status, 409);

    const otherCustomer = await request(
      'POST',
      `/api/payments/simulated/${simulatedPayment1.id}/complete`,
      { token: otherToken, body: { result: 'success' } }
    );
    assert.equal(otherCustomer.status, 404);

    const badResult = await request(
      'POST',
      `/api/payments/simulated/${simulatedPayment1.id}/complete`,
      { token: customerToken, body: { result: 'maybe' } }
    );
    assert.equal(badResult.status, 400);

    const failedAttempt = await request(
      'POST',
      `/api/payments/simulated/${simulatedPayment1.id}/complete`,
      { token: customerToken, body: { result: 'failure' } }
    );
    assert.equal(failedAttempt.status, 200, JSON.stringify(failedAttempt.data));
    assert.equal(failedAttempt.data.outcome, 'failed');
    assert.equal(failedAttempt.data.payment.status, 'failed');
    assert.match(failedAttempt.data.payment.statusMessage, /SIMULATED PAYMENT/);
    assert.equal(failedAttempt.data.order.status, 'pending');
    assert.equal(await getStock(p1.id), stockAfterOrder1, 'Failed payment changes no stock');

    const orderAfterFailure = await request('GET', `/api/orders/${order1.id}`, {
      token: customerToken,
    });
    assert.equal(orderAfterFailure.data.order.canPay, true, 'Customer can retry after a failure');
    assert.equal(orderAfterFailure.data.order.payments[0].status, 'failed');

    const retry = await request('POST', '/api/payments/simulated/initiate', {
      token: customerToken,
      body: { orderId: order1.id },
    });
    assert.equal(retry.status, 201, JSON.stringify(retry.data));
    const secondPayment = retry.data.payment;
    assert.notEqual(secondPayment.id, simulatedPayment1.id);

    const success = await request(
      'POST',
      `/api/payments/simulated/${secondPayment.id}/complete`,
      { token: customerToken, body: { result: 'success' } }
    );
    assert.equal(success.status, 200, JSON.stringify(success.data));
    assert.equal(success.data.outcome, 'paid');
    assert.equal(success.data.simulated, true);
    assert.equal(success.data.payment.status, 'paid');
    assert.ok(success.data.payment.verifiedAt);
    assert.match(success.data.payment.gatewayTransactionId, /^SIMTX-/);
    assert.equal(success.data.order.status, 'confirmed');
    assert.equal(await getStock(p1.id), stockAfterOrder1, 'Stock must not be deducted twice');

    const repeat = await request(
      'POST',
      `/api/payments/simulated/${secondPayment.id}/complete`,
      { token: customerToken, body: { result: 'success' } }
    );
    assert.equal(repeat.status, 409);

    const orderAfterSuccess = await request('GET', `/api/orders/${order1.id}`, {
      token: customerToken,
    });
    const detail = orderAfterSuccess.data.order;
    assert.equal(detail.status, 'confirmed');
    assert.equal(detail.canPay, false);
    assert.equal(detail.canCancel, false);
    assert.equal(detail.payment.status, 'paid');
    assert.equal(detail.payment.simulated, true);
    assert.equal(detail.payments.length, 2);
    const lastHistory = detail.statusHistory.at(-1);
    assert.equal(lastHistory.fromStatus, 'pending');
    assert.equal(lastHistory.toStatus, 'confirmed');

    const cancelPaid = await request('POST', `/api/orders/${order1.id}/cancel`, {
      token: customerToken,
    });
    assert.equal(cancelPaid.status, 409);

    const events = await pool.query(
      `SELECT result FROM simulated_payment_events
       WHERE payment_id = $1 ORDER BY id ASC`,
      [secondPayment.id]
    );
    assert.deepEqual(events.rows.map((row) => row.result), ['initiated', 'success']);

    const adminDetail = await request('GET', `/api/admin/orders/${order1.id}`, {
      token: adminToken,
    });
    assert.equal(adminDetail.status, 200);
    const adminPayment = adminDetail.data.order.payments.find((p) => p.id === secondPayment.id);
    assert.equal(adminPayment.provider, 'simulated');
    assert.equal(adminPayment.status, 'paid');
    assert.match(adminPayment.gatewayTransactionId, /^SIMTX-/);

    const adminPayments = await request(
      'GET',
      `/api/admin/payments?search=${encodeURIComponent(order1.orderReference)}`,
      { token: adminToken }
    );
    assert.equal(adminPayments.status, 200);
    assert.equal(adminPayments.data.payments.length, 2);
    assert.ok(adminPayments.data.payments.some((p) => p.simulated === true && p.status === 'paid'));
  });

  await step('manual bank transfer: bank list, receipt upload, private access and admin approval', async () => {
    order2 = await addCartAndCheckout(customerToken, [{ productId: p2.id, quantity: 1 }]);
    const stockAfterCheckout2 = await getStock(p2.id);

    const accounts = await request('GET', '/api/payments/bank-transfer/accounts', {
      token: customerToken,
    });
    assert.equal(accounts.status, 200);
    assert.ok(accounts.data.bankAccounts.some((account) => account.id === bankAccountId));
    assert.ok(accounts.data.bankAccounts.every((account) => !('isActive' in account)));

    const unknownBank = await submitBankTransfer(order2.id, `UNK-${suffix}`, {
      bankName: 'No Such Bank',
    });
    assert.equal(unknownBank.status, 409);

    const submitted = await submitBankTransfer(order2.id, `BT-${suffix}`);
    assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
    bankPayment = submitted.data.payment;
    assert.equal(bankPayment.status, 'submitted');
    assert.equal(bankPayment.amount, order2.total);

    const cancelWithActive = await request('POST', `/api/orders/${order2.id}/cancel`, {
      token: customerToken,
    });
    assert.equal(cancelWithActive.status, 409);

    const approveWithoutReceipt = await request(
      'POST',
      `/api/admin/payments/${bankPayment.id}/approve`,
      { token: adminToken, body: {} }
    );
    assert.equal(approveWithoutReceipt.status, 409);

    const fakeImage = await uploadReceipt(bankPayment.id, {
      bytes: Buffer.from('this is not an image at all, just text'),
    });
    assert.equal(fakeImage.status, 400);

    const uploaded = await uploadReceipt(bankPayment.id);
    assert.equal(uploaded.status, 200, JSON.stringify(uploaded.data));
    assert.equal(uploaded.data.payment.status, 'under_review');
    assert.equal(uploaded.data.payment.hasReceipt, true);
    assert.ok(uploaded.data.payment.receiptUploadedAt);

    const ownReceipt = await fetch(`${baseUrl}/api/payments/${bankPayment.id}/receipt`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(ownReceipt.status, 200);
    assert.ok(Buffer.from(await ownReceipt.arrayBuffer()).equals(PNG_BYTES));

    const otherReceipt = await fetch(`${baseUrl}/api/payments/${bankPayment.id}/receipt`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert.equal(otherReceipt.status, 404);

    const awaiting = await request('GET', '/api/admin/payments/awaiting-review', {
      token: adminToken,
    });
    assert.equal(awaiting.status, 200);
    assert.ok(awaiting.data.payments.some((p) => p.id === bankPayment.id));

    const adminReceipt = await fetch(`${baseUrl}/api/admin/payments/${bankPayment.id}/receipt`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminReceipt.status, 200);
    assert.ok(Buffer.from(await adminReceipt.arrayBuffer()).equals(PNG_BYTES));

    const orderBefore = await request('GET', `/api/orders/${order2.id}`, { token: customerToken });
    assert.equal(orderBefore.data.order.canPay, false);
    assert.equal(orderBefore.data.order.canCancel, false);
    assert.equal(orderBefore.data.order.payments[0].status, 'under_review');
    assert.equal(orderBefore.data.order.payments[0].hasReceipt, true);
    assert.ok(!JSON.stringify(orderBefore.data).includes('receipt_storage_key'));

    const approve = await request('POST', `/api/admin/payments/${bankPayment.id}/approve`, {
      token: adminToken,
      body: {},
    });
    assert.equal(approve.status, 200, JSON.stringify(approve.data));
    assert.equal(approve.data.outcome, 'paid');
    assert.equal(approve.data.payment.status, 'paid');
    assert.equal(approve.data.payment.simulated, false);
    assert.equal(await getStock(p2.id), stockAfterCheckout2, 'Approval must not deduct stock again');

    const orderAfter = await request('GET', `/api/orders/${order2.id}`, { token: customerToken });
    assert.equal(orderAfter.data.order.status, 'confirmed');
    assert.equal(orderAfter.data.order.payment.status, 'paid');
    assert.equal(orderAfter.data.order.statusHistory.at(-1).toStatus, 'confirmed');
  });

  await step('rejected bank transfer shows the reason to the customer and allows a new payment attempt', async () => {
    order3 = await addCartAndCheckout(customerToken, [{ productId: p1.id, quantity: 1 }]);
    const submitted = await submitBankTransfer(order3.id, `BT-REJ-${suffix}`);
    assert.equal(submitted.status, 201);
    const rejectedPayment = submitted.data.payment;
    await uploadReceipt(rejectedPayment.id);

    const noReason = await request(
      'POST',
      `/api/admin/payments/${rejectedPayment.id}/reject`,
      { token: adminToken, body: {} }
    );
    assert.equal(noReason.status, 400);

    const reason = 'Receipt is unreadable. Please upload a clearer photo.';
    const reject = await request('POST', `/api/admin/payments/${rejectedPayment.id}/reject`, {
      token: adminToken,
      body: { reason },
    });
    assert.equal(reject.status, 200);
    assert.equal(reject.data.payment.status, 'rejected');
    assert.equal(reject.data.payment.rejectionReason, reason);

    const detail = await request('GET', `/api/orders/${order3.id}`, { token: customerToken });
    assert.equal(detail.data.order.status, 'pending');
    assert.equal(detail.data.order.canPay, true);
    assert.equal(detail.data.order.canCancel, true);
    assert.equal(detail.data.order.payments[0].status, 'rejected');
    assert.equal(detail.data.order.payments[0].rejectionReason, reason);

    const retry = await submitBankTransfer(order3.id, `BT-RETRY-${suffix}`);
    assert.equal(retry.status, 201, JSON.stringify(retry.data));
    assert.notEqual(retry.data.payment.id, rejectedPayment.id);
    const uploaded = await uploadReceipt(retry.data.payment.id);
    assert.equal(uploaded.status, 200);
    const approve = await request('POST', `/api/admin/payments/${retry.data.payment.id}/approve`, {
      token: adminToken,
      body: {},
    });
    assert.equal(approve.status, 200, JSON.stringify(approve.data));
    assert.equal(approve.data.payment.status, 'paid');

    const after = await request('GET', `/api/orders/${order3.id}`, { token: customerToken });
    assert.equal(after.data.order.status, 'confirmed');
    assert.equal(after.data.order.payments.length, 2);
  });

  await step('customer can cancel an unpaid order after a rejected payment and stock is restored', async () => {
    order4 = await addCartAndCheckout(customerToken, [{ productId: p2.id, quantity: 1 }]);
    const stockAfterCheckout = await getStock(p2.id);
    const submitted = await submitBankTransfer(order4.id, `BT-CANCEL-${suffix}`);
    assert.equal(submitted.status, 201);
    const reject = await request('POST', `/api/admin/payments/${submitted.data.payment.id}/reject`, {
      token: adminToken,
      body: { reason: 'Transfer was not received in the demonstration account.' },
    });
    assert.equal(reject.status, 200);

    const cancel = await request('POST', `/api/orders/${order4.id}/cancel`, {
      token: customerToken,
    });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.data));
    assert.equal(cancel.data.order.status, 'cancelled');
    assert.equal(cancel.data.order.canPay, false);
    assert.equal(cancel.data.order.canCancel, false);
    assert.equal(await getStock(p2.id), stockAfterCheckout + 1);
  });

  await step('admin delivery workflow updates statuses and the customer sees each change', async () => {
    const sequence = ['processing', 'ready_for_delivery', 'out_for_delivery', 'delivered'];
    for (const status of sequence) {
      const res = await request('PATCH', `/api/admin/orders/${order1.id}/status`, {
        token: adminToken,
        body: { status, reason: status === 'out_for_delivery' ? 'Handed to the delivery rider.' : undefined },
      });
      assert.equal(res.status, 200, `${status}: ${JSON.stringify(res.data)}`);
      assert.equal(res.data.order.status, status);
    }

    const invalidBack = await request('PATCH', `/api/admin/orders/${order1.id}/status`, {
      token: adminToken,
      body: { status: 'processing' },
    });
    assert.equal(invalidBack.status, 409);

    const customerView = await request('GET', `/api/orders/${order1.id}`, { token: customerToken });
    assert.equal(customerView.data.order.status, 'delivered');
    const statuses = customerView.data.order.statusHistory.map((entry) => entry.toStatus);
    assert.deepEqual(statuses, [
      'pending',
      'confirmed',
      'processing',
      'ready_for_delivery',
      'out_for_delivery',
      'delivered',
    ]);
    const riderEntry = customerView.data.order.statusHistory.find(
      (entry) => entry.toStatus === 'out_for_delivery'
    );
    assert.equal(riderEntry.reason, 'Handed to the delivery rider.');
    assert.ok(riderEntry.changedBy && riderEntry.changedBy.fullName === 'Completion Admin');

    const list = await request('GET', '/api/orders?limit=10', { token: customerToken });
    const listed = list.data.orders.find((entry) => entry.id === order1.id);
    assert.equal(listed.status, 'delivered');
    assert.equal(listed.payment.status, 'paid');
    assert.equal(listed.payment.simulated, true);

    const summary = await request('GET', '/api/admin/dashboard/summary', { token: adminToken });
    assert.equal(summary.status, 200);
    assert.ok(summary.data.summary.ordersDelivered >= 1);
    assert.equal(typeof summary.data.summary.ordersReadyForDelivery, 'number');
    assert.equal(typeof summary.data.summary.ordersOutForDelivery, 'number');
    assert.ok(summary.data.summary.verifiedRevenue >= order1.total);

    // Customer B still cannot see customer A's order.
    const otherView = await request('GET', `/api/orders/${order1.id}`, { token: otherToken });
    assert.equal(otherView.status, 404);
  });
} catch {
  exitCode = 1;
}

await cleanup();
await new Promise((resolve) => server.close(resolve));
await closePool();

console.log('');
console.log(`${passed} passed, ${failed} failed`);
if (failed > 0 || cleanupFailed) exitCode = 1;
process.exit(exitCode);
