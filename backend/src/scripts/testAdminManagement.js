import assert from 'node:assert/strict';
import { once } from 'node:events';
import bcrypt from 'bcryptjs';
import { createApp } from '../app.js';
import { pool, closePool } from '../config/database.js';
import { removeProductImageByKey, storageKeyFromImageUrl } from '../services/productImageStorage.js';

// Integration test for the seller dashboard features added for the academic
// completion task: category management, product image uploads, customer
// directory and payment records. Runs against the real Express app and the
// real local PostgreSQL database. Run with: npm run test:admin-management
// All test rows, uploaded image files and product stock are cleaned up.

const app = createApp();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const adminEmail = `manage.admin.${suffix}@example.test`;
const customerEmail = `manage.customer.${suffix}@example.test`;
const password = 'TestPass123';
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=',
  'base64'
);

let adminToken = null;
let adminId = null;
let customerToken = null;
let customerId = null;
let categoryId = null;
let productId = null;
let bankAccountId = null;
const uploadedImageKeys = [];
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

async function uploadProductImage(id, { bytes = PNG_BYTES, type = 'image/png', name = 'product.png', isPrimary = undefined } = {}) {
  const form = new FormData();
  form.append('image', new Blob([bytes], { type }), name);
  if (isPrimary !== undefined) form.append('isPrimary', String(isPrimary));
  const res = await fetch(`${baseUrl}/api/admin/products/${id}/images`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: form,
  });
  const data = await res.json().catch(() => null);
  if (data?.image?.imageUrl) {
    const key = storageKeyFromImageUrl(data.image.imageUrl);
    if (key) uploadedImageKeys.push(key);
  }
  return { status: res.status, data };
}

async function cleanup() {
  try {
    if (productId !== null) {
      const images = await pool.query(
        'SELECT image_url FROM product_images WHERE product_id = $1',
        [productId]
      );
      for (const row of images.rows) {
        const key = storageKeyFromImageUrl(row.image_url);
        if (key) await removeProductImageByKey(key);
      }
      await pool.query('DELETE FROM inventory_adjustments WHERE product_id = $1', [productId]);
      await pool.query('DELETE FROM products WHERE id = $1', [productId]);
    }
    for (const key of uploadedImageKeys) {
      await removeProductImageByKey(key);
    }
    if (customerId !== null) {
      await pool.query(
        `DELETE FROM payment_reconciliation_issues
         WHERE order_id IN (SELECT id FROM orders WHERE customer_id = $1)`,
        [customerId]
      );
      await pool.query('DELETE FROM payments WHERE customer_id = $1', [customerId]);
      await pool.query('DELETE FROM orders WHERE customer_id = $1', [customerId]);
      await pool.query('DELETE FROM carts WHERE customer_id = $1', [customerId]);
      await pool.query('DELETE FROM customers WHERE id = $1', [customerId]);
    }
    if (adminId !== null) {
      await pool.query('DELETE FROM admin_audit_logs WHERE admin_id = $1', [adminId]);
      await pool.query('DELETE FROM admins WHERE id = $1', [adminId]);
    }
    if (bankAccountId !== null) {
      await pool.query('DELETE FROM bank_accounts WHERE id = $1', [bankAccountId]);
    }
    if (categoryId !== null) {
      await pool.query('DELETE FROM categories WHERE id = $1', [categoryId]);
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
  await step('admin login and authorization protect the new management endpoints', async () => {
    const passwordHash = bcrypt.hashSync(password, 10);
    const adminRow = await pool.query(
      `INSERT INTO admins (full_name, email, password_hash, is_active)
       VALUES ('Management Admin', $1, $2, TRUE) RETURNING id`,
      [adminEmail, passwordHash]
    );
    adminId = adminRow.rows[0].id;
    const login = await request('POST', '/api/admin/auth/login', {
      body: { email: adminEmail, password },
    });
    assert.equal(login.status, 200);
    adminToken = login.data.token;

    const reg = await request('POST', '/api/auth/register', {
      body: { fullName: 'Management Customer', email: customerEmail, phone: '+251955667788', password },
    });
    assert.equal(reg.status, 201);
    customerToken = reg.data.token;
    customerId = reg.data.customer.id;

    const checks = [
      ['GET', '/api/admin/categories'],
      ['POST', '/api/admin/categories', { name: 'Hack' }],
      ['GET', '/api/admin/customers'],
      ['GET', `/api/admin/customers/${customerId}`],
      ['GET', '/api/admin/payments'],
      ['POST', '/api/admin/products/1/images'],
    ];
    for (const [method, path, body] of checks) {
      const none = await request(method, path, body ? { body } : {});
      assert.equal(none.status, 401, `${method} ${path} without token`);
      const asCustomer = await request(method, path, { token: customerToken, ...(body ? { body } : {}) });
      assert.equal(asCustomer.status, 401, `${method} ${path} with customer token`);
    }

    const adminOnCustomer = await request('GET', '/api/users/me/addresses', { token: adminToken });
    assert.equal(adminOnCustomer.status, 401);
  });

  await step('categories can be created, edited and deleted, but a category with products is protected', async () => {
    const list = await request('GET', '/api/admin/categories', { token: adminToken });
    assert.equal(list.status, 200);
    assert.ok(Array.isArray(list.data.categories));
    assert.ok(list.data.categories.every((category) => typeof category.productCount === 'number'));

    const invalid = await request('POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: 'A' },
    });
    assert.equal(invalid.status, 400);
    const badUrl = await request('POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: 'Bad URL Category', imageUrl: 'javascript:alert(1)' },
    });
    assert.equal(badUrl.status, 400);
    const unknownField = await request('POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: 'Test Category', slug: 'no' },
    });
    assert.equal(unknownField.status, 400);

    const created = await request('POST', '/api/admin/categories', {
      token: adminToken,
      body: {
        name: `Test Category ${suffix.slice(-6)}`,
        description: 'Temporary category for the management test.',
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    categoryId = created.data.category.id;
    assert.equal(created.data.category.productCount, 0);

    const duplicate = await request('POST', '/api/admin/categories', {
      token: adminToken,
      body: { name: created.data.category.name },
    });
    assert.equal(duplicate.status, 409);

    const updated = await request('PATCH', `/api/admin/categories/${categoryId}`, {
      token: adminToken,
      body: { description: 'Updated description', imageUrl: 'https://example.test/category.jpg' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.category.description, 'Updated description');
    assert.equal(updated.data.category.imageUrl, 'https://example.test/category.jpg');

    const publicList = await request('GET', '/api/categories');
    assert.ok(publicList.data.categories.some((category) => category.id === categoryId));

    // Created below and linked to this category so deletion is blocked.
    const product = await request('POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: `Test Product ${suffix.slice(-6)}`,
        description: 'Temporary product for the management test.',
        price: 450.5,
        stockQuantity: 5,
        categoryId,
        rating: 4.2,
      },
    });
    assert.equal(product.status, 201, JSON.stringify(product.data));
    productId = product.data.product.id;

    const blocked = await request('DELETE', `/api/admin/categories/${categoryId}`, {
      token: adminToken,
    });
    assert.equal(blocked.status, 409);
    assert.match(blocked.data.error.message, /still has products/i);

    const counts = await request('GET', '/api/admin/categories', { token: adminToken });
    const withProduct = counts.data.categories.find((category) => category.id === categoryId);
    assert.equal(withProduct.productCount, 1);
  });

  await step('product images can be uploaded, served publicly, reordered and deleted', async () => {
    const first = await uploadProductImage(productId, { isPrimary: false });
    assert.equal(first.status, 201, JSON.stringify(first.data));
    assert.equal(first.data.image.isPrimary, true, 'First image becomes the primary image');
    assert.equal(first.data.product.imageUrl, first.data.image.imageUrl);
    assert.match(first.data.image.imageUrl, /\/api\/product-images\/[0-9a-f-]+\.png$/);

    const publicImage = await fetch(first.data.image.imageUrl);
    assert.equal(publicImage.status, 200);
    assert.match(publicImage.headers.get('content-type') || '', /image\/png/);
    assert.equal(publicImage.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Buffer.from(await publicImage.arrayBuffer()).equals(PNG_BYTES));

    const second = await uploadProductImage(productId, { isPrimary: false });
    assert.equal(second.status, 201, JSON.stringify(second.data));
    assert.equal(second.data.image.isPrimary, false);
    const firstImageId = first.data.image.id;
    const secondImageId = second.data.image.id;

    const setPrimary = await request(
      'PATCH',
      `/api/admin/products/${productId}/images/${secondImageId}/primary`,
      { token: adminToken, body: {} }
    );
    assert.equal(setPrimary.status, 200);
    assert.equal(setPrimary.data.image.isPrimary, true);
    assert.equal(setPrimary.data.product.imageUrl, second.data.image.imageUrl);

    const primaryCount = await pool.query(
      'SELECT COUNT(*)::int AS total FROM product_images WHERE product_id = $1 AND is_primary = TRUE',
      [productId]
    );
    assert.equal(primaryCount.rows[0].total, 1);

    const fake = await uploadProductImage(productId, {
      bytes: Buffer.from('plain text pretending to be an image'),
    });
    assert.equal(fake.status, 400);
    const wrongType = await uploadProductImage(productId, { type: 'application/pdf', name: 'file.pdf' });
    assert.equal(wrongType.status, 400);
    const missingProduct = await uploadProductImage(99999999);
    assert.equal(missingProduct.status, 404);

    const publicProduct = await request('GET', `/api/products/${productId}`);
    assert.equal(publicProduct.status, 200);
    assert.equal(publicProduct.data.product.imageUrl, second.data.image.imageUrl);
    assert.equal(publicProduct.data.product.images.length, 2);

    const deletePrimary = await request(
      'DELETE',
      `/api/admin/products/${productId}/images/${secondImageId}`,
      { token: adminToken }
    );
    assert.equal(deletePrimary.status, 200, JSON.stringify(deletePrimary.data));
    assert.equal(deletePrimary.data.product.images.length, 1);
    assert.equal(deletePrimary.data.product.images[0].id, firstImageId);
    assert.equal(deletePrimary.data.product.images[0].isPrimary, true);
    assert.equal(deletePrimary.data.product.imageUrl, first.data.image.imageUrl);

    const removedFile = await fetch(second.data.image.imageUrl);
    assert.equal(removedFile.status, 404);

    const badPublic = await fetch(`${baseUrl}/api/product-images/not-a-real-file.png`);
    assert.equal(badPublic.status, 404);
    const traversal = await fetch(`${baseUrl}/api/product-images/..%2F..%2F.env`);
    assert.equal(traversal.status, 404);

    const deleteMissing = await request(
      'DELETE',
      `/api/admin/products/${productId}/images/${secondImageId}`,
      { token: adminToken }
    );
    assert.equal(deleteMissing.status, 404);

    const audit = await pool.query(
      `SELECT action FROM admin_audit_logs
       WHERE admin_id = $1 AND entity_type = 'product' AND entity_id = $2
       ORDER BY id ASC`,
      [adminId, productId]
    );
    const actions = audit.rows.map((row) => row.action);
    assert.ok(actions.includes('product.image_upload'));
    assert.ok(actions.includes('product.image_primary'));
    assert.ok(actions.includes('product.image_delete'));
  });

  await step('admin customer directory lists, searches and shows customer details with orders', async () => {
    // Create an order and a simulated payment so the customer has real history.
    const add = await request('POST', '/api/cart/items', {
      token: customerToken,
      body: { productId: productId, quantity: 1 },
    });
    assert.equal(add.status, 201);
    const checkout = await request('POST', '/api/orders/checkout', {
      token: customerToken,
      body: {
        delivery: {
          recipientName: 'Management Customer',
          phone: '+251955667788',
          region: 'Addis Ababa',
          city: 'Addis Ababa',
          subcity: 'Yeka',
          woreda: 'Woreda 09',
          address: 'Yeka Street, Building 4',
        },
      },
    });
    assert.equal(checkout.status, 201, JSON.stringify(checkout.data));
    const order = checkout.data.order;

    const address = await request('POST', '/api/users/me/addresses', {
      token: customerToken,
      body: {
        label: 'Home',
        recipientName: 'Management Customer',
        phone: '+251955667788',
        region: 'Addis Ababa',
        city: 'Addis Ababa',
        subcity: 'Yeka',
        woreda: 'Woreda 09',
        address: 'Yeka Street, Building 4',
      },
    });
    assert.equal(address.status, 201);

    const initiated = await request('POST', '/api/payments/simulated/initiate', {
      token: customerToken,
      body: { orderId: order.id },
    });
    assert.equal(initiated.status, 201);
    const completed = await request(
      'POST',
      `/api/payments/simulated/${initiated.data.payment.id}/complete`,
      { token: customerToken, body: { result: 'success' } }
    );
    assert.equal(completed.status, 200);
    assert.equal(completed.data.order.status, 'confirmed');

    const customers = await request('GET', '/api/admin/customers?limit=10', { token: adminToken });
    assert.equal(customers.status, 200);
    const row = customers.data.customers.find((customer) => customer.id === customerId);
    assert.ok(row, 'New customer is listed');
    assert.equal(row.email, customerEmail);
    assert.equal(row.orderCount, 1);
    assert.equal(row.totalSpent, order.total);
    assert.ok(!JSON.stringify(customers.data).includes('password'));

    const search = await request(
      'GET',
      `/api/admin/customers?search=${encodeURIComponent('Management Customer')}`,
      { token: adminToken }
    );
    assert.equal(search.status, 200);
    assert.ok(search.data.customers.some((customer) => customer.id === customerId));

    const noMatch = await request('GET', '/api/admin/customers?search=NO-SUCH-CUSTOMER-ZZZ', {
      token: adminToken,
    });
    assert.equal(noMatch.data.pagination.total, 0);

    const detail = await request('GET', `/api/admin/customers/${customerId}`, {
      token: adminToken,
    });
    assert.equal(detail.status, 200);
    assert.equal(detail.data.customer.fullName, 'Management Customer');
    assert.equal(detail.data.addresses.length, 1);
    assert.equal(detail.data.addresses[0].label, 'Home');
    assert.equal(detail.data.orders.length, 1);
    assert.equal(detail.data.orders[0].id, order.id);
    assert.equal(detail.data.orders[0].status, 'confirmed');
    assert.equal(detail.data.orders[0].payment.status, 'paid');
    assert.equal(detail.data.orders[0].payment.provider, 'simulated');

    const orders = await request('GET', `/api/admin/customers/${customerId}/orders`, {
      token: adminToken,
    });
    assert.equal(orders.status, 200);
    assert.equal(orders.data.orders.length, 1);

    const missing = await request('GET', '/api/admin/customers/99999999', { token: adminToken });
    assert.equal(missing.status, 404);
    const badId = await request('GET', '/api/admin/customers/not-an-id', { token: adminToken });
    assert.equal(badId.status, 400);
  });

  await step('admin payment records list all payments with filters for manual and simulated payments', async () => {
    const bank = await request('POST', '/api/admin/bank-accounts', {
      token: adminToken,
      body: {
        bankName: `Management Demo Bank ${suffix.slice(-4)}`,
        accountHolderName: 'Management Store (DEMO)',
        accountNumber: `MDB-${suffix}`,
        instructions: 'Demo account only.',
      },
    });
    assert.equal(bank.status, 201);
    bankAccountId = bank.data.bankAccount.id;

    const add = await request('POST', '/api/cart/items', {
      token: customerToken,
      body: { productId: productId, quantity: 1 },
    });
    assert.equal(add.status, 201);
    const checkout = await request('POST', '/api/orders/checkout', {
      token: customerToken,
      body: {
        delivery: {
          recipientName: 'Management Customer',
          phone: '+251955667788',
          region: 'Addis Ababa',
          city: 'Addis Ababa',
          subcity: 'Yeka',
          woreda: 'Woreda 09',
          address: 'Yeka Street, Building 4',
        },
      },
    });
    assert.equal(checkout.status, 201);
    const transfer = await request('POST', '/api/payments/bank-transfer', {
      token: customerToken,
      body: {
        orderId: checkout.data.order.id,
        bankName: bank.data.bankAccount.bankName,
        transactionReference: `MGT-${suffix}`,
      },
    });
    assert.equal(transfer.status, 201, JSON.stringify(transfer.data));

    const all = await request('GET', `/api/admin/payments?search=${encodeURIComponent(customerEmail)}`, {
      token: adminToken,
    });
    assert.equal(all.status, 200);
    assert.equal(all.data.pagination.total, 2);
    assert.equal(all.data.payments.length, 2);
    assert.ok(all.data.payments.some((payment) => payment.simulated === true));
    assert.ok(all.data.payments.some((payment) => payment.simulated === false));
    assert.ok(all.data.payments.every((payment) => payment.customer.email === customerEmail));
    assert.ok(all.data.payments.every((payment) => payment.order.orderReference));

    const byProvider = await request('GET', '/api/admin/payments?provider=simulated', {
      token: adminToken,
    });
    assert.equal(byProvider.status, 200);
    assert.ok(byProvider.data.payments.every((payment) => payment.provider === 'simulated'));

    const byMethod = await request('GET', '/api/admin/payments?paymentMethod=bank_transfer', {
      token: adminToken,
    });
    assert.ok(byMethod.data.payments.every((payment) => payment.paymentMethod === 'bank_transfer'));

    const byStatus = await request('GET', '/api/admin/payments?status=submitted', {
      token: adminToken,
    });
    assert.ok(byStatus.data.payments.every((payment) => payment.status === 'submitted'));

    for (const query of ['status=weird', 'paymentMethod=cash', 'provider=paypal', 'page=0']) {
      const bad = await request('GET', `/api/admin/payments?${query}`, { token: adminToken });
      assert.equal(bad.status, 400, query);
    }

    const single = await request('GET', `/api/admin/payments/${transfer.data.payment.id}`, {
      token: adminToken,
    });
    assert.equal(single.status, 200);
    assert.equal(single.data.payment.simulated, false);
    assert.equal(single.data.payment.bankName, bank.data.bankAccount.bankName);

    const awaiting = await request('GET', '/api/admin/payments/awaiting-review', {
      token: adminToken,
    });
    assert.equal(awaiting.status, 200);
    assert.ok(awaiting.data.payments.some((payment) => payment.id === transfer.data.payment.id));
  });

  await step('public catalog and admin dashboard still reflect the real database', async () => {
    const categories = await request('GET', '/api/categories');
    assert.equal(categories.status, 200);
    assert.ok(categories.data.categories.length >= 1);

    const products = await request('GET', '/api/products?limit=5');
    assert.equal(products.status, 200);
    assert.ok(products.data.products.length >= 1);

    const summary = await request('GET', '/api/admin/dashboard/summary', { token: adminToken });
    assert.equal(summary.status, 200);
    assert.ok(summary.data.summary.totalCustomers >= 1);
    assert.ok(summary.data.summary.totalOrders >= 2);
    assert.ok(summary.data.summary.paymentsAwaitingReview >= 1);
    assert.ok(Array.isArray(summary.data.recentOrders));
    assert.ok(Array.isArray(summary.data.recentPaymentActivity));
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
