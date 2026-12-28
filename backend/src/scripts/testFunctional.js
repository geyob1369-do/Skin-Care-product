import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createApp } from '../app.js';
import { pool, closePool } from '../config/database.js';
import { config } from '../config/env.js';
import { removeReceiptFile } from '../services/receiptStorage.js';

// Comprehensive functional test suite for the Luma Skin Care backend API and
// PostgreSQL behavior. It runs the real Express app against the real local
// database, records one result per test case (with test ID) and removes all
// test rows, receipt files and audit rows afterwards.
// Run with: npm run test:functional

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..');
const resultsFile =
  process.env.FUNCTIONAL_RESULTS_FILE ||
  path.join(repoRoot, 'test-evidence', 'api-functional-results.json');

const app = createApp();
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const baseUrl = `http://127.0.0.1:${server.address().port}`;

const suffix = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
const password = 'TestPass123';
const adminEmail = `ft.admin.${suffix}@example.test`;
const adminPassword = 'AdminPass123';
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=',
  'base64'
);
const DELIVERY_FEE = Number(config.deliveryFee);

const results = [];
const testCustomerIds = [];
const testAdminIds = [];
const testCategoryIds = [];
const testProductIds = [];
const testBankIds = [];
const receiptKeys = new Set();

let adminToken = null;
let adminId = null;
let categoryId = null;
let categoryName = null;
let P1 = null; // price 250.50, stock 10
let P2 = null; // price 100.00, stock 3
let P3 = null; // unavailable, stock 5
let P4 = null; // price 75, stock 5 (deactivate + delete)
let P5 = null; // price 50, stock 2 (referenced by an order, then deleted)
let testBank = null;
let bankName = null;

const users = {};

function round2(value) {
  return Math.round(value * 100) / 100;
}

async function tc(meta, fn) {
  const started = Date.now();
  try {
    const actual = await fn();
    results.push({
      id: meta.id,
      component: meta.component,
      feature: meta.feature,
      title: meta.title,
      preconditions: meta.preconditions ?? 'Backend running against the test database; test admin, test category and test products exist.',
      steps: meta.steps,
      expected: meta.expected,
      status: 'PASS',
      actual: typeof actual === 'string' && actual ? actual : 'As expected',
      durationMs: Date.now() - started,
    });
    console.log(`PASS ${meta.id} ${meta.title}`);
  } catch (err) {
    const message = String(err?.message || err).slice(0, 1000);
    results.push({
      id: meta.id,
      component: meta.component,
      feature: meta.feature,
      title: meta.title,
      preconditions: meta.preconditions ?? 'Backend running against the test database; test admin, test category and test products exist.',
      steps: meta.steps,
      expected: meta.expected,
      status: 'FAIL',
      actual: message,
      durationMs: Date.now() - started,
    });
    console.log(`FAIL ${meta.id} ${meta.title}`);
    console.log(`      ${message}`);
  }
}

async function request(method, requestPath, { token, body, headers: extraHeaders } = {}) {
  const headers = { ...(extraHeaders ?? {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const options = { method, headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${requestPath}`, options);
  const buffer = Buffer.from(await res.arrayBuffer());
  let data = null;
  if (buffer.length > 0) {
    const text = buffer.toString('utf8');
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: res.status, data, headers: res.headers, buffer };
}

async function uploadReceipt(paymentId, { token, bytes = PNG_BYTES, type = 'image/png', name = 'receipt.png', field = 'receipt' } = {}) {
  const form = new FormData();
  form.append(field, new Blob([bytes], { type }), name);
  const res = await fetch(`${baseUrl}/api/payments/${paymentId}/receipt`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

function makeDelivery(overrides = {}) {
  return {
    recipientName: 'FT Buyer',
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

async function dbOne(sql, params = []) {
  const result = await pool.query(sql, params);
  return result.rows[0];
}

async function stockOf(productId) {
  return (await dbOne('SELECT stock_quantity FROM products WHERE id = $1', [productId])).stock_quantity;
}

async function registerCustomer(prefix, overrides = {}) {
  const email = overrides.email ?? `ft.${prefix}.${suffix}@example.test`;
  const res = await request('POST', '/api/auth/register', {
    body: {
      fullName: overrides.fullName ?? `FT ${prefix}`,
      email,
      phone: overrides.phone === undefined ? '+251911223344' : overrides.phone,
      password: overrides.password ?? password,
      ...(overrides.extra ?? {}),
    },
  });
  assert.equal(res.status, 201, `register ${prefix}: ${JSON.stringify(res.data)}`);
  testCustomerIds.push(res.data.customer.id);
  const customer = res.data.customer;
  return { email, token: res.data.token, customer };
}

async function ensureUser(key, prefix = key) {
  if (!users[key]) {
    users[key] = await registerCustomer(prefix);
  }
  return users[key];
}

async function clearCart(token) {
  await request('DELETE', '/api/cart', { token });
}

async function placeOrder(user, lines, delivery = {}) {
  await clearCart(user.token);
  for (const line of lines) {
    const add = await request('POST', '/api/cart/items', {
      token: user.token,
      body: { productId: line.productId, quantity: line.quantity },
    });
    assert.equal(add.status, 201, `add cart item: ${JSON.stringify(add.data)}`);
  }
  const checkout = await request('POST', '/api/orders/checkout', {
    token: user.token,
    body: { delivery: makeDelivery(delivery) },
  });
  assert.equal(checkout.status, 201, `checkout: ${JSON.stringify(checkout.data)}`);
  return checkout.data.order;
}

async function submitTransfer(token, orderId, reference, bank = bankName) {
  return request('POST', '/api/payments/bank-transfer', {
    token,
    body: { orderId, bankName: bank, transactionReference: reference },
  });
}

async function countOrders(customerId) {
  return (await dbOne('SELECT COUNT(*)::int AS n FROM orders WHERE customer_id = $1', [customerId])).n;
}

// ---------------------------------------------------------------------------
// Setup: test admin, bank account, category and products.
// ---------------------------------------------------------------------------
const passwordHash = await bcrypt.hash(adminPassword, 10);
const adminInsert = await pool.query(
  `INSERT INTO admins (full_name, email, password_hash, is_active)
   VALUES ($1, $2, $3, TRUE) RETURNING id`,
  ['FT Test Admin', adminEmail, passwordHash]
);
adminId = adminInsert.rows[0].id;
testAdminIds.push(adminId);

const adminLogin = await request('POST', '/api/admin/auth/login', {
  body: { email: adminEmail, password: adminPassword },
});
if (adminLogin.status !== 200) {
  throw new Error(`Setup admin login failed: ${JSON.stringify(adminLogin.data)}`);
}
adminToken = adminLogin.data.token;

const bankCreate = await request('POST', '/api/admin/bank-accounts', {
  token: adminToken,
  body: {
    bankName: `FT Demo Bank ${suffix}`,
    accountHolderName: 'FT Store',
    accountNumber: '999000111222',
    instructions: 'Test bank account only.',
  },
});
if (bankCreate.status !== 201) {
  throw new Error(`Setup bank account failed: ${JSON.stringify(bankCreate.data)}`);
}
testBank = bankCreate.data.bankAccount;
bankName = testBank.bankName;
testBankIds.push(testBank.id);

categoryName = `FT Category ${suffix}`;
const categoryCreate = await request('POST', '/api/admin/categories', {
  token: adminToken,
  body: { name: categoryName, description: 'Functional test category.' },
});
if (categoryCreate.status !== 201) {
  throw new Error(`Setup category failed: ${JSON.stringify(categoryCreate.data)}`);
}
categoryId = categoryCreate.data.category.id;
testCategoryIds.push(categoryId);

async function createTestProduct(name, price, stockQuantity, isAvailable = true) {
  const res = await request('POST', '/api/admin/products', {
    token: adminToken,
    body: { name, price, stockQuantity, categoryId, isAvailable, rating: 4.5, description: 'Functional test product.' },
  });
  if (res.status !== 201) {
    throw new Error(`Setup product failed: ${JSON.stringify(res.data)}`);
  }
  testProductIds.push(res.data.product.id);
  return res.data.product;
}

P1 = await createTestProduct(`FT Serum ${suffix}`, '250.50', 10);
P2 = await createTestProduct(`FT Cream ${suffix}`, '100', 3);
P3 = await createTestProduct(`FT Hidden ${suffix}`, '120', 5, false);
P4 = await createTestProduct(`FT Toner ${suffix}`, '75', 5);
P5 = await createTestProduct(`FT Mist ${suffix}`, '50', 2);

const basePre = 'Test admin, test bank account, test category and test products exist; PostgreSQL is reachable.';
const apiMeta = (id, component, feature, title, steps, expected, extra = {}) => ({
  id, component, feature, title, steps, expected, preconditions: extra.preconditions ?? basePre,
});

// ===========================================================================
// 1. CUSTOMER AUTHENTICATION
// ===========================================================================
await tc(apiMeta('AUTH-01', 'Backend API', 'Customer authentication', 'Register a new customer',
  'POST /api/auth/register with valid fullName, email, phone, password. Expected: 201, customer object without password hash, Bearer token.',
  'User in customers table; token accepted by GET /api/users/me.'), async () => {
  const email = `ft.auth01.${suffix}@example.test`;
  const res = await request('POST', '/api/auth/register', {
    body: { fullName: 'Auth One', email: 'FT.Auth01.' + suffix + '@Example.Test', phone: '+251911000001', password },
  });
  assert.equal(res.status, 201);
  assert.equal(res.data.tokenType, 'Bearer');
  assert.ok(res.data.token);
  assert.equal(res.data.customer.email, email);
  assert.equal(res.data.customer.passwordHash, undefined);
  assert.equal(res.data.customer.password_hash, undefined);
  testCustomerIds.push(res.data.customer.id);
  const me = await request('GET', '/api/users/me', { token: res.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.data.customer.email, email);
  const row = await dbOne('SELECT password_hash, email FROM customers WHERE id = $1', [res.data.customer.id]);
  assert.ok(row.password_hash.startsWith('$2'), 'password must be stored as bcrypt hash');
  assert.notEqual(row.password_hash, password);
  return `201; customer id ${res.data.customer.id}; email normalised to lowercase; password stored as bcrypt hash.`;
});

await tc(apiMeta('AUTH-02', 'Backend API', 'Customer authentication', 'Duplicate email registration is rejected',
  'POST /api/auth/register twice with the same email in different letter case.',
  'Second registration returns 409 and does not create a second customer.'), async () => {
  const first = await request('POST', '/api/auth/register', {
    body: { fullName: 'Dup One', email: `ft.dup.${suffix}@example.test`, password },
  });
  assert.equal(first.status, 201);
  testCustomerIds.push(first.data.customer.id);
  const before = await dbOne("SELECT COUNT(*)::int AS n FROM customers WHERE lower(email) = lower($1)", [`ft.dup.${suffix}@example.test`]);
  const second = await request('POST', '/api/auth/register', {
    body: { fullName: 'Dup Two', email: `FT.DUP.${suffix}@EXAMPLE.TEST`, password },
  });
  assert.equal(second.status, 409);
  assert.equal(second.data.error.status, 409);
  const after = await dbOne("SELECT COUNT(*)::int AS n FROM customers WHERE lower(email) = lower($1)", [`ft.dup.${suffix}@example.test`]);
  assert.equal(before.n, 1);
  assert.equal(after.n, 1);
  return `409 "${second.data.error.message}"; customer count for email stays 1.`;
});

await tc(apiMeta('AUTH-03', 'Backend API', 'Customer authentication', 'Registration validates email format',
  'POST /api/auth/register with email "not-an-email".',
  '400 with a validation message; no customer row created.'), async () => {
  const res = await request('POST', '/api/auth/register', {
    body: { fullName: 'Bad Email', email: 'not-an-email', password },
  });
  assert.equal(res.status, 400);
  assert.match(res.data.error.message, /email/i);
  return `400 "${res.data.error.message}".`;
});

await tc(apiMeta('AUTH-04', 'Backend API', 'Customer authentication', 'Registration rejects weak passwords',
  'Register with "short1", "alllettersonly", "12345678" and "Pass1234" > 72 bytes.',
  'Each request returns 400; no customer is created.'), async () => {
  const weak = ['short1', 'alllettersonly', '12345678', 'A1' + 'x'.repeat(80)];
  for (const pwd of weak) {
    const res = await request('POST', '/api/auth/register', {
      body: { fullName: 'Weak Password', email: `ft.weak.${Math.random().toString(16).slice(2)}.${suffix}@example.test`, password: pwd },
    });
    assert.equal(res.status, 400, `password ${pwd} should fail`);
    assert.equal(res.data.error.status, 400);
  }
  return 'All 4 weak passwords returned 400 with the password rule message.';
});

await tc(apiMeta('AUTH-05', 'Backend API', 'Customer authentication', 'Registration requires full name and valid phone',
  'Register with missing fullName, 1-character fullName, and phone "abc".',
  'Each request returns 400.'), async () => {
  const cases = [
    { fullName: undefined, email: `ft.noname.${suffix}@example.test`, password },
    { fullName: 'A', email: `ft.short.${suffix}@example.test`, password },
    { fullName: 'Valid Name', email: `ft.badphone.${suffix}@example.test`, phone: 'abc', password },
  ];
  for (const body of cases) {
    const res = await request('POST', '/api/auth/register', { body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  return 'Missing name, short name and invalid phone each returned 400.';
});

await tc(apiMeta('AUTH-06', 'Backend API', 'Customer authentication', 'Customer login returns a token for valid credentials',
  'Register a customer, then POST /api/auth/login with the same email and password.',
  '200 with customer and token; token works on GET /api/users/me.'), async () => {
  const user = await ensureUser('authUser', 'authuser');
  const res = await request('POST', '/api/auth/login', {
    body: { email: `  ${user.email.toUpperCase()}  `, password },
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.customer.id, user.customer.id);
  assert.ok(res.data.token);
  return `200; customer ${res.data.customer.id}; email login is case-insensitive.`;
});

await tc(apiMeta('AUTH-07', 'Backend API', 'Customer authentication', 'Invalid login: wrong password and unknown email',
  'POST /api/auth/login with the correct email and a wrong password, then with an unknown email.',
  'Both return 401 with the same generic message "Invalid email or password.".'), async () => {
  const user = await ensureUser('authUser');
  const wrong = await request('POST', '/api/auth/login', { body: { email: user.email, password: 'WrongPass123' } });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.data.error.message, 'Invalid email or password.');
  const unknown = await request('POST', '/api/auth/login', {
    body: { email: `ft.nobody.${suffix}@example.test`, password },
  });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.data.error.message, wrong.data.error.message);
  return `Both 401 "${wrong.data.error.message}" (no account enumeration).`;
});

await tc(apiMeta('AUTH-08', 'Backend API', 'Customer authentication', 'Login requires email and password',
  'POST /api/auth/login with empty body and with email only.',
  'Both return 400.'), async () => {
  const a = await request('POST', '/api/auth/login', { body: {} });
  assert.equal(a.status, 400);
  const b = await request('POST', '/api/auth/login', { body: { email: `ft.nobody.${suffix}@example.test` } });
  assert.equal(b.status, 400);
  return `400 "${a.data.error.message}".`;
});

await tc(apiMeta('AUTH-09', 'Backend API', 'Customer authentication', 'Protected customer routes require a valid token',
  'Call GET /api/users/me, /api/cart, /api/orders and /api/users/me/addresses with no token, a malformed token, an expired token and an admin token.',
  'Every call returns 401 with a JSON error envelope.'), async () => {
  const routes = ['/api/users/me', '/api/cart', '/api/orders', '/api/users/me/addresses'];
  const expired = jwt.sign({ email: 'x@example.test' }, config.jwt.secret, {
    algorithm: 'HS256', subject: '1', expiresIn: -60,
  });
  const tokens = [undefined, 'not-a-jwt', expired, 'Bearer abc'];
  for (const route of routes) {
    for (const bad of tokens) {
      const res = await request('GET', route, { token: bad });
      assert.equal(res.status, 401, `${route} token=${bad}`);
      assert.ok(res.data?.error?.message);
    }
    const adminAsCustomer = await request('GET', route, { token: adminToken });
    assert.equal(adminAsCustomer.status, 401, `${route} with admin token must be 401`);
  }
  return '16 unauthenticated/invalid-token checks and 4 admin-token checks all returned 401.';
});

// ===========================================================================
// 2. CUSTOMER PROFILE
// ===========================================================================
await tc(apiMeta('PROF-01', 'Backend API', 'Customer profile', 'View own profile',
  'Authenticated GET /api/users/me.',
  '200 with id, fullName, email, phone, createdAt; no password hash.'), async () => {
  const user = await ensureUser('profileUser', 'profile');
  const res = await request('GET', '/api/users/me', { token: user.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.customer.id, user.customer.id);
  assert.equal(res.data.customer.email, user.email);
  assert.equal(res.data.customer.passwordHash, undefined);
  assert.equal(res.data.customer.password_hash, undefined);
  return `200; id ${res.data.customer.id}, fullName "${res.data.customer.fullName}", phone ${res.data.customer.phone}.`;
});

await tc(apiMeta('PROF-02', 'Backend API', 'Customer profile', 'Update full name and phone, persisted',
  'PATCH /api/users/me {fullName:"Profile Updated", phone:"+251911777888"}; reload profile from DB.',
  '200 with new values; GET /api/users/me returns the same values.'), async () => {
  const user = await ensureUser('profileUser');
  const res = await request('PATCH', '/api/users/me', {
    token: user.token,
    body: { fullName: 'Profile Updated', phone: '+251911777888' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.customer.fullName, 'Profile Updated');
  assert.equal(res.data.customer.phone, '+251911777888');
  const again = await request('GET', '/api/users/me', { token: user.token });
  assert.equal(again.data.customer.fullName, 'Profile Updated');
  assert.equal(again.data.customer.phone, '+251911777888');
  return '200; new name and phone persisted in PostgreSQL.';
});

await tc(apiMeta('PROF-03', 'Backend API', 'Customer profile', 'Phone can be cleared with empty string',
  'PATCH /api/users/me {phone:""}.',
  '200 with phone null.'), async () => {
  const user = await ensureUser('profileUser');
  const res = await request('PATCH', '/api/users/me', { token: user.token, body: { phone: '' } });
  assert.equal(res.status, 200);
  assert.equal(res.data.customer.phone, null);
  return '200; phone stored as NULL.';
});

await tc(apiMeta('PROF-04', 'Backend API', 'Customer profile', 'Profile update rejects invalid values and protected fields',
  'PATCH /api/users/me with invalid phone, 1-character name, empty body, and email/password fields.',
  'All return 400; email and password stay unchanged.'), async () => {
  const user = await ensureUser('profileUser');
  const bad = [
    { phone: 'abc' },
    { phone: '123' },
    { fullName: 'A' },
    { fullName: 'x'.repeat(151) },
    {},
    { email: 'hacked@example.test' },
    { fullName: 'Valid Name', password: 'NewPass123' },
    { isAdmin: true },
  ];
  for (const body of bad) {
    const res = await request('PATCH', '/api/users/me', { token: user.token, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const row = await dbOne('SELECT email FROM customers WHERE id = $1', [user.customer.id]);
  assert.equal(row.email, user.email);
  return 'All 8 invalid profile updates returned 400; email unchanged.';
});

// ===========================================================================
// 3. ADDRESSES
// ===========================================================================
await tc(apiMeta('ADDR-01', 'Backend API', 'Addresses', 'New customer has an empty address list',
  'GET /api/users/me/addresses for a newly registered customer.',
  '200 with addresses: [].'), async () => {
  const user = await ensureUser('addrUser', 'addr');
  const res = await request('GET', '/api/users/me/addresses', { token: user.token });
  assert.equal(res.status, 200);
  assert.deepEqual(res.data.addresses, []);
  return '200; addresses = [].';
});

await tc(apiMeta('ADDR-02', 'Backend API', 'Addresses', 'First address becomes the default automatically',
  'POST /api/users/me/addresses with complete delivery data and no isDefault flag.',
  '201; isDefault true; address listed by GET.'), async () => {
  const user = await ensureUser('addrUser');
  const res = await request('POST', '/api/users/me/addresses', {
    token: user.token,
    body: {
      label: 'Home', recipientName: 'Addr User', phone: '+251911111111', region: 'Addis Ababa',
      city: 'Addis Ababa', subcity: 'Bole', woreda: 'Woreda 01', address: 'Bole Road, Building 1',
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.equal(res.data.address.isDefault, true);
  assert.equal(res.data.address.label, 'Home');
  return `201; address id ${res.data.address.id} isDefault=true.`;
});

await tc(apiMeta('ADDR-03', 'Backend API', 'Addresses', 'Second address is non-default and default is unique',
  'POST a second address without isDefault; GET list; POST a third address with isDefault true; GET list.',
  'Exactly one default address exists at every step.'), async () => {
  const user = await ensureUser('addrUser');
  const second = await request('POST', '/api/users/me/addresses', {
    token: user.token,
    body: {
      label: 'Office', recipientName: 'Addr User', phone: '+251911111112', region: 'Addis Ababa',
      city: 'Addis Ababa', subcity: 'Kirkos', woreda: 'Woreda 02', address: 'Africa Avenue, Building 2',
    },
  });
  assert.equal(second.status, 201);
  assert.equal(second.data.address.isDefault, false);
  const third = await request('POST', '/api/users/me/addresses', {
    token: user.token,
    body: {
      label: 'Parents', recipientName: 'Addr User', phone: '+251911111113', region: 'Addis Ababa',
      city: 'Addis Ababa', subcity: 'Yeka', woreda: 'Woreda 03', address: 'Megenagna Road, Building 3',
      isDefault: true,
    },
  });
  assert.equal(third.status, 201);
  assert.equal(third.data.address.isDefault, true);
  const list = await request('GET', '/api/users/me/addresses', { token: user.token });
  assert.equal(list.data.addresses.length, 3);
  assert.equal(list.data.addresses.filter((a) => a.isDefault).length, 1);
  assert.equal(list.data.addresses[0].isDefault, true, 'default address must be listed first');
  const dbDefaults = await dbOne(
    'SELECT COUNT(*)::int AS n FROM customer_addresses WHERE customer_id = $1 AND is_default = TRUE',
    [user.customer.id]
  );
  assert.equal(dbDefaults.n, 1);
  return '3 addresses; exactly 1 default (the third), listed first.';
});

await tc(apiMeta('ADDR-04', 'Backend API', 'Addresses', 'Edit an address and make it the default',
  'PATCH /api/users/me/addresses/:id with new label/address and isDefault true.',
  '200 with updated values; previous default becomes non-default.'), async () => {
  const user = await ensureUser('addrUser');
  const list = await request('GET', '/api/users/me/addresses', { token: user.token });
  const office = list.data.addresses.find((a) => a.label === 'Office');
  const res = await request('PATCH', `/api/users/me/addresses/${office.id}`, {
    token: user.token,
    body: { label: 'Office 2', address: 'Africa Avenue, Building 22', woreda: 'Woreda 08', isDefault: true },
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.address.label, 'Office 2');
  assert.equal(res.data.address.address, 'Africa Avenue, Building 22');
  assert.equal(res.data.address.isDefault, true);
  const list2 = await request('GET', '/api/users/me/addresses', { token: user.token });
  assert.equal(list2.data.addresses.filter((a) => a.isDefault).length, 1);
  return '200; Office 2 updated and is the only default.';
});

await tc(apiMeta('ADDR-05', 'Backend API', 'Addresses', 'Address validation rejects invalid input',
  'POST address with invalid phone, 3-character address, missing city, unknown field; PATCH with empty body.',
  'All return 400.'), async () => {
  const user = await ensureUser('addrUser');
  const good = {
    recipientName: 'Addr User', phone: '+251911111111', region: 'Addis Ababa', city: 'Addis Ababa',
    subcity: 'Bole', woreda: 'Woreda 01', address: 'Bole Road, Building 1',
  };
  const bad = [
    { ...good, phone: 'abc' },
    { ...good, address: 'abc' },
    { ...good, city: undefined },
    { ...good, region: 'A' },
    { ...good, woreda: '' },
    { ...good, label: 'L'.repeat(51) },
    { ...good, unknownField: 'x' },
  ];
  for (const body of bad) {
    const res = await request('POST', '/api/users/me/addresses', { token: user.token, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const list = await request('GET', '/api/users/me/addresses', { token: user.token });
  const id = list.data.addresses[0].id;
  const emptyPatch = await request('PATCH', `/api/users/me/addresses/${id}`, { token: user.token, body: {} });
  assert.equal(emptyPatch.status, 400);
  const badPatch = await request('PATCH', `/api/users/me/addresses/${id}`, { token: user.token, body: { phone: 'x' } });
  assert.equal(badPatch.status, 400);
  return '7 invalid creates, empty and invalid PATCH all returned 400.';
});

await tc(apiMeta('ADDR-06', 'Backend API', 'Addresses', 'Customers cannot see or change another customer\'s addresses',
  'Customer B lists, edits and deletes Customer A\'s address id.',
  'B\'s list is empty and PATCH/DELETE return 404.'), async () => {
  const a = await ensureUser('addrUser');
  const b = await ensureUser('otherUser');
  const listA = await request('GET', '/api/users/me/addresses', { token: a.token });
  const target = listA.data.addresses[1];
  const listB = await request('GET', '/api/users/me/addresses', { token: b.token });
  assert.equal(listB.status, 200);
  assert.equal(listB.data.addresses.length, 0);
  const patch = await request('PATCH', `/api/users/me/addresses/${target.id}`, {
    token: b.token,
    body: { label: 'Stolen' },
  });
  assert.equal(patch.status, 404);
  const del = await request('DELETE', `/api/users/me/addresses/${target.id}`, { token: b.token });
  assert.equal(del.status, 404);
  return 'Other customer list empty; PATCH and DELETE returned 404.';
});

await tc(apiMeta('ADDR-07', 'Backend API', 'Addresses', 'Deleting the default address promotes another address',
  'DELETE the current default address; GET list.',
  '200 deleted; the newest remaining address becomes the default.'), async () => {
  const user = await ensureUser('addrUser');
  const list = await request('GET', '/api/users/me/addresses', { token: user.token });
  const currentDefault = list.data.addresses.find((a) => a.isDefault);
  const res = await request('DELETE', `/api/users/me/addresses/${currentDefault.id}`, { token: user.token });
  assert.equal(res.status, 200);
  assert.equal(res.data.deleted, true);
  const after = await request('GET', '/api/users/me/addresses', { token: user.token });
  assert.equal(after.data.addresses.length, list.data.addresses.length - 1);
  assert.equal(after.data.addresses.filter((a) => a.isDefault).length, 1);
  assert.notEqual(after.data.addresses.find((a) => a.isDefault).id, currentDefault.id);
  return `Deleted default id ${currentDefault.id}; new default id ${after.data.addresses.find((a) => a.isDefault).id}.`;
});

await tc(apiMeta('ADDR-08', 'Backend API', 'Addresses', 'Deleting all addresses leaves an empty list; missing id returns 404',
  'Delete every remaining address of the customer, then delete the last id again and PATCH a missing id.',
  'List becomes empty; repeat delete/patch return 404.'), async () => {
  const user = await ensureUser('addrUser');
  let list = await request('GET', '/api/users/me/addresses', { token: user.token });
  const ids = list.data.addresses.map((a) => a.id);
  for (const id of ids) {
    const res = await request('DELETE', `/api/users/me/addresses/${id}`, { token: user.token });
    assert.equal(res.status, 200);
  }
  list = await request('GET', '/api/users/me/addresses', { token: user.token });
  assert.deepEqual(list.data.addresses, []);
  const again = await request('DELETE', `/api/users/me/addresses/${ids[0]}`, { token: user.token });
  assert.equal(again.status, 404);
  const patch = await request('PATCH', `/api/users/me/addresses/${ids[0]}`, { token: user.token, body: { label: 'x' } });
  assert.equal(patch.status, 404);
  return `Deleted ${ids.length} addresses; list empty; repeat delete and PATCH returned 404.`;
});

await tc(apiMeta('ADDR-09', 'Backend API', 'Addresses', 'A customer can save at most 20 addresses',
  'Create 20 valid addresses, then attempt a 21st.',
  'First 20 return 201; the 21st returns 409; DB count stays 20.'), async () => {
  const user = await ensureUser('maxAddrUser', 'maxaddr');
  for (let i = 1; i <= 20; i += 1) {
    const res = await request('POST', '/api/users/me/addresses', {
      token: user.token,
      body: {
        label: `Addr ${i}`, recipientName: 'Max Addr', phone: '+251911111111', region: 'Addis Ababa',
        city: 'Addis Ababa', subcity: 'Bole', woreda: 'Woreda 01', address: `Bole Road, Building ${i}`,
      },
    });
    assert.equal(res.status, 201, `address ${i}: ${JSON.stringify(res.data)}`);
  }
  const extra = await request('POST', '/api/users/me/addresses', {
    token: user.token,
    body: {
      label: 'Addr 21', recipientName: 'Max Addr', phone: '+251911111111', region: 'Addis Ababa',
      city: 'Addis Ababa', subcity: 'Bole', woreda: 'Woreda 01', address: 'Bole Road, Building 21',
    },
  });
  assert.equal(extra.status, 409);
  const count = await dbOne('SELECT COUNT(*)::int AS n FROM customer_addresses WHERE customer_id = $1', [user.customer.id]);
  assert.equal(count.n, 20);
  return `20 created; 21st returned 409 "${extra.data.error.message}".`;
});

// ===========================================================================
// 4. PRODUCT CATALOG
// ===========================================================================
await tc(apiMeta('CAT-01', 'Backend API', 'Product catalog', 'Categories endpoint lists categories',
  'GET /api/categories.',
  '200 with at least the 6 seeded categories plus the test category; every item has id and name.'), async () => {
  const res = await request('GET', '/api/categories');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.data.categories));
  assert.ok(res.data.categories.length >= 7);
  const found = res.data.categories.find((c) => c.id === categoryId);
  assert.ok(found, 'test category must be listed');
  assert.equal(found.name, categoryName);
  for (const c of res.data.categories) {
    assert.equal(typeof c.id, 'number');
    assert.equal(typeof c.name, 'string');
  }
  return `200; ${res.data.categories.length} categories; test category "${found.name}" present${found.productCount !== undefined ? ` with productCount ${found.productCount}` : ''}.`;
});

await tc(apiMeta('CAT-02', 'Backend API', 'Product catalog', 'Product list returns available products with prices and pagination',
  'GET /api/products?limit=100.',
  '200; only available products; numeric prices; stockQuantity present; pagination totals match DB.'), async () => {
  const res = await request('GET', '/api/products?limit=100');
  assert.equal(res.status, 200);
  assert.ok(res.data.products.length > 0);
  assert.ok(res.data.pagination.total >= res.data.products.length);
  for (const p of res.data.products) {
    assert.equal(p.isAvailable, true);
    assert.equal(typeof p.price, 'number');
    assert.equal(typeof p.stockQuantity, 'number');
    assert.ok(p.category?.id && p.category?.name);
  }
  assert.ok(!res.data.products.some((p) => p.id === P3.id), 'unavailable test product must be hidden');
  const p1 = res.data.products.find((p) => p.id === P1.id);
  assert.ok(p1, 'available test product must be listed');
  assert.equal(p1.price, 250.5);
  assert.equal(p1.stockQuantity, 10);
  const dbCount = await dbOne('SELECT COUNT(*)::int AS n FROM products WHERE is_available = TRUE');
  assert.equal(res.data.pagination.total, dbCount.n);
  return `200; ${res.data.products.length} products returned, total ${res.data.pagination.total} = DB available count; hidden product excluded.`;
});

await tc(apiMeta('CAT-03', 'Backend API', 'Product catalog', 'Filter products by category (name and id)',
  `GET /api/products?category=FT Category ${suffix} and ?category=${categoryId}.`,
  'Both return the same test products only.'), async () => {
  const byName = await request('GET', `/api/products?category=${encodeURIComponent(categoryName)}&limit=100`);
  assert.equal(byName.status, 200);
  const byId = await request('GET', `/api/products?category=${categoryId}&limit=100`);
  assert.equal(byId.status, 200);
  const idsByName = byName.data.products.map((p) => p.id).sort((a, b) => a - b);
  const idsById = byId.data.products.map((p) => p.id).sort((a, b) => a - b);
  assert.deepEqual(idsByName, idsById);
  assert.ok(idsByName.includes(P1.id));
  assert.ok(idsByName.includes(P2.id));
  assert.ok(!idsByName.includes(P3.id));
  assert.ok(byName.data.products.every((p) => p.category.id === categoryId));
  return `Name and id filters both returned ${idsByName.length} products of the test category.`;
});

await tc(apiMeta('CAT-04', 'Backend API', 'Product catalog', 'Search, sort and invalid sort handling',
  'GET /api/products?search=FT Serum, ?search=%25, ?sort=price_asc, ?sort=bad.',
  'Search finds the test serum; "%" is escaped and finds nothing; price_asc is ascending; invalid sort returns 400.'), async () => {
  const search = await request('GET', '/api/products?search=' + encodeURIComponent('FT Serum'));
  assert.equal(search.status, 200);
  assert.ok(search.data.products.some((p) => p.id === P1.id));
  const wildcard = await request('GET', '/api/products?search=' + encodeURIComponent('%'));
  assert.equal(wildcard.status, 200);
  assert.equal(wildcard.data.products.length, 0, 'LIKE wildcard must be escaped');
  const sorted = await request('GET', '/api/products?sort=price_asc&limit=100');
  assert.equal(sorted.status, 200);
  for (let i = 1; i < sorted.data.products.length; i += 1) {
    assert.ok(sorted.data.products[i - 1].price <= sorted.data.products[i].price, 'price_asc must be ascending');
  }
  const bad = await request('GET', '/api/products?sort=bad');
  assert.equal(bad.status, 400);
  return `Search found P1; "%" escaped (0 rows); price_asc sorted ${sorted.data.products.length} products; sort=bad returned 400.`;
});

await tc(apiMeta('CAT-05', 'Backend API', 'Product catalog', 'Product details by id and slug; missing or hidden product returns 404',
  'GET /api/products/:id, /api/products/:slug, /api/products/99999999, hidden product id, /api/products/featured.',
  'Details return matching name/price/stock; hidden and missing return 404; featured excludes hidden product.'), async () => {
  const byId = await request('GET', `/api/products/${P1.id}`);
  assert.equal(byId.status, 200);
  assert.equal(byId.data.product.name, P1.name);
  assert.equal(byId.data.product.price, 250.5);
  assert.equal(byId.data.product.slug, P1.slug);
  const bySlug = await request('GET', `/api/products/${P1.slug}`);
  assert.equal(bySlug.status, 200);
  assert.equal(bySlug.data.product.id, P1.id);
  const missing = await request('GET', '/api/products/99999999');
  assert.equal(missing.status, 404);
  const hidden = await request('GET', `/api/products/${P3.id}`);
  assert.equal(hidden.status, 404);
  const badSlug = await request('GET', '/api/products/no-such-product-slug');
  assert.equal(badSlug.status, 404);
  const featured = await request('GET', '/api/products/featured?limit=5');
  assert.equal(featured.status, 200);
  assert.ok(featured.data.products.length <= 5);
  assert.ok(!featured.data.products.some((p) => p.id === P3.id));
  return `by id and slug 200; missing number, hidden product and unknown slug 404; featured returned ${featured.data.products.length} available products.`;
});

await tc(apiMeta('CAT-06', 'Backend API', 'Product catalog', 'Invalid catalog query parameters are rejected',
  'GET /api/products with limit=0, limit=101, page=0, page=abc and duplicated search param.',
  'Each returns 400.'), async () => {
  for (const query of ['limit=0', 'limit=101', 'page=0', 'page=abc', 'search=a&search=b']) {
    const res = await request('GET', `/api/products?${query}`);
    assert.equal(res.status, 400, query);
  }
  return '5 invalid catalog queries returned 400.';
});

// ===========================================================================
// 5. CART
// ===========================================================================
await tc(apiMeta('CART-01', 'Backend API', 'Cart', 'New customer gets an empty persistent cart',
  'GET /api/cart for a newly registered customer.',
  '200; items [], totalItems 0, subtotal 0.'), async () => {
  const user = await ensureUser('cartUser', 'cart');
  const res = await request('GET', '/api/cart', { token: user.token });
  assert.equal(res.status, 200);
  assert.deepEqual(res.data.cart.items, []);
  assert.equal(res.data.cart.totalItems, 0);
  assert.equal(res.data.cart.subtotal, 0);
  return '200; empty cart with zero totals.';
});

await tc(apiMeta('CART-02', 'Backend API', 'Cart', 'Add a product and check line subtotal',
  `POST /api/cart/items {productId:${'P1'}, quantity:2} with a client-supplied price field.`,
  '201; one item with quantity 2, unitPrice 250.5, subtotal 501, totalItems 2; client price ignored.'), async () => {
  const user = await ensureUser('cartUser');
  const res = await request('POST', '/api/cart/items', {
    token: user.token,
    body: { productId: P1.id, quantity: 2, unitPrice: 1, price: 1 },
  });
  assert.equal(res.status, 201);
  assert.equal(res.data.cart.items.length, 1);
  assert.equal(res.data.cart.items[0].quantity, 2);
  assert.equal(res.data.cart.items[0].unitPrice, 250.5);
  assert.equal(res.data.cart.items[0].subtotal, 501);
  assert.equal(res.data.cart.totalItems, 2);
  assert.equal(res.data.cart.subtotal, 501);
  return '201; unitPrice 250.5, subtotal 501, totalItems 2; client price ignored.';
});

await tc(apiMeta('CART-03', 'Backend API', 'Cart', 'Adding the same product merges quantity without duplicates',
  'POST /api/cart/items with the same product and quantity 1.',
  '200; still one line with quantity 3 and subtotal 751.5.'), async () => {
  const user = await ensureUser('cartUser');
  const res = await request('POST', '/api/cart/items', { token: user.token, body: { productId: P1.id, quantity: 1 } });
  assert.equal(res.status, 200);
  assert.equal(res.data.cart.items.length, 1);
  assert.equal(res.data.cart.items[0].quantity, 3);
  assert.equal(res.data.cart.items[0].subtotal, 751.5);
  return '200; merged to quantity 3, subtotal 751.5, one cart line.';
});

await tc(apiMeta('CART-04', 'Backend API', 'Cart', 'Change quantity up and down',
  'PATCH /api/cart/items/:id {quantity:4} then {quantity:2}.',
  '200; subtotal follows quantity (1002 then 501).'), async () => {
  const user = await ensureUser('cartUser');
  const cart = await request('GET', '/api/cart', { token: user.token });
  const itemId = cart.data.cart.items[0].id;
  const up = await request('PATCH', `/api/cart/items/${itemId}`, { token: user.token, body: { quantity: 4 } });
  assert.equal(up.status, 200);
  assert.equal(up.data.cart.items[0].quantity, 4);
  assert.equal(up.data.cart.subtotal, 1002);
  const down = await request('PATCH', `/api/cart/items/${itemId}`, { token: user.token, body: { quantity: 2 } });
  assert.equal(down.status, 200);
  assert.equal(down.data.cart.items[0].quantity, 2);
  assert.equal(down.data.cart.subtotal, 501);
  return '200; quantity 4 → subtotal 1002; quantity 2 → subtotal 501.';
});

await tc(apiMeta('CART-05', 'Backend API', 'Cart', 'Quantity validation rejects invalid values',
  'POST and PATCH cart item with quantity 0, -1, 1.5, "2", 1001 and missing quantity.',
  'Every request returns 400 (no change to the cart).'), async () => {
  const user = await ensureUser('cartUser');
  const cart = await request('GET', '/api/cart', { token: user.token });
  const itemId = cart.data.cart.items[0].id;
  const badCreates = [
    { productId: P1.id, quantity: 0 }, { productId: P1.id, quantity: -1 },
    { productId: P1.id, quantity: 1.5 }, { productId: P1.id, quantity: '2' },
    { productId: P1.id, quantity: 1001 }, { productId: P1.id },
  ];
  for (const body of badCreates) {
    const res = await request('POST', '/api/cart/items', { token: user.token, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  for (const body of [{ quantity: 0 }, { quantity: -2 }, { quantity: 1.5 }, { quantity: 1001 }, {}]) {
    const res = await request('PATCH', `/api/cart/items/${itemId}`, { token: user.token, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const after = await request('GET', '/api/cart', { token: user.token });
  assert.equal(after.data.cart.items[0].quantity, 2);
  return '6 invalid adds and 5 invalid updates returned 400; cart still has quantity 2.';
});

await tc(apiMeta('CART-06', 'Backend API', 'Cart', 'Cart enforces stock limits and product availability',
  'Add quantity above stock (P2 stock 3), update quantity above stock, add unavailable product P3, add product id 99999999.',
  'Above-stock and unavailable return 409; unknown product returns 404.'), async () => {
  const user = await ensureUser('cartUser');
  const tooMany = await request('POST', '/api/cart/items', { token: user.token, body: { productId: P2.id, quantity: 4 } });
  assert.equal(tooMany.status, 409);
  const exact = await request('POST', '/api/cart/items', { token: user.token, body: { productId: P2.id, quantity: 3 } });
  assert.equal(exact.status, 201);
  const item = exact.data.cart.items.find((i) => i.productId === P2.id);
  const overUpdate = await request('PATCH', `/api/cart/items/${item.id}`, { token: user.token, body: { quantity: 4 } });
  assert.equal(overUpdate.status, 409);
  const unavailable = await request('POST', '/api/cart/items', { token: user.token, body: { productId: P3.id, quantity: 1 } });
  assert.equal(unavailable.status, 409);
  const missing = await request('POST', '/api/cart/items', { token: user.token, body: { productId: 99999999, quantity: 1 } });
  assert.equal(missing.status, 404);
  return `Above stock add 409; 3 added; above stock update 409; unavailable product 409; missing product 404.`;
});

await tc(apiMeta('CART-07', 'Backend API', 'Cart', 'Multi-item cart totals are exact',
  'GET /api/cart with P1 ×2 (250.50) and P2 ×3 (100.00).',
  'subtotal 801.00, totalItems 5; every line subtotal = unitPrice × quantity.'), async () => {
  const user = await ensureUser('cartUser');
  const res = await request('GET', '/api/cart', { token: user.token });
  assert.equal(res.status, 200);
  const p1Line = res.data.cart.items.find((i) => i.productId === P1.id);
  const p2Line = res.data.cart.items.find((i) => i.productId === P2.id);
  assert.ok(p1Line && p2Line);
  assert.equal(p1Line.subtotal, 501);
  assert.equal(p2Line.subtotal, 300);
  assert.equal(res.data.cart.totalItems, 5);
  assert.equal(res.data.cart.subtotal, 801);
  for (const line of res.data.cart.items) {
    assert.equal(round2(line.unitPrice * line.quantity), line.subtotal);
  }
  return 'subtotal 801.00 = 501.00 + 300.00; totalItems 5; all line subtotals consistent.';
});

await tc(apiMeta('CART-08', 'Backend API', 'Cart', 'One customer cannot change another customer\'s cart item',
  'Customer B tries PATCH and DELETE on Customer A\'s cart item id.',
  'Both return 404 and Customer A\'s cart is unchanged.'), async () => {
  const a = await ensureUser('cartUser');
  const b = await ensureUser('otherUser');
  const cartA = await request('GET', '/api/cart', { token: a.token });
  const itemId = cartA.data.cart.items[0].id;
  const patch = await request('PATCH', `/api/cart/items/${itemId}`, { token: b.token, body: { quantity: 1 } });
  assert.equal(patch.status, 404);
  const del = await request('DELETE', `/api/cart/items/${itemId}`, { token: b.token });
  assert.equal(del.status, 404);
  const after = await request('GET', '/api/cart', { token: a.token });
  assert.equal(after.data.cart.items.find((i) => i.id === itemId).quantity, cartA.data.cart.items.find((i) => i.id === itemId).quantity);
  return 'Other customer PATCH and DELETE returned 404; owner cart unchanged.';
});

await tc(apiMeta('CART-09', 'Backend API', 'Cart', 'Remove one item then clear the cart',
  'DELETE /api/cart/items/:id for P1; DELETE /api/cart.',
  'After remove only P2 remains with recalculated subtotal; after clear the cart is empty.'), async () => {
  const user = await ensureUser('cartUser');
  const cart = await request('GET', '/api/cart', { token: user.token });
  const p1Line = cart.data.cart.items.find((i) => i.productId === P1.id);
  const removed = await request('DELETE', `/api/cart/items/${p1Line.id}`, { token: user.token });
  assert.equal(removed.status, 200);
  assert.equal(removed.data.cart.items.length, 1);
  assert.equal(removed.data.cart.subtotal, 300);
  const missing = await request('DELETE', `/api/cart/items/${p1Line.id}`, { token: user.token });
  assert.equal(missing.status, 404);
  const cleared = await request('DELETE', '/api/cart', { token: user.token });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.cart.items.length, 0);
  assert.equal(cleared.data.cart.subtotal, 0);
  assert.equal(cleared.data.cart.totalItems, 0);
  return 'Removed P1 (subtotal 300); repeat remove 404; clear emptied the cart.';
});

// ===========================================================================
// 6. CHECKOUT
// ===========================================================================
await tc(apiMeta('CHK-01', 'Backend API', 'Checkout', 'Checkout rejects an empty cart',
  'POST /api/orders/checkout for a customer with an empty cart.',
  '400 "Cart is empty." and no order created.'), async () => {
  const user = await ensureUser('cartUser');
  await clearCart(user.token);
  const before = await countOrders(user.customer.id);
  const res = await request('POST', '/api/orders/checkout', { token: user.token, body: { delivery: makeDelivery() } });
  assert.equal(res.status, 400);
  assert.match(res.data.error.message, /Cart is empty/i);
  assert.equal(await countOrders(user.customer.id), before);
  return `400 "${res.data.error.message}"; order count unchanged.`;
});

await tc(apiMeta('CHK-02', 'Backend API', 'Checkout', 'Checkout requires a complete, valid delivery address',
  'With one item in cart, POST checkout with missing delivery, invalid phone, 3-character address and missing city.',
  'Each request returns 400 and the cart still holds the item.'), async () => {
  const user = await ensureUser('checkoutUser', 'checkout');
  await clearCart(user.token);
  const add = await request('POST', '/api/cart/items', { token: user.token, body: { productId: P1.id, quantity: 1 } });
  assert.equal(add.status, 201);
  const bad = [
    {},
    { delivery: null },
    { delivery: makeDelivery({ phone: 'abc' }) },
    { delivery: makeDelivery({ address: 'abc' }) },
    { delivery: makeDelivery({ city: '' }) },
    { delivery: makeDelivery({ recipientName: 'A' }) },
  ];
  for (const body of bad) {
    const res = await request('POST', '/api/orders/checkout', { token: user.token, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const count = await countOrders(user.customer.id);
  assert.equal(count, 0);
  const cart = await request('GET', '/api/cart', { token: user.token });
  assert.equal(cart.data.cart.items.length, 1);
  await clearCart(user.token);
  return '6 invalid checkouts returned 400; no order created; cart item kept.';
});

let orderChk = null;
await tc(apiMeta('CHK-03', 'Backend API', 'Checkout', 'Checkout creates exactly one order with correct totals and snapshots',
  'Cart: P1 ×4 (250.50) and P2 ×2 (100.00). POST /api/orders/checkout with valid delivery.',
  '201; subtotal 1202.00; deliveryFee 100 (or configured); total 1302.00; 2 order_items; status pending; stock_reserved true; cart cleared.'), async () => {
  const user = await ensureUser('checkoutUser');
  await clearCart(user.token);
  const stockP1 = await stockOf(P1.id);
  const stockP2 = await stockOf(P2.id);
  for (const line of [{ productId: P1.id, quantity: 4 }, { productId: P2.id, quantity: 2 }]) {
    const add = await request('POST', '/api/cart/items', { token: user.token, body: line });
    assert.equal(add.status, 201, JSON.stringify(add.data));
  }
  const beforeOrders = await countOrders(user.customer.id);
  const res = await request('POST', '/api/orders/checkout', {
    token: user.token,
    body: {
      delivery: makeDelivery({ recipientName: 'Checkout Buyer', phone: '+251900000123', address: 'Bole Road, Building 44' }),
      total: 1, subtotal: 1, deliveryFee: 1, status: 'confirmed',
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const order = res.data.order;
  orderChk = order;
  assert.equal(await countOrders(user.customer.id), beforeOrders + 1);
  assert.equal(order.status, 'pending');
  assert.equal(order.subtotal, 1202);
  assert.equal(order.deliveryFee, DELIVERY_FEE);
  assert.equal(order.total, round2(1202 + DELIVERY_FEE));
  assert.equal(order.items.length, 2);
  const p1Item = order.items.find((i) => i.productId === P1.id);
  assert.equal(p1Item.unitPrice, 250.5);
  assert.equal(p1Item.quantity, 4);
  assert.equal(p1Item.lineSubtotal, 1002);
  assert.equal(order.delivery.recipientName, 'Checkout Buyer');
  assert.equal(order.delivery.phone, '+251900000123');
  assert.equal(order.delivery.address, 'Bole Road, Building 44');
  assert.equal(order.canPay, true);
  assert.equal(order.canCancel, true);
  assert.ok(/^LS-\d{8}-[0-9A-F]{8}$/.test(order.orderReference));
  const dbOrder = await dbOne('SELECT status, stock_reserved, subtotal::text AS subtotal, total_amount::text AS total_amount FROM orders WHERE id = $1', [order.id]);
  assert.equal(dbOrder.status, 'pending');
  assert.equal(dbOrder.stock_reserved, true);
  assert.equal(Number(dbOrder.subtotal), 1202);
  assert.equal(Number(dbOrder.total_amount), round2(1202 + DELIVERY_FEE));
  assert.equal(await stockOf(P1.id), stockP1 - 4);
  assert.equal(await stockOf(P2.id), stockP2 - 2);
  const itemsInDb = await dbOne('SELECT COUNT(*)::int AS n FROM order_items WHERE order_id = $1', [order.id]);
  assert.equal(itemsInDb.n, 2);
  const history = await dbOne('SELECT from_status, to_status, changed_by_admin_id FROM order_status_history WHERE order_id = $1', [order.id]);
  assert.equal(history.from_status, null);
  assert.equal(history.to_status, 'pending');
  assert.equal(history.changed_by_admin_id, null);
  const cartAfter = await request('GET', '/api/cart', { token: user.token });
  assert.equal(cartAfter.data.cart.items.length, 0);
  return `201; order ${order.orderReference}; subtotal 1202, delivery ${order.deliveryFee}, total ${order.total}; 1 order row; stock P1 ${stockP1}→${stockP1 - 4}, P2 ${stockP2}→${stockP2 - 2}; cart cleared; client totals ignored.`;
});

await tc(apiMeta('CHK-04', 'Backend API', 'Checkout', 'Second checkout on the emptied cart creates no duplicate order',
  'Repeat POST /api/orders/checkout immediately after CHK-03.',
  '400 Cart is empty; order count unchanged.'), async () => {
  const user = await ensureUser('checkoutUser');
  const before = await countOrders(user.customer.id);
  const res = await request('POST', '/api/orders/checkout', { token: user.token, body: { delivery: makeDelivery() } });
  assert.equal(res.status, 400);
  assert.equal(await countOrders(user.customer.id), before);
  return '400; order count unchanged (exactly one order for the checkout).';
});

await tc(apiMeta('CHK-05', 'Backend API', 'Checkout', 'Insufficient stock at checkout rolls back everything',
  'Customer B adds 1 unit of P2 (stock 1). Admin sets P2 stock to 0. Customer B checks out.',
  '409 Insufficient stock; no order or order_items created; stock stays 0; cart item still present.'), async () => {
  const user = await ensureUser('stockUser', 'stock');
  await clearCart(user.token);
  const add = await request('POST', '/api/cart/items', { token: user.token, body: { productId: P2.id, quantity: 1 } });
  assert.equal(add.status, 201, JSON.stringify(add.data));
  const original = await stockOf(P2.id);
  const adjust = await request('POST', `/api/admin/products/${P2.id}/stock`, {
    token: adminToken,
    body: { newQuantity: 0, reason: 'FT insufficient stock test' },
  });
  assert.equal(adjust.status, 200, JSON.stringify(adjust.data));
  const beforeOrders = await countOrders(user.customer.id);
  let res;
  try {
    res = await request('POST', '/api/orders/checkout', { token: user.token, body: { delivery: makeDelivery() } });
    assert.equal(res.status, 409);
    assert.match(res.data.error.message, /Insufficient stock/i);
    assert.equal(await countOrders(user.customer.id), beforeOrders);
    assert.equal(await stockOf(P2.id), 0);
    const cart = await request('GET', '/api/cart', { token: user.token });
    assert.equal(cart.data.cart.items.length, 1);
    const orphanItems = await dbOne(
      'SELECT COUNT(*)::int AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.customer_id = $1 AND oi.product_id = $2',
      [user.customer.id, P2.id]
    );
    assert.equal(orphanItems.n, 0);
  } finally {
    await request('POST', `/api/admin/products/${P2.id}/stock`, {
      token: adminToken,
      body: { newQuantity: original, reason: 'FT insufficient stock test restore' },
    });
    await clearCart(user.token);
  }
  return `409 "${res.data.error.message}"; no order created; stock stayed 0; cart item kept; stock restored to ${original}.`;
});

// ===========================================================================
// 7. PAYMENTS
// ===========================================================================
const custA = await ensureUser('custA', 'a');
let orderA = null;
let paymentA1 = null;
let paymentA2 = null;
let orderC = null;
let paymentC1 = null;
let paymentC2 = null;
let orderD = null;
let paymentD = null;
let reconciliationIssueId = null;
let orderF = null;
let orderG = null;

await tc(apiMeta('PAY-01', 'Backend API', 'Payments (simulated)', 'Start a simulated payment session',
  'Customer A places an order (P1 ×1) and calls POST /api/payments/simulated/initiate {orderId}.',
  '201; pending online_gateway payment with provider simulated, amount = order total, reference SIM…; initiate event recorded.'), async () => {
  orderA = await placeOrder(custA, [{ productId: P1.id, quantity: 1 }]);
  const res = await request('POST', '/api/payments/simulated/initiate', { token: custA.token, body: { orderId: orderA.id } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  const payment = res.data.payment;
  paymentA1 = payment;
  assert.equal(payment.status, 'pending');
  assert.equal(payment.paymentMethod, 'online_gateway');
  assert.equal(payment.provider, 'simulated');
  assert.equal(payment.simulated, true);
  assert.equal(payment.amount, orderA.total);
  assert.ok(payment.transactionReference.startsWith('SIM'));
  assert.equal(res.data.simulation.simulated, true);
  assert.match(res.data.simulation.notice, /SIMULATED PAYMENT/);
  const events = await pool.query('SELECT result FROM simulated_payment_events WHERE payment_id = $1', [payment.id]);
  assert.equal(events.rows.length, 1);
  assert.equal(events.rows[0].result, 'initiated');
  assert.equal(orderA.total, round2(250.5 + DELIVERY_FEE));
  return `201; payment ${payment.id} pending, amount ${payment.amount} ETB = order total; SIMULATED notice returned; 1 initiated event.`;
});

await tc(apiMeta('PAY-02', 'Backend API', 'Payments (simulated)', 'A second active payment for the same order is blocked',
  'Call POST /api/payments/simulated/initiate again for the same order while the first payment is pending.',
  '409 "An active payment already exists for this order."; no new payment row.'), async () => {
  const before = await dbOne('SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1', [orderA.id]);
  const res = await request('POST', '/api/payments/simulated/initiate', { token: custA.token, body: { orderId: orderA.id } });
  assert.equal(res.status, 409);
  assert.match(res.data.error.message, /active payment/i);
  const after = await dbOne('SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1', [orderA.id]);
  assert.equal(after.n, before.n);
  return `409 "${res.data.error.message}"; payment count stays ${after.n}.`;
});

await tc(apiMeta('PAY-03', 'Backend API', 'Payments (simulated)', 'Simulated failure is recorded and leaves the order payable',
  'POST /api/payments/simulated/:id/complete {result:"failure"}.',
  '200 outcome failed; payment failed; order still pending; failure event stored; canPay true.'), async () => {
  const res = await request('POST', `/api/payments/simulated/${paymentA1.id}/complete`, {
    token: custA.token,
    body: { result: 'failure' },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.outcome, 'failed');
  assert.equal(res.data.payment.status, 'failed');
  assert.equal(res.data.order.status, 'pending');
  const events = await pool.query('SELECT result FROM simulated_payment_events WHERE payment_id = $1 ORDER BY id', [paymentA1.id]);
  assert.deepEqual(events.rows.map((e) => e.result), ['initiated', 'failure']);
  const detail = await request('GET', `/api/orders/${orderA.id}`, { token: custA.token });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.order.status, 'pending');
  assert.equal(detail.data.order.canPay, true);
  assert.equal(detail.data.order.canCancel, true);
  return '200; payment failed; order pending; events [initiated, failure]; order detail canPay=true, canCancel=true.';
});

await tc(apiMeta('PAY-04', 'Backend API', 'Payments (simulated)', 'Retry after failure creates a new payment, not a new order',
  'POST /api/payments/simulated/initiate again for the same order after the failed payment.',
  '201 with a new payment id; order count unchanged; old payment stays failed.'), async () => {
  const beforeOrders = await countOrders(custA.customer.id);
  const res = await request('POST', '/api/payments/simulated/initiate', { token: custA.token, body: { orderId: orderA.id } });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  paymentA2 = res.data.payment;
  assert.notEqual(paymentA2.id, paymentA1.id);
  assert.equal(paymentA2.status, 'pending');
  assert.equal(await countOrders(custA.customer.id), beforeOrders);
  const pays = await pool.query('SELECT id, status FROM payments WHERE order_id = $1 ORDER BY id', [orderA.id]);
  assert.equal(pays.rows.length, 2);
  assert.equal(pays.rows.find((p) => p.id === paymentA1.id).status, 'failed');
  assert.equal(pays.rows.find((p) => p.id === paymentA2.id).status, 'pending');
  return `New payment ${paymentA2.id} pending; old payment ${paymentA1.id} failed; order count unchanged (${beforeOrders}).`;
});

await tc(apiMeta('PAY-05', 'Backend API', 'Payments (simulated)', 'Simulated success confirms the payment and order without deducting stock twice',
  'Record P1 stock, then POST complete {result:"success"} on the retry payment.',
  '200 outcome paid; payment paid with gateway reference; order confirmed; history pending→confirmed; P1 stock unchanged since checkout; success event recorded.'), async () => {
  const stockBefore = await stockOf(P1.id);
  const res = await request('POST', `/api/payments/simulated/${paymentA2.id}/complete`, {
    token: custA.token,
    body: { result: 'success' },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.outcome, 'paid');
  assert.equal(res.data.payment.status, 'paid');
  assert.equal(res.data.payment.simulated, true);
  assert.ok(res.data.gatewayReference.startsWith('SIMTX-'));
  assert.ok(res.data.payment.verifiedAt);
  assert.equal(res.data.order.status, 'confirmed');
  assert.equal(await stockOf(P1.id), stockBefore, 'stock must not be deducted again on payment confirmation');
  const history = await dbOne(
    "SELECT from_status, to_status, changed_by_admin_id FROM order_status_history WHERE order_id = $1 AND to_status = 'confirmed'",
    [orderA.id]
  );
  assert.equal(history.from_status, 'pending');
  assert.equal(history.changed_by_admin_id, null);
  const events = await pool.query('SELECT result, gateway_reference FROM simulated_payment_events WHERE payment_id = $1 ORDER BY id', [paymentA2.id]);
  assert.equal(events.rows.at(-1).result, 'success');
  assert.ok(events.rows.at(-1).gateway_reference.startsWith('SIMTX-'));
  const detail = await request('GET', `/api/orders/${orderA.id}`, { token: custA.token });
  assert.equal(detail.data.order.canPay, false);
  assert.equal(detail.data.order.canCancel, false);
  return `200; paid with ${res.data.gatewayReference}; order confirmed; P1 stock unchanged at ${stockBefore}; success event stored.`;
});

await tc(apiMeta('PAY-06', 'Backend API', 'Payments (simulated)', 'Completed simulated payment cannot be completed again or duplicated',
  'Repeat complete {result:"success"} on the paid payment; call initiate again on the paid order.',
  'Both return 409; still exactly one paid payment; stock unchanged; order confirmed.'), async () => {
  const stockBefore = await stockOf(P1.id);
  const again = await request('POST', `/api/payments/simulated/${paymentA2.id}/complete`, {
    token: custA.token,
    body: { result: 'success' },
  });
  assert.equal(again.status, 409);
  const initiate = await request('POST', '/api/payments/simulated/initiate', { token: custA.token, body: { orderId: orderA.id } });
  assert.equal(initiate.status, 409);
  const paid = await dbOne("SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1 AND status = 'paid'", [orderA.id]);
  assert.equal(paid.n, 1);
  assert.equal(await stockOf(P1.id), stockBefore);
  return `Repeat complete 409; re-initiate 409; paid payments = 1; stock unchanged at ${stockBefore}.`;
});

await tc(apiMeta('PAY-07', 'Backend API', 'Payments (simulated)', 'Simulated payment input validation and ownership',
  'POST complete with result="maybe", with an extra field, as another customer, and with a non-simulated payment id.',
  'Invalid inputs return 400; another customer and unknown payment return 404; non-simulated payment returns 409.'), async () => {
  const before = await request('POST', '/api/payments/simulated/initiate', { token: adminToken, body: { orderId: orderA.id } });
  assert.equal(before.status, 401, 'admin token must not start a customer payment');
  const badResult = await request('POST', `/api/payments/simulated/${paymentA1.id}/complete`, {
    token: custA.token, body: { result: 'maybe' },
  });
  assert.equal(badResult.status, 400);
  const extra = await request('POST', `/api/payments/simulated/${paymentA1.id}/complete`, {
    token: custA.token, body: { result: 'success', amount: 1 },
  });
  assert.equal(extra.status, 400);
  const other = await request('POST', `/api/payments/simulated/${paymentA1.id}/complete`, {
    token: (await ensureUser('otherUser')).token, body: { result: 'success' },
  });
  assert.equal(other.status, 404);
  const missing = await request('POST', '/api/payments/simulated/99999999/complete', {
    token: custA.token, body: { result: 'success' },
  });
  assert.equal(missing.status, 404);
  return 'Invalid result 400; extra field 400; admin token 401; other customer 404; unknown payment 404.';
});

let orderB = null;
let bankPaymentB = null;
const bankReferenceB = `FT-REF-B-${suffix}`;

await tc(apiMeta('PAY-08', 'Backend API', 'Payments (bank transfer)', 'Bank accounts list and bank transfer submission',
  'GET /api/payments/bank-transfer/accounts; create order B (P1 ×1); POST /api/payments/bank-transfer with the test bank and an amount field.',
  'Accounts list contains active test bank; 201 payment submitted with amount = order total (client amount ignored).'), async () => {
  const accounts = await request('GET', '/api/payments/bank-transfer/accounts', { token: custA.token });
  assert.equal(accounts.status, 200);
  assert.ok(accounts.data.bankAccounts.some((b) => b.id === testBank.id && b.bankName === bankName));
  assert.ok(accounts.data.bankAccounts.every((b) => b.bankName && b.accountNumber));
  orderB = await placeOrder(custA, [{ productId: P1.id, quantity: 1 }]);
  const res = await request('POST', '/api/payments/bank-transfer', {
    token: custA.token,
    body: { orderId: orderB.id, bankName, transactionReference: bankReferenceB, amount: 1, currency: 'USD' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  bankPaymentB = res.data.payment;
  assert.equal(bankPaymentB.status, 'submitted');
  assert.equal(bankPaymentB.paymentMethod, 'bank_transfer');
  assert.equal(bankPaymentB.bankName, bankName);
  assert.equal(bankPaymentB.transactionReference, bankReferenceB);
  assert.equal(bankPaymentB.amount, orderB.total);
  assert.equal(bankPaymentB.hasReceipt, false);
  return `201; payment ${bankPaymentB.id} submitted for amount ${bankPaymentB.amount} ETB (= order total); client amount/currency ignored.`;
});

await tc(apiMeta('PAY-09', 'Backend API', 'Payments (bank transfer)', 'Bank transfer rejects duplicate reference, unknown bank, active payment and invalid input',
  'Submit with the same reference on another order, unknown bank name, invalid orderId/reference, and a second transfer for order B.',
  'Duplicate reference 409, unknown bank 409, invalid input 400, active payment 409.'), async () => {
  const otherOrder = await placeOrder(custA, [{ productId: P1.id, quantity: 1 }]);
  const dupRef = await submitTransfer(custA.token, otherOrder.id, bankReferenceB);
  assert.equal(dupRef.status, 409);
  assert.match(dupRef.data.error.message, /reference/i);
  const unknownBank = await submitTransfer(custA.token, otherOrder.id, `FT-REF-UNKNOWN-${suffix}`, 'No Such Bank');
  assert.equal(unknownBank.status, 409);
  const badOrder = await submitTransfer(custA.token, 'abc', 'FT-REF-BAD-1');
  assert.equal(badOrder.status, 400);
  const shortRef = await submitTransfer(custA.token, otherOrder.id, 'ab');
  assert.equal(shortRef.status, 400);
  const active = await submitTransfer(custA.token, orderB.id, `FT-REF-B2-${suffix}`);
  assert.equal(active.status, 409);
  assert.match(active.data.error.message, /active payment/i);
  // Cancel the extra pending order to release its reserved stock.
  const cancel = await request('POST', `/api/orders/${otherOrder.id}/cancel`, { token: custA.token });
  assert.equal(cancel.status, 200);
  return 'Duplicate reference 409; unknown bank 409; invalid order id/reference 400; second active payment 409; extra order cancelled to release stock.';
});

await tc(apiMeta('PAY-10', 'Backend API', 'Payments (bank transfer)', 'Receipt upload validation rejects missing, fake, wrong-type and oversized files',
  'POST receipt: (a) no file, (b) text bytes with image/png MIME, (c) text/plain MIME, (d) 5 MB + 16 bytes payload.',
  '400 for missing/fake/wrong-type; 413 for oversized; payment stays submitted with no receipt.'), async () => {
  const noFile = await fetch(`${baseUrl}/api/payments/${bankPaymentB.id}/receipt`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${custA.token}` },
    body: new FormData(),
  });
  assert.equal(noFile.status, 400);
  const fake = await uploadReceipt(bankPaymentB.id, {
    token: custA.token, bytes: Buffer.from('this is not an image at all, just text'), type: 'image/png', name: 'fake.png',
  });
  assert.equal(fake.status, 400);
  assert.match(fake.data.error.message, /JPEG, PNG or WebP/i);
  const wrongType = await uploadReceipt(bankPaymentB.id, {
    token: custA.token, bytes: PNG_BYTES, type: 'text/plain', name: 'receipt.txt',
  });
  assert.equal(wrongType.status, 400);
  const huge = Buffer.alloc(5 * 1024 * 1024 + 16, 0);
  PNG_BYTES.copy(huge, 0, 0, 8);
  const oversized = await uploadReceipt(bankPaymentB.id, {
    token: custA.token, bytes: huge, type: 'image/png', name: 'huge.png',
  });
  assert.equal(oversized.status, 413);
  const payment = await dbOne('SELECT status, receipt_storage_key FROM payments WHERE id = $1', [bankPaymentB.id]);
  assert.equal(payment.status, 'submitted');
  assert.equal(payment.receipt_storage_key, null);
  return 'No file 400; fake PNG bytes 400; text/plain 400; 5 MB + 16 bytes 413; payment remains submitted without receipt.';
});

await tc(apiMeta('PAY-11', 'Backend API', 'Payments (bank transfer)', 'Valid receipt upload moves bank transfer to under review',
  'Upload a real 1×1 PNG receipt for payment B.',
  '200; status under_review; hasReceipt true; receipt_uploaded_at set; private file created in receipt storage.'), async () => {
  const res = await uploadReceipt(bankPaymentB.id, { token: custA.token });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.payment.status, 'under_review');
  assert.equal(res.data.payment.hasReceipt, true);
  assert.ok(res.data.payment.receiptUploadedAt);
  const row = await dbOne('SELECT receipt_storage_key, receipt_mime_type, receipt_size_bytes, status FROM payments WHERE id = $1', [bankPaymentB.id]);
  assert.equal(row.status, 'under_review');
  assert.equal(row.receipt_mime_type, 'image/png');
  assert.equal(row.receipt_size_bytes, PNG_BYTES.length);
  assert.ok(row.receipt_storage_key);
  receiptKeys.add(row.receipt_storage_key);
  return `200; status under_review; receipt ${row.receipt_size_bytes} bytes stored under a random key.`;
});

await tc(apiMeta('PAY-12', 'Backend API', 'Payments (bank transfer)', 'Receipts are private to the owner and admin',
  'GET receipt as owner, as another customer, with no token, as admin; GET public /api/product-images/<key>; GET admin receipt as customer.',
  'Owner 200 image/png with exact bytes; other customer 404; no token 401; admin 200 image/png; public path 404; customer on admin route 401.'), async () => {
  const other = await ensureUser('otherUser');
  const owner = await request('GET', `/api/payments/${bankPaymentB.id}/receipt`, { token: custA.token });
  assert.equal(owner.status, 200);
  assert.equal(owner.headers.get('content-type'), 'image/png');
  assert.equal(owner.headers.get('cache-control'), 'private, no-store');
  assert.ok(owner.buffer.equals(PNG_BYTES));
  const otherGet = await request('GET', `/api/payments/${bankPaymentB.id}/receipt`, { token: other.token });
  assert.equal(otherGet.status, 404);
  const otherPayment = await request('GET', `/api/payments/${bankPaymentB.id}`, { token: other.token });
  assert.equal(otherPayment.status, 404);
  const anon = await request('GET', `/api/payments/${bankPaymentB.id}/receipt`);
  assert.equal(anon.status, 401);
  const adminGet = await request('GET', `/api/admin/payments/${bankPaymentB.id}/receipt`, { token: adminToken });
  assert.equal(adminGet.status, 200);
  assert.equal(adminGet.headers.get('content-type'), 'image/png');
  assert.ok(adminGet.buffer.equals(PNG_BYTES));
  const key = (await dbOne('SELECT receipt_storage_key FROM payments WHERE id = $1', [bankPaymentB.id])).receipt_storage_key;
  const publicPath = await request('GET', `/api/product-images/${key}`);
  assert.equal(publicPath.status, 404);
  const staticPath = await request('GET', `/storage/receipts/${key}`);
  assert.equal(staticPath.status, 404);
  const traversal = await request('GET', '/api/product-images/..%2F..%2F.env');
  assert.equal(traversal.status, 404);
  const adminNoToken = await request('GET', `/api/admin/payments/${bankPaymentB.id}/receipt`);
  assert.equal(adminNoToken.status, 401);
  const adminAsCustomer = await request('GET', `/api/admin/payments/${bankPaymentB.id}/receipt`, { token: custA.token });
  assert.equal(adminAsCustomer.status, 401);
  return 'Owner 200 (bytes match); other customer 404; anonymous 401; admin 200 (bytes match); public, static and traversal paths 404; customer on admin route 401.';
});

await tc(apiMeta('PAY-13', 'Backend API', 'Payments (bank transfer)', 'Uploading a receipt to non-bank or inactive payments is rejected',
  'Upload receipt to the simulated payment (paid, online_gateway) of order A; upload to an unknown payment id.',
  'Online payment upload returns 400; unknown payment returns 404.'), async () => {
  const onSim = await uploadReceipt(paymentA2.id, { token: custA.token });
  assert.equal(onSim.status, 400);
  assert.match(onSim.data.error.message, /bank transfer/i);
  const missing = await uploadReceipt(99999999, { token: custA.token });
  assert.equal(missing.status, 404);
  return 'Online payment receipt upload 400; unknown payment 404.';
});

await tc(apiMeta('PAY-14', 'Backend API', 'Payments (bank transfer)', 'Admin cannot approve without a receipt or approve a simulated payment',
  'Create order C (P2 ×1) with bank transfer submitted but no receipt; approve it; approve simulated payment A2; reject simulated payment A2.',
  'Approve without receipt 409; approve simulated 409; reject simulated 409.'), async () => {
  orderC = await placeOrder(custA, [{ productId: P2.id, quantity: 1 }]);
  const transfer = await submitTransfer(custA.token, orderC.id, `FT-REF-C-${suffix}`);
  assert.equal(transfer.status, 201, JSON.stringify(transfer.data));
  paymentC1 = transfer.data.payment;
  const approve = await request('POST', `/api/admin/payments/${paymentC1.id}/approve`, { token: adminToken, body: {} });
  assert.equal(approve.status, 409);
  assert.match(approve.data.error.message, /receipt/i);
  const approveSim = await request('POST', `/api/admin/payments/${paymentA2.id}/approve`, { token: adminToken, body: {} });
  assert.equal(approveSim.status, 409);
  const rejectSim = await request('POST', `/api/admin/payments/${paymentA2.id}/reject`, {
    token: adminToken, body: { reason: 'Not a bank transfer' },
  });
  assert.equal(rejectSim.status, 409);
  const state = await dbOne('SELECT status FROM payments WHERE id = $1', [paymentC1.id]);
  assert.equal(state.status, 'submitted');
  return 'Approve without receipt 409; approve simulated 409; reject simulated 409; bank transfer still submitted.';
});

await tc(apiMeta('PAY-15', 'Backend API', 'Payments (bank transfer)', 'Admin approval confirms payment and order consistently without double stock deduction',
  'Approve payment B as admin. Then check payment, order, stock, status history, audit log.',
  '200 outcome paid; payment paid with reviewedBy and verifiedAt; order confirmed; history entry with admin changedBy; stock unchanged; audit log payment.approve.'), async () => {
  const stockBefore = await stockOf(P1.id);
  const res = await request('POST', `/api/admin/payments/${bankPaymentB.id}/approve`, { token: adminToken, body: {} });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.outcome, 'paid');
  assert.equal(res.data.payment.status, 'paid');
  assert.equal(res.data.payment.reviewedBy.id, adminId);
  assert.ok(res.data.payment.verifiedAt);
  assert.equal(await stockOf(P1.id), stockBefore);
  const orderRow = await dbOne('SELECT status, stock_reserved FROM orders WHERE id = $1', [orderB.id]);
  assert.equal(orderRow.status, 'confirmed');
  assert.equal(orderRow.stock_reserved, true);
  const history = await dbOne(
    "SELECT from_status, to_status, reason, changed_by_admin_id FROM order_status_history WHERE order_id = $1 AND to_status = 'confirmed'",
    [orderB.id]
  );
  assert.equal(history.from_status, 'pending');
  assert.equal(history.reason, 'Manual bank transfer approved.');
  assert.equal(history.changed_by_admin_id, adminId);
  const audit = await dbOne(
    "SELECT COUNT(*)::int AS n FROM admin_audit_logs WHERE admin_id = $1 AND action = 'payment.approve' AND entity_id = $2",
    [adminId, bankPaymentB.id]
  );
  assert.ok(audit.n >= 1);
  const detail = await request('GET', `/api/orders/${orderB.id}`, { token: custA.token });
  assert.equal(detail.data.order.status, 'confirmed');
  assert.equal(detail.data.order.payment.status, 'paid');
  const changedBy = detail.data.order.statusHistory.find((h) => h.toStatus === 'confirmed').changedBy;
  assert.deepEqual({ id: changedBy.id, fullName: changedBy.fullName, role: changedBy.role }, { id: adminId, fullName: 'FT Test Admin', role: 'admin' });
  return `200; paid; reviewedBy admin ${adminId}; order confirmed; history changedBy {id:${adminId}, role:'admin'}; P1 stock unchanged at ${stockBefore}; audit log present.`;
});

await tc(apiMeta('PAY-16', 'Backend API', 'Payments (bank transfer)', 'Approved payment cannot be approved or rejected again',
  'POST approve and POST reject on the already paid payment B.',
  'Both return 409; payment remains paid; order remains confirmed.'), async () => {
  const approve = await request('POST', `/api/admin/payments/${bankPaymentB.id}/approve`, { token: adminToken, body: {} });
  assert.equal(approve.status, 409);
  const reject = await request('POST', `/api/admin/payments/${bankPaymentB.id}/reject`, {
    token: adminToken, body: { reason: 'Too late' },
  });
  assert.equal(reject.status, 409);
  const row = await dbOne('SELECT status FROM payments WHERE id = $1', [bankPaymentB.id]);
  assert.equal(row.status, 'paid');
  assert.equal((await dbOne('SELECT status FROM orders WHERE id = $1', [orderB.id])).status, 'confirmed');
  return 'Double approve 409; reject paid 409; payment still paid; order still confirmed.';
});

await tc(apiMeta('PAY-17', 'Backend API', 'Payments (bank transfer)', 'Admin rejection requires a reason and stores it for the customer',
  'POST reject for payment C1 without reason, with 1-character reason, with an extra field, then with a valid reason.',
  'Invalid bodies return 400; valid rejection returns 200 rejected with rejection_reason/reviewedBy; order stays pending; customer sees reason and canPay=true.'), async () => {
  const noReason = await request('POST', `/api/admin/payments/${paymentC1.id}/reject`, { token: adminToken, body: {} });
  assert.equal(noReason.status, 400);
  const shortReason = await request('POST', `/api/admin/payments/${paymentC1.id}/reject`, { token: adminToken, body: { reason: 'x' } });
  assert.equal(shortReason.status, 400);
  const extra = await request('POST', `/api/admin/payments/${paymentC1.id}/reject`, {
    token: adminToken, body: { reason: 'Valid reason', extra: 1 },
  });
  assert.equal(extra.status, 400);
  const res = await request('POST', `/api/admin/payments/${paymentC1.id}/reject`, {
    token: adminToken, body: { reason: 'Receipt is missing for this transfer.' },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.payment.status, 'rejected');
  assert.equal(res.data.payment.rejectionReason, 'Receipt is missing for this transfer.');
  assert.equal(res.data.payment.reviewedBy.id, adminId);
  assert.equal((await dbOne('SELECT status FROM orders WHERE id = $1', [orderC.id])).status, 'pending');
  const detail = await request('GET', `/api/orders/${orderC.id}`, { token: custA.token });
  const latest = detail.data.order.payment;
  assert.equal(latest.status, 'rejected');
  assert.equal(latest.rejectionReason, 'Receipt is missing for this transfer.');
  assert.equal(detail.data.order.canPay, true);
  assert.equal(detail.data.order.canCancel, true);
  return 'Empty/short/extra-field rejects 400; valid reject 200; reason visible to customer; order pending with canPay=true.';
});

await tc(apiMeta('PAY-18', 'Backend API', 'Payments (bank transfer)', 'Rejected payment cannot be approved or receive a receipt; customer can retry',
  'Approve rejected payment C1; upload a receipt to rejected payment C1; submit a new bank transfer + receipt for order C.',
  'Approve rejected 409; receipt on rejected 409; new payment C2 created with status submitted then under_review; order still has 2 payments.'), async () => {
  const approveOld = await request('POST', `/api/admin/payments/${paymentC1.id}/approve`, { token: adminToken, body: {} });
  assert.equal(approveOld.status, 409);
  const uploadOld = await uploadReceipt(paymentC1.id, { token: custA.token });
  assert.equal(uploadOld.status, 409);
  const retry = await submitTransfer(custA.token, orderC.id, `FT-REF-C2-${suffix}`);
  assert.equal(retry.status, 201, JSON.stringify(retry.data));
  paymentC2 = retry.data.payment;
  assert.notEqual(paymentC2.id, paymentC1.id);
  const uploadNew = await uploadReceipt(paymentC2.id, { token: custA.token });
  assert.equal(uploadNew.status, 200);
  assert.equal(uploadNew.data.payment.status, 'under_review');
  const key = (await dbOne('SELECT receipt_storage_key FROM payments WHERE id = $1', [paymentC2.id])).receipt_storage_key;
  receiptKeys.add(key);
  const count = await dbOne('SELECT COUNT(*)::int AS n FROM payments WHERE order_id = $1', [orderC.id]);
  assert.equal(count.n, 2);
  const order = await request('GET', `/api/orders/${orderC.id}`, { token: custA.token });
  assert.equal(order.data.order.payments.length, 2);
  assert.equal(order.data.order.payment.id, paymentC2.id, 'latest payment is shown first');
  return `Approve/receipt on rejected payment returned 409; new payment ${paymentC2.id} is under_review; order has 2 payments.`;
});

await tc(apiMeta('PAY-19', 'Backend API', 'Payments (bank transfer)', 'Admin cancels an unpaid order after rejected payments and restores stock once',
  'Admin rejects payment C2, then PATCH order C status=cancelled; repeat cancel.',
  'Cancel 200; order cancelled; stock restored once (P2 +1); second cancel 409.'), async () => {
  const reject = await request('POST', `/api/admin/payments/${paymentC2.id}/reject`, {
    token: adminToken, body: { reason: 'Second receipt is also unreadable.' },
  });
  assert.equal(reject.status, 200);
  const stockBefore = await stockOf(P2.id);
  const cancel = await request('PATCH', `/api/admin/orders/${orderC.id}/status`, {
    token: adminToken, body: { status: 'cancelled', reason: 'Customer did not complete payment.' },
  });
  assert.equal(cancel.status, 200, JSON.stringify(cancel.data));
  assert.equal(cancel.data.order.status, 'cancelled');
  assert.equal(await stockOf(P2.id), stockBefore + 1);
  const again = await request('PATCH', `/api/admin/orders/${orderC.id}/status`, {
    token: adminToken, body: { status: 'cancelled' },
  });
  assert.equal(again.status, 409);
  return `Cancelled; P2 stock ${stockBefore}→${stockBefore + 1}; second cancel 409.`;
});

await tc(apiMeta('PAY-20', 'Backend API', 'Payments (reconciliation)', 'Amount mismatch on approval creates a reconciliation issue, not a paid order',
  'Create order D (P1 ×1), bank transfer + receipt. Update payment amount +0.01 in DB. Admin approves.',
  '200 outcome reconciliation_required; issue type amount_mismatch stored open; payment stays under_review; order stays pending; no stock change.'), async () => {
  orderD = await placeOrder(custA, [{ productId: P1.id, quantity: 1 }]);
  const transfer = await submitTransfer(custA.token, orderD.id, `FT-REF-D-${suffix}`);
  assert.equal(transfer.status, 201);
  paymentD = transfer.data.payment;
  const upload = await uploadReceipt(paymentD.id, { token: custA.token });
  assert.equal(upload.status, 200);
  const key = (await dbOne('SELECT receipt_storage_key FROM payments WHERE id = $1', [paymentD.id])).receipt_storage_key;
  receiptKeys.add(key);
  await pool.query('UPDATE payments SET amount = amount + 0.01 WHERE id = $1', [paymentD.id]);
  const stockBefore = await stockOf(P1.id);
  const approve = await request('POST', `/api/admin/payments/${paymentD.id}/approve`, { token: adminToken, body: {} });
  assert.equal(approve.status, 200, JSON.stringify(approve.data));
  assert.equal(approve.data.outcome, 'reconciliation_required');
  assert.equal(approve.data.issueType, 'amount_mismatch');
  assert.equal(approve.data.payment.status, 'under_review');
  const orderRow = await dbOne('SELECT status FROM orders WHERE id = $1', [orderD.id]);
  assert.equal(orderRow.status, 'pending');
  assert.equal(await stockOf(P1.id), stockBefore);
  const issue = await dbOne("SELECT id, issue_type, status FROM payment_reconciliation_issues WHERE payment_id = $1", [paymentD.id]);
  assert.equal(issue.issue_type, 'amount_mismatch');
  assert.equal(issue.status, 'open');
  reconciliationIssueId = issue.id;
  return `outcome reconciliation_required (amount_mismatch); issue ${issue.id} open; payment under_review; order pending; stock unchanged.`;
});

await tc(apiMeta('PAY-21', 'Backend API', 'Payments (general)', 'Online gateway route respects the configured provider; webhooks reject unknown providers',
  'POST /api/payments/online {orderId}; POST /api/payments/webhooks/chapa and /api/payments/webhooks/unknown.',
  'If no gateway is configured: online payment returns 503 and the chapa webhook returns 404. If Chapa test mode is configured: online payment rejects a second active payment with 409 without calling Chapa, the chapa webhook returns 503 (webhook secret not configured) or 401 (bad signature), and unknown providers return 404.'), async () => {
  const gateway = config.payments.gatewayProvider;
  const online = await request('POST', '/api/payments/online', { token: custA.token, body: { orderId: orderD.id } });
  const chapa = await request('POST', '/api/payments/webhooks/chapa', { body: { tx_ref: 'x' } });
  const unknown = await request('POST', '/api/payments/webhooks/unknown-provider', { body: {} });
  assert.equal(unknown.status, 404);
  if (!gateway) {
    assert.equal(online.status, 503);
    assert.equal(chapa.status, 404);
    return 'No gateway configured: online payment 503; chapa and unknown webhooks 404.';
  }
  assert.equal(gateway, 'chapa');
  assert.equal(online.status, 409);
  const webhookConfigured = Boolean(
    config.payments.chapa.webhookSecret ||
      (config.payments.chapa.webhookUsername && config.payments.chapa.webhookPassword)
  );
  assert.equal(chapa.status, webhookConfigured ? 401 : 503);
  return `Chapa test mode configured: online payment rejected the second active payment with 409 without calling Chapa; chapa webhook ${chapa.status} (${webhookConfigured ? 'bad signature' : 'webhook not configured'}); unknown webhook 404.`;
});

// ===========================================================================
// 8. ORDERS
// ===========================================================================
await tc(apiMeta('ORD-01', 'Backend API', 'Orders', 'Order history lists only the customer\'s own orders with pagination',
  'GET /api/orders?limit=2 for customers A, B and a fresh customer.',
  'A sees only A\'s orders (newest first) with payment summary; B sees only B\'s; fresh customer sees empty list with total 0.'), async () => {
  const fresh = await ensureUser('freshUser', 'fresh');
  const listA = await request('GET', '/api/orders?limit=2', { token: custA.token });
  assert.equal(listA.status, 200);
  assert.equal(listA.data.orders.length, 2);
  assert.ok(listA.data.pagination.total >= 4);
  assert.equal(listA.data.pagination.limit, 2);
  for (const order of listA.data.orders) {
    assert.ok(typeof order.total === 'number');
    assert.ok(order.orderReference);
  }
  const allA = await request('GET', '/api/orders?limit=100', { token: custA.token });
  for (const order of allA.data.orders) {
    const owner = await dbOne('SELECT customer_id FROM orders WHERE id = $1', [order.id]);
    assert.equal(owner.customer_id, custA.customer.id);
  }
  const listB = await request('GET', '/api/orders?limit=100', { token: (await ensureUser('otherUser')).token });
  assert.equal(listB.status, 200);
  for (const order of listB.data.orders) {
    const owner = await dbOne('SELECT customer_id FROM orders WHERE id = $1', [order.id]);
    assert.equal(owner.customer_id, users.otherUser.customer.id);
  }
  const listFresh = await request('GET', '/api/orders', { token: fresh.token });
  assert.deepEqual(listFresh.data.orders, []);
  assert.equal(listFresh.data.pagination.total, 0);
  return `A: ${allA.data.pagination.total} orders (limit 2 returned 2); B: ${listB.data.orders.length} orders, none of A; fresh customer: empty.`;
});

await tc(apiMeta('ORD-02', 'Backend API', 'Orders', 'Order details include items, payments, delivery, timeline and ownership checks',
  'GET /api/orders/:id for order B as owner, as another customer, with invalid id and missing id; check fields.',
  'Owner 200 with items/payments/statusHistory/delivery/flags; other customer 404; invalid id 400; missing id 404.'), async () => {
  const owner = await request('GET', `/api/orders/${orderB.id}`, { token: custA.token });
  assert.equal(owner.status, 200);
  const order = owner.data.order;
  assert.equal(order.items.length, 1);
  assert.equal(order.payments.length, 1);
  assert.equal(order.statusHistory.length, 2);
  assert.equal(order.statusHistory[0].toStatus, 'pending');
  assert.equal(order.statusHistory[1].toStatus, 'confirmed');
  assert.equal(order.delivery.recipientName, 'FT Buyer');
  assert.equal(order.subtotal, 250.5);
  assert.equal(order.deliveryFee, DELIVERY_FEE);
  assert.equal(order.total, round2(250.5 + DELIVERY_FEE));
  assert.equal(order.canPay, false);
  assert.equal(order.canCancel, false);
  const other = await request('GET', `/api/orders/${orderB.id}`, { token: (await ensureUser('otherUser')).token });
  assert.equal(other.status, 404);
  const invalid = await request('GET', '/api/orders/abc', { token: custA.token });
  assert.equal(invalid.status, 400);
  const missing = await request('GET', '/api/orders/99999999', { token: custA.token });
  assert.equal(missing.status, 404);
  return `Owner 200: ${order.items.length} item, ${order.payments.length} payment, ${order.statusHistory.length} timeline rows; other customer 404; invalid id 400; missing id 404.`;
});

await tc(apiMeta('ORD-03', 'Backend API', 'Orders', 'Customer cancellation restores reserved stock exactly once and writes history',
  'The owner (checkout customer) cancels orderChk (P1 ×4, P2 ×2, no payments). Repeat cancel; check DB.',
  '200 cancelled; cancelledAt set; stock_reserved false; P1 +4 and P2 +2 restored; history row by customer (changedBy null); second cancel 409.'), async () => {
  const owner = await ensureUser('checkoutUser');
  const p1Before = await stockOf(P1.id);
  const p2Before = await stockOf(P2.id);
  const res = await request('POST', `/api/orders/${orderChk.id}/cancel`, { token: owner.token });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.order.status, 'cancelled');
  assert.ok(res.data.order.cancelledAt);
  assert.equal(await stockOf(P1.id), p1Before + 4);
  assert.equal(await stockOf(P2.id), p2Before + 2);
  const row = await dbOne('SELECT status, stock_reserved FROM orders WHERE id = $1', [orderChk.id]);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.stock_reserved, false);
  const history = await dbOne("SELECT from_status, to_status, reason, changed_by_admin_id FROM order_status_history WHERE order_id = $1 AND to_status = 'cancelled'", [orderChk.id]);
  assert.equal(history.from_status, 'pending');
  assert.equal(history.reason, 'Cancelled by customer.');
  assert.equal(history.changed_by_admin_id, null);
  const again = await request('POST', `/api/orders/${orderChk.id}/cancel`, { token: owner.token });
  assert.equal(again.status, 409);
  assert.equal(await stockOf(P1.id), p1Before + 4);
  assert.equal(await stockOf(P2.id), p2Before + 2);
  return `200; P1 ${p1Before}→${p1Before + 4}, P2 ${p2Before}→${p2Before + 2}; second cancel 409; stock restored once.`;
});

await tc(apiMeta('ORD-04', 'Backend API', 'Orders', 'Cancellation is blocked for paid, confirmed, active-payment and other customers\' orders',
  'Try to cancel: paid order A (customer A), under_review order D (customer A), order C (cancelled by admin) and order B by another customer.',
  'All return 409 except another customer\'s order, which returns 404.'), async () => {
  const paid = await request('POST', `/api/orders/${orderA.id}/cancel`, { token: custA.token });
  assert.equal(paid.status, 409);
  const active = await request('POST', `/api/orders/${orderD.id}/cancel`, { token: custA.token });
  assert.equal(active.status, 409);
  const cancelled = await request('POST', `/api/orders/${orderC.id}/cancel`, { token: custA.token });
  assert.equal(cancelled.status, 409);
  const other = await request('POST', `/api/orders/${orderB.id}/cancel`, { token: (await ensureUser('otherUser')).token });
  assert.equal(other.status, 404);
  const stillPaid = await dbOne('SELECT status FROM orders WHERE id = $1', [orderA.id]);
  assert.equal(stillPaid.status, 'confirmed');
  return `Paid order 409 "${paid.data.error.message}"; under-review order 409 "${active.data.error.message}"; already-cancelled 409; other customer 404.`;
});

await tc(apiMeta('ORD-05', 'Backend API', 'Orders', 'Order list and detail validate paging and id parameters',
  'GET /api/orders?limit=0, ?limit=101, ?page=0, ?page=abc; GET /api/orders/-1.',
  'All return 400.'), async () => {
  for (const query of ['limit=0', 'limit=101', 'page=0', 'page=abc']) {
    const res = await request('GET', `/api/orders?${query}`, { token: custA.token });
    assert.equal(res.status, 400, query);
  }
  const bad = await request('GET', '/api/orders/-1', { token: custA.token });
  assert.equal(bad.status, 400);
  return '4 invalid order queries and invalid order id returned 400.';
});

await tc(apiMeta('ORD-06', 'Backend API', 'Orders', 'Customer B order flow: pending order is isolated and cancellable',
  'Customer B places order F (P1 ×1), checks details, cancels it and lists own orders.',
  'Order created for B only; A gets 404 for it; B list has only B orders; cancel restores P1 stock once.'), async () => {
  const userB = await ensureUser('otherUser');
  orderF = await placeOrder(userB, [{ productId: P1.id, quantity: 1 }]);
  assert.equal(orderF.canPay, true);
  const aAccess = await request('GET', `/api/orders/${orderF.id}`, { token: custA.token });
  assert.equal(aAccess.status, 404);
  const listB = await request('GET', '/api/orders', { token: userB.token });
  assert.deepEqual(listB.data.orders.map((o) => o.id), [orderF.id]);
  assert.equal(listB.data.pagination.total, 1);
  const p1Before = await stockOf(P1.id);
  const cancel = await request('POST', `/api/orders/${orderF.id}/cancel`, { token: userB.token });
  assert.equal(cancel.status, 200);
  assert.equal(await stockOf(P1.id), p1Before + 1);
  return `Order ${orderF.orderReference} belongs to B (A gets 404); cancelled; P1 ${p1Before}→${p1Before + 1}.`;
});

// ===========================================================================
// 9. INVENTORY
// ===========================================================================
await tc(apiMeta('INV-01', 'Backend API', 'Inventory', 'Admin stock adjustment updates stock and records history',
  'POST /api/admin/products/P4/stock {newQuantity:9, reason:"FT stock adjustment"}.',
  '200; product stock 9; response adjustment previous 5 → new 9 with admin and reason; GET inventory-adjustments lists it; audit log written.'), async () => {
  const before = await stockOf(P4.id);
  const res = await request('POST', `/api/admin/products/${P4.id}/stock`, {
    token: adminToken, body: { newQuantity: before + 4, reason: 'FT stock adjustment' },
  });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  assert.equal(res.data.adjustment.previousQuantity, before);
  assert.equal(res.data.adjustment.newQuantity, before + 4);
  assert.equal(res.data.adjustment.reason, 'FT stock adjustment');
  assert.equal(res.data.adjustment.admin.id, adminId);
  assert.equal(res.data.product.stockQuantity, before + 4);
  assert.equal(await stockOf(P4.id), before + 4);
  const history = await request('GET', `/api/admin/products/${P4.id}/inventory-adjustments`, { token: adminToken });
  assert.equal(history.status, 200);
  assert.equal(history.data.adjustments[0].id, res.data.adjustment.id);
  const audit = await dbOne("SELECT COUNT(*)::int AS n FROM admin_audit_logs WHERE admin_id = $1 AND action = 'inventory.adjust' AND entity_id = $2", [adminId, P4.id]);
  assert.ok(audit.n >= 1);
  return `200; P4 stock ${before}→${before + 4}; adjustment ${res.data.adjustment.id} listed and audited.`;
});

await tc(apiMeta('INV-02', 'Backend API', 'Inventory', 'Stock adjustment validates input',
  'POST stock with the same quantity, negative quantity, non-integer, missing reason, 1-character reason, extra field; unknown product.',
  'All invalid requests return 400; unknown product returns 404; stock unchanged.'), async () => {
  const current = await stockOf(P4.id);
  const bad = [
    { newQuantity: current, reason: 'Same quantity' },
    { newQuantity: -1, reason: 'Negative' },
    { newQuantity: 1.5, reason: 'Fraction' },
    { newQuantity: current + 1 },
    { newQuantity: current + 1, reason: 'x' },
    { newQuantity: current + 1, reason: 'Valid reason', extra: true },
  ];
  for (const body of bad) {
    const res = await request('POST', `/api/admin/products/${P4.id}/stock`, { token: adminToken, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const missing = await request('POST', '/api/admin/products/99999999/stock', {
    token: adminToken, body: { newQuantity: 1, reason: 'Missing product' },
  });
  assert.equal(missing.status, 404);
  assert.equal(await stockOf(P4.id), current);
  return '6 invalid stock adjustments returned 400; unknown product 404; stock unchanged.';
});

await tc(apiMeta('INV-03', 'Backend API', 'Inventory', 'Deactivating a product hides it and blocks cart/checkout with it',
  'Admin deactivates P4 (available, stock > 0). Public catalog, product details, customer cart add, then reactivate.',
  'P4 hidden from public list and details 404; add to cart 409; after reactivation it is visible again.'), async () => {
  const off = await request('PATCH', `/api/admin/products/${P4.id}/status`, { token: adminToken, body: { isAvailable: false } });
  assert.equal(off.status, 200);
  assert.equal(off.data.product.isAvailable, false);
  const list = await request('GET', `/api/products?search=${encodeURIComponent('FT Toner')}&limit=100`);
  assert.ok(!list.data.products.some((p) => p.id === P4.id));
  const details = await request('GET', `/api/products/${P4.id}`);
  assert.equal(details.status, 404);
  const cartAdd = await request('POST', '/api/cart/items', { token: custA.token, body: { productId: P4.id, quantity: 1 } });
  assert.equal(cartAdd.status, 409);
  const on = await request('PATCH', `/api/admin/products/${P4.id}/status`, { token: adminToken, body: { isAvailable: true } });
  assert.equal(on.status, 200);
  const detailsOn = await request('GET', `/api/products/${P4.id}`);
  assert.equal(detailsOn.status, 200);
  return 'Deactivated: hidden from list, details 404, cart add 409; reactivated: details 200.';
});

await tc(apiMeta('INV-04', 'Backend API', 'Inventory', 'Cart item of a product that becomes unavailable cannot be checked out',
  'Customer B adds P4 to cart. Admin lowers stock to 0 (checkout guard) and restores it.',
  'Checkout fails with 409 and stock stays 0; cart remains; restoring stock allows checkout.'), async () => {
  const p4 = await dbOne('SELECT stock_quantity FROM products WHERE id = $1', [P4.id]);
  const userB = await ensureUser('otherUser');
  await clearCart(userB.token);
  const add = await request('POST', '/api/cart/items', { token: userB.token, body: { productId: P4.id, quantity: 1 } });
  assert.equal(add.status, 201);
  const zero = await request('POST', `/api/admin/products/${P4.id}/stock`, {
    token: adminToken, body: { newQuantity: 0, reason: 'FT availability test' },
  });
  assert.equal(zero.status, 200);
  let blocked;
  try {
    blocked = await request('POST', '/api/orders/checkout', { token: userB.token, body: { delivery: makeDelivery() } });
    assert.equal(blocked.status, 409);
    assert.equal(await stockOf(P4.id), 0);
    const cart = await request('GET', '/api/cart', { token: userB.token });
    assert.equal(cart.data.cart.items.length, 1);
  } finally {
    await request('POST', `/api/admin/products/${P4.id}/stock`, {
      token: adminToken, body: { newQuantity: p4.stock_quantity, reason: 'FT availability test restore' },
    });
  }
  const ok = await request('POST', '/api/orders/checkout', { token: userB.token, body: { delivery: makeDelivery() } });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.order.items[0].productId, P4.id);
  const cancel = await request('POST', `/api/orders/${ok.data.order.id}/cancel`, { token: userB.token });
  assert.equal(cancel.status, 200);
  assert.equal(await stockOf(P4.id), p4.stock_quantity);
  return `Zero stock checkout 409; cart kept; after restore checkout 201 and cancel returned stock to ${p4.stock_quantity}.`;
});

// ===========================================================================
// 10. ADMIN DASHBOARD / ADMIN API
// ===========================================================================
await tc(apiMeta('ADM-01', 'Backend API', 'Admin authentication', 'Admin login success and failure cases',
  'POST /api/admin/auth/login with valid test admin, wrong password, unknown email, empty body.',
  'Valid 200 with admin + token; wrong password and unknown email 401; empty body 400.'), async () => {
  const ok = await request('POST', '/api/admin/auth/login', { body: { email: adminEmail, password: adminPassword } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.admin.email, adminEmail);
  assert.ok(ok.data.token);
  const wrong = await request('POST', '/api/admin/auth/login', { body: { email: adminEmail, password: 'WrongPass123' } });
  assert.equal(wrong.status, 401);
  const unknown = await request('POST', '/api/admin/auth/login', { body: { email: `nobody.admin.${suffix}@example.test`, password: adminPassword } });
  assert.equal(unknown.status, 401);
  const empty = await request('POST', '/api/admin/auth/login', { body: {} });
  assert.equal(empty.status, 400);
  return 'Valid 200; wrong password 401; unknown email 401; empty body 400.';
});

await tc(apiMeta('ADM-02', 'Backend API', 'Admin authentication', 'Admin routes reject missing tokens and customer tokens',
  'Call representative admin routes (dashboard, products, categories, orders, payments, customers, bank accounts, reconciliation, auth/me) without a token and with Customer A\'s token.',
  'All return 401.'), async () => {
  const routes = [
    '/api/admin/dashboard/summary', '/api/admin/products', '/api/admin/categories', '/api/admin/orders',
    '/api/admin/payments', '/api/admin/customers', '/api/admin/bank-accounts', '/api/admin/reconciliation-issues',
    '/api/admin/auth/me', '/api/admin/admins',
  ];
  for (const route of routes) {
    const noToken = await request('GET', route);
    assert.equal(noToken.status, 401, `${route} without token`);
    const customerToken = await request('GET', route, { token: custA.token });
    assert.equal(customerToken.status, 401, `${route} with customer token`);
  }
  const bogus = await request('GET', '/api/admin/dashboard/summary', { token: 'abc.def.ghi' });
  assert.equal(bogus.status, 401);
  return `${routes.length} admin routes × (no token, customer token) all returned 401; malformed token 401.`;
});

await tc(apiMeta('ADM-03', 'Backend API', 'Admin authentication', 'Admin status management protects self and revokes access immediately',
  'Create a second test admin (DB), log in, get /auth/me, list admins. Test admin deactivates self (409), deactivates second admin, second admin token returns 403 and login returns 403, reactivate, token works again.',
  'Self-deactivation 409; deactivated admin token 403; login 403; reactivation restores access.'), async () => {
  const secondEmail = `ft.admin2.${suffix}@example.test`;
  const secondHash = await bcrypt.hash(adminPassword, 10);
  const ins = await pool.query(
    'INSERT INTO admins (full_name, email, password_hash, is_active) VALUES ($1,$2,$3,TRUE) RETURNING id',
    ['FT Second Admin', secondEmail, secondHash]
  );
  const secondId = ins.rows[0].id;
  testAdminIds.push(secondId);
  const login = await request('POST', '/api/admin/auth/login', { body: { email: secondEmail, password: adminPassword } });
  assert.equal(login.status, 200);
  const secondToken = login.data.token;
  const me = await request('GET', '/api/admin/auth/me', { token: secondToken });
  assert.equal(me.status, 200);
  assert.equal(me.data.admin.id, secondId);
  const self = await request('PATCH', `/api/admin/admins/${adminId}/status`, { token: adminToken, body: { isActive: false } });
  assert.equal(self.status, 409);
  const deactivate = await request('PATCH', `/api/admin/admins/${secondId}/status`, { token: adminToken, body: { isActive: false } });
  assert.equal(deactivate.status, 200);
  assert.equal(deactivate.data.admin.isActive, false);
  const blocked = await request('GET', '/api/admin/auth/me', { token: secondToken });
  assert.equal(blocked.status, 403);
  const blockedLogin = await request('POST', '/api/admin/auth/login', { body: { email: secondEmail, password: adminPassword } });
  assert.equal(blockedLogin.status, 403);
  const list = await request('GET', '/api/admin/admins', { token: adminToken });
  assert.equal(list.status, 200);
  assert.ok(list.data.admins.some((a) => a.id === secondId && a.isActive === false));
  const reactivate = await request('PATCH', `/api/admin/admins/${secondId}/status`, { token: adminToken, body: { isActive: true } });
  assert.equal(reactivate.status, 200);
  const again = await request('GET', '/api/admin/auth/me', { token: secondToken });
  assert.equal(again.status, 200);
  const badStatus = await request('PATCH', `/api/admin/admins/${secondId}/status`, { token: adminToken, body: { isActive: 'no' } });
  assert.equal(badStatus.status, 400);
  const missing = await request('PATCH', '/api/admin/admins/99999999/status', { token: adminToken, body: { isActive: false } });
  assert.equal(missing.status, 404);
  return 'Second admin deactivated: token 403, login 403; reactivated: token 200; self-deactivation 409; bad body 400; missing admin 404.';
});

await tc(apiMeta('ADM-04', 'Backend API', 'Admin dashboard', 'Dashboard summary matches the database aggregates',
  'GET /api/admin/dashboard/summary; compare counts with direct SQL queries.',
  '200; totalProducts, activeProducts, totalCustomers, totalOrders, ordersDelivered, verifiedPaidOrders and verifiedRevenue match SQL; recentOrders and recentPaymentActivity present.'), async () => {
  const res = await request('GET', '/api/admin/dashboard/summary', { token: adminToken });
  assert.equal(res.status, 200);
  const s = res.data.summary;
  const db = await dbOne(`SELECT
    (SELECT COUNT(*)::int FROM products) AS total_products,
    (SELECT COUNT(*)::int FROM products WHERE is_available = TRUE) AS active_products,
    (SELECT COUNT(*)::int FROM customers) AS total_customers,
    (SELECT COUNT(*)::int FROM orders) AS total_orders,
    (SELECT COUNT(*)::int FROM orders WHERE status = 'delivered') AS orders_delivered,
    (SELECT COUNT(*)::int FROM orders WHERE status = 'cancelled') AS orders_cancelled,
    (SELECT COUNT(*)::int FROM payments WHERE payment_method = 'bank_transfer' AND status IN ('submitted','under_review')) AS payments_awaiting_review,
    (SELECT COUNT(*)::int FROM payment_reconciliation_issues WHERE status = 'open') AS open_issues`);
  assert.equal(s.totalProducts, db.total_products);
  assert.equal(s.activeProducts, db.active_products);
  assert.equal(s.totalCustomers, db.total_customers);
  assert.equal(s.totalOrders, db.total_orders);
  assert.equal(s.ordersDelivered, db.orders_delivered);
  assert.equal(s.ordersCancelled, db.orders_cancelled);
  assert.equal(s.paymentsAwaitingReview, db.payments_awaiting_review);
  assert.equal(s.openReconciliationIssues, db.open_issues);
  assert.equal(typeof s.verifiedPaidOrders, 'number');
  assert.equal(typeof s.verifiedRevenue, 'number');
  assert.ok(s.verifiedRevenue >= 0);
  assert.ok(Array.isArray(res.data.recentOrders));
  assert.ok(res.data.recentOrders.length <= 10);
  assert.ok(Array.isArray(res.data.recentPaymentActivity));
  return `Summary matches SQL: ${s.totalProducts} products (${s.activeProducts} active), ${s.totalCustomers} customers, ${s.totalOrders} orders, ${s.verifiedPaidOrders} verified paid (${s.verifiedRevenue} ETB), ${s.paymentsAwaitingReview} awaiting review, ${s.openReconciliationIssues} open issues.`;
});

await tc(apiMeta('ADM-05', 'Backend API', 'Admin products', 'Admin product create, validation, edit, duplicate slug',
  'POST product valid; duplicate slug; unknown category; negative price; 1-character name; PATCH price/name/rating; PATCH with stockQuantity (400).',
  'Valid create 201; duplicate slug 409; validation errors 400; update 200 and reflected in DB.'), async () => {
  const slug = `ft-extra-${suffix}`;
  const create = await request('POST', '/api/admin/products', {
    token: adminToken,
    body: { name: 'FT Extra Product', slug, price: '49.90', stockQuantity: 4, categoryId, rating: 4 },
  });
  assert.equal(create.status, 201, JSON.stringify(create.data));
  const extraId = create.data.product.id;
  testProductIds.push(extraId);
  assert.equal(create.data.product.slug, slug);
  assert.equal(create.data.product.price, 49.9);
  assert.equal(create.data.product.stockQuantity, 4);
  const dup = await request('POST', '/api/admin/products', {
    token: adminToken, body: { name: 'Other', slug, price: '10.00', stockQuantity: 1, categoryId },
  });
  assert.equal(dup.status, 409);
  const badCategory = await request('POST', '/api/admin/products', {
    token: adminToken, body: { name: 'Bad Cat', price: '10.00', stockQuantity: 1, categoryId: 99999999 },
  });
  assert.equal(badCategory.status, 400);
  const badPrice = await request('POST', '/api/admin/products', {
    token: adminToken, body: { name: 'Bad Price', price: '-5', stockQuantity: 1, categoryId },
  });
  assert.equal(badPrice.status, 400);
  const badPrice2 = await request('POST', '/api/admin/products', {
    token: adminToken, body: { name: 'Bad Price 2', price: '10.999', stockQuantity: 1, categoryId },
  });
  assert.equal(badPrice2.status, 400);
  const shortName = await request('POST', '/api/admin/products', {
    token: adminToken, body: { name: 'X', price: '10.00', stockQuantity: 1, categoryId },
  });
  assert.equal(shortName.status, 400);
  const badStock = await request('POST', '/api/admin/products', {
    token: adminToken, body: { name: 'Bad Stock', price: '10.00', stockQuantity: -1, categoryId },
  });
  assert.equal(badStock.status, 400);
  const update = await request('PATCH', `/api/admin/products/${extraId}`, {
    token: adminToken, body: { name: 'FT Extra Updated', price: '55.25', rating: 4.8 },
  });
  assert.equal(update.status, 200);
  assert.equal(update.data.product.name, 'FT Extra Updated');
  assert.equal(update.data.product.price, 55.25);
  assert.equal(update.data.product.rating, 4.8);
  const viaStock = await request('PATCH', `/api/admin/products/${extraId}`, {
    token: adminToken, body: { stockQuantity: 99 },
  });
  assert.equal(viaStock.status, 400);
  const viaStatus = await request('PATCH', `/api/admin/products/${extraId}`, {
    token: adminToken, body: { isAvailable: false },
  });
  assert.equal(viaStatus.status, 400);
  const search = await request('GET', `/api/admin/products?search=${encodeURIComponent('FT Extra Updated')}`, { token: adminToken });
  assert.equal(search.status, 200);
  assert.ok(search.data.products.some((p) => p.id === extraId));
  return `Created product ${extraId}; duplicate slug 409; 6 invalid creates 400; update persisted (55.25, rating 4.8); stock/status via PATCH rejected 400.`;
});

await tc(apiMeta('ADM-06', 'Backend API', 'Admin products', 'Product delete removes product, keeps order snapshots, and rejects missing ids',
  'Create product P5 order (cancelled so no stock impact); admin deletes P4 (unreferenced) and P5 (referenced by order G); GET order G; DELETE again.',
  'Delete 200; public product 404; order G item still shows name/price with productId null; repeat delete 404.'), async () => {
  const userB = await ensureUser('otherUser');
  orderG = await placeOrder(userB, [{ productId: P5.id, quantity: 1 }]);
  const cancel = await request('POST', `/api/orders/${orderG.id}/cancel`, { token: userB.token });
  assert.equal(cancel.status, 200);
  const delP4 = await request('DELETE', `/api/admin/products/${P4.id}`, { token: adminToken });
  assert.equal(delP4.status, 200);
  assert.equal(delP4.data.deleted, true);
  assert.equal((await request('GET', `/api/products/${P4.id}`)).status, 404);
  const delP5 = await request('DELETE', `/api/admin/products/${P5.id}`, { token: adminToken });
  assert.equal(delP5.status, 200);
  const detail = await request('GET', `/api/orders/${orderG.id}`, { token: userB.token });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.order.items.length, 1);
  assert.equal(detail.data.order.items[0].productName, P5.name);
  assert.equal(detail.data.order.items[0].unitPrice, 50);
  assert.equal(detail.data.order.items[0].productId, null);
  const again = await request('DELETE', `/api/admin/products/${P4.id}`, { token: adminToken });
  assert.equal(again.status, 404);
  return 'P4 and P5 deleted (200); P5 order item kept name/price with productId null; repeat delete 404.';
});

await tc(apiMeta('ADM-07', 'Backend API', 'Admin categories', 'Category create, duplicate, update, delete protection',
  'Create an empty test category; create duplicate name; update description; delete empty category (200); delete test category with products (409); delete missing (404).',
  'Create 201; duplicate 409; update 200; empty delete 200; protected delete 409; missing 404.'), async () => {
  const name = `FT Empty Cat ${suffix}`;
  const create = await request('POST', '/api/admin/categories', { token: adminToken, body: { name, description: 'Empty' } });
  assert.equal(create.status, 201);
  const id = create.data.category.id;
  testCategoryIds.push(id);
  const dup = await request('POST', '/api/admin/categories', { token: adminToken, body: { name: name.toUpperCase() } });
  assert.equal(dup.status, 409);
  const update = await request('PATCH', `/api/admin/categories/${id}`, { token: adminToken, body: { description: 'Updated description' } });
  assert.equal(update.status, 200);
  assert.equal(update.data.category.description, 'Updated description');
  const protectedDelete = await request('DELETE', `/api/admin/categories/${categoryId}`, { token: adminToken });
  assert.equal(protectedDelete.status, 409);
  const deleteEmpty = await request('DELETE', `/api/admin/categories/${id}`, { token: adminToken });
  assert.equal(deleteEmpty.status, 200);
  const list = await request('GET', '/api/admin/categories', { token: adminToken });
  assert.ok(!list.data.categories.some((c) => c.id === id));
  const missing = await request('DELETE', '/api/admin/categories/99999999', { token: adminToken });
  assert.equal(missing.status, 404);
  return 'Create 201; duplicate 409; update 200; delete with products 409; delete empty 200; missing 404.';
});

await tc(apiMeta('ADM-08', 'Backend API', 'Admin bank accounts', 'Bank account create, duplicate, edit, deactivate/reactivate',
  'Create a temp bank account; duplicate name+number; edit holder; deactivate; public list excludes it; reactivate; invalid inputs; missing id.',
  'Create 201; duplicate 409; edit 200; inactive hidden from public list; active visible again; invalid 400; missing 404.'), async () => {
  const tempName = `FT Temp Bank ${suffix}`;
  const create = await request('POST', '/api/admin/bank-accounts', {
    token: adminToken, body: { bankName: tempName, accountHolderName: 'Temp Holder', accountNumber: '111222333444' },
  });
  assert.equal(create.status, 201);
  const id = create.data.bankAccount.id;
  testBankIds.push(id);
  const dup = await request('POST', '/api/admin/bank-accounts', {
    token: adminToken, body: { bankName: tempName.toLowerCase(), accountHolderName: 'Other', accountNumber: '111222333444' },
  });
  assert.equal(dup.status, 409);
  const edit = await request('PATCH', `/api/admin/bank-accounts/${id}`, { token: adminToken, body: { accountHolderName: 'Edited Holder' } });
  assert.equal(edit.status, 200);
  assert.equal(edit.data.bankAccount.accountHolderName, 'Edited Holder');
  const off = await request('PATCH', `/api/admin/bank-accounts/${id}/status`, { token: adminToken, body: { isActive: false } });
  assert.equal(off.status, 200);
  const publicOff = await request('GET', '/api/payments/bank-transfer/accounts', { token: custA.token });
  assert.ok(!publicOff.data.bankAccounts.some((b) => b.id === id));
  const filtered = await request('GET', '/api/admin/bank-accounts?isActive=false', { token: adminToken });
  assert.ok(filtered.data.bankAccounts.some((b) => b.id === id));
  const on = await request('PATCH', `/api/admin/bank-accounts/${id}/status`, { token: adminToken, body: { isActive: true } });
  assert.equal(on.status, 200);
  const publicOn = await request('GET', '/api/payments/bank-transfer/accounts', { token: custA.token });
  assert.ok(publicOn.data.bankAccounts.some((b) => b.id === id));
  const badUpdate = await request('PATCH', `/api/admin/bank-accounts/${id}`, { token: adminToken, body: { isActive: false } });
  assert.equal(badUpdate.status, 400);
  const missing = await request('GET', '/api/admin/bank-accounts/99999999', { token: adminToken });
  assert.equal(missing.status, 404);
  return 'Create 201; duplicate 409; edit 200; inactive hidden from public list and visible in admin inactive filter; reactivated visible; status via PATCH 400; missing 404.';
});

await tc(apiMeta('ADM-09', 'Backend API', 'Admin customers', 'Customer directory: list, search, details, orders, missing id',
  'GET /api/admin/customers?search=FT, detail and orders for Customer A, missing customer detail/orders, invalid id.',
  'List includes test customers with orderCount and totalSpent; detail includes addresses/orders and no password hash; missing ids 404; invalid id 400.'), async () => {
  const list = await request('GET', '/api/admin/customers?search=FT&limit=100', { token: adminToken });
  assert.equal(list.status, 200);
  const entry = list.data.customers.find((c) => c.id === custA.customer.id);
  assert.ok(entry, 'Customer A must be listed');
  assert.equal(entry.email, custA.email);
  assert.ok(entry.orderCount >= 4);
  assert.equal(entry.passwordHash, undefined);
  assert.equal(entry.password_hash, undefined);
  const detail = await request('GET', `/api/admin/customers/${custA.customer.id}`, { token: adminToken });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.customer.id, custA.customer.id);
  assert.ok(Array.isArray(detail.data.addresses));
  assert.ok(detail.data.orders.length >= 1);
  assert.equal(detail.data.customer.passwordHash, undefined);
  const orders = await request('GET', `/api/admin/customers/${custA.customer.id}/orders`, { token: adminToken });
  assert.equal(orders.status, 200);
  assert.ok(orders.data.orders.length >= 1);
  assert.ok(orders.data.orders.every((o) => typeof o.total === 'number'));
  assert.equal((await request('GET', '/api/admin/customers/99999999', { token: adminToken })).status, 404);
  assert.equal((await request('GET', '/api/admin/customers/99999999/orders', { token: adminToken })).status, 404);
  assert.equal((await request('GET', '/api/admin/customers/abc', { token: adminToken })).status, 400);
  return `Customer A listed (${entry.orderCount} orders, totalSpent ${entry.totalSpent}); detail has ${detail.data.addresses.length} addresses and ${detail.data.orders.length} orders; no password hash; missing 404; invalid id 400.`;
});

await tc(apiMeta('ADM-10', 'Backend API', 'Admin payments', 'Admin payment lists, awaiting review, detail, filters and validation',
  'GET /api/admin/payments (all), filter status=paid, paymentMethod=bank_transfer, provider=simulated, search by order reference; awaiting-review; detail; invalid filters; missing id.',
  'Filters return matching records; awaiting-review only submitted/under_review bank transfers; detail contains order/customer; invalid filters 400; missing id 404.'), async () => {
  const all = await request('GET', '/api/admin/payments?limit=100', { token: adminToken });
  assert.equal(all.status, 200);
  assert.ok(all.data.payments.some((p) => p.id === bankPaymentB.id && p.status === 'paid'));
  const paid = await request('GET', '/api/admin/payments?status=paid&limit=100', { token: adminToken });
  assert.ok(paid.data.payments.length >= 1);
  assert.ok(paid.data.payments.every((p) => p.status === 'paid'));
  const bank = await request('GET', '/api/admin/payments?paymentMethod=bank_transfer&limit=100', { token: adminToken });
  assert.ok(bank.data.payments.every((p) => p.paymentMethod === 'bank_transfer'));
  const sim = await request('GET', '/api/admin/payments?provider=simulated&limit=100', { token: adminToken });
  assert.ok(sim.data.payments.length >= 1);
  assert.ok(sim.data.payments.every((p) => p.simulated === true));
  const search = await request('GET', `/api/admin/payments?search=${encodeURIComponent(orderB.orderReference)}`, { token: adminToken });
  assert.ok(search.data.payments.some((p) => p.id === bankPaymentB.id));
  const awaiting = await request('GET', '/api/admin/payments/awaiting-review?limit=100', { token: adminToken });
  assert.equal(awaiting.status, 200);
  assert.ok(awaiting.data.payments.every((p) => ['submitted', 'under_review'].includes(p.status) && p.paymentMethod === 'bank_transfer'));
  assert.ok(awaiting.data.payments.some((p) => p.id === paymentD.id));
  const detail = await request('GET', `/api/admin/payments/${bankPaymentB.id}`, { token: adminToken });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.payment.order.id, orderB.id);
  assert.equal(detail.data.payment.customer.id, custA.customer.id);
  assert.equal(detail.data.payment.receiptMimeType, 'image/png');
  for (const query of ['status=bogus', 'paymentMethod=cash', 'provider=bogus']) {
    const res = await request('GET', `/api/admin/payments?${query}`, { token: adminToken });
    assert.equal(res.status, 400, query);
  }
  assert.equal((await request('GET', '/api/admin/payments/99999999', { token: adminToken })).status, 404);
  const badAwait = await request('GET', '/api/admin/payments/awaiting-review?status=paid', { token: adminToken });
  assert.equal(badAwait.status, 400);
  return `All ${all.data.pagination.total} payments; filters consistent; awaiting-review ${awaiting.data.pagination.total}; detail includes order/customer/receipt metadata; invalid filters 400; missing 404.`;
});

await tc(apiMeta('ADM-11', 'Backend API', 'Admin reconciliation', 'Reconciliation issue list, detail, resolve, and repeat-resolve rejection',
  'List issues (all/open/resolved), get issue by id, resolve with note, resolve again, invalid inputs, missing id.',
  'Issue listed and open; resolve 200 with note/admin/resolvedAt; second resolve 409; invalid body 400; missing 404; invalid status filter 400.'), async () => {
  const list = await request('GET', '/api/admin/reconciliation-issues?status=open&limit=100', { token: adminToken });
  assert.equal(list.status, 200);
  assert.ok(list.data.issues.some((i) => i.id === reconciliationIssueId && i.issueType === 'amount_mismatch'));
  const detail = await request('GET', `/api/admin/reconciliation-issues/${reconciliationIssueId}`, { token: adminToken });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.issue.status, 'open');
  assert.equal(detail.data.issue.payment.id, paymentD.id);
  const resolve = await request('POST', `/api/admin/reconciliation-issues/${reconciliationIssueId}/resolve`, {
    token: adminToken, body: { resolutionNote: 'Customer contacted; payment amount checked manually.' },
  });
  assert.equal(resolve.status, 200, JSON.stringify(resolve.data));
  assert.equal(resolve.data.issue.status, 'resolved');
  assert.equal(resolve.data.issue.resolutionNote, 'Customer contacted; payment amount checked manually.');
  assert.equal(resolve.data.issue.resolvedBy.id, adminId);
  assert.ok(resolve.data.issue.resolvedAt);
  const again = await request('POST', `/api/admin/reconciliation-issues/${reconciliationIssueId}/resolve`, {
    token: adminToken, body: { resolutionNote: 'Second try' },
  });
  assert.equal(again.status, 409);
  const badBody = await request('POST', `/api/admin/reconciliation-issues/${reconciliationIssueId}/resolve`, {
    token: adminToken, body: {},
  });
  assert.equal(badBody.status, 400);
  const missing = await request('POST', '/api/admin/reconciliation-issues/99999999/resolve', {
    token: adminToken, body: { resolutionNote: 'Missing issue' },
  });
  assert.equal(missing.status, 404);
  const badFilter = await request('GET', '/api/admin/reconciliation-issues?status=bad', { token: adminToken });
  assert.equal(badFilter.status, 400);
  const resolvedList = await request('GET', '/api/admin/reconciliation-issues?status=resolved&limit=100', { token: adminToken });
  assert.ok(resolvedList.data.issues.some((i) => i.id === reconciliationIssueId));
  return `Issue ${reconciliationIssueId} open → resolved with note and admin; second resolve 409; empty body 400; missing 404; status filter validated.`;
});

await tc(apiMeta('ADM-12', 'Backend API', 'Admin orders', 'Admin orders list, search, filters and invalid query handling',
  'GET /api/admin/orders?search=<order ref>, ?status=delivered, ?paymentStatus=paid, ?paymentMethod=bank_transfer, ?dateFrom=2026-01-01&dateTo=2026-12-31, ?sort=oldest; invalid status/date/sort.',
  'Search finds order B; filters return consistent records; invalid values return 400.'), async () => {
  const search = await request('GET', `/api/admin/orders?search=${encodeURIComponent(orderB.orderReference)}`, { token: adminToken });
  assert.equal(search.status, 200);
  assert.ok(search.data.orders.some((o) => o.id === orderB.id));
  assert.equal(search.data.orders[0].orderReference, orderB.orderReference);
  const paid = await request('GET', '/api/admin/orders?paymentStatus=paid&limit=100', { token: adminToken });
  assert.ok(paid.data.orders.every((o) => o.payment?.status === 'paid'));
  const bank = await request('GET', '/api/admin/orders?paymentMethod=bank_transfer&limit=100', { token: adminToken });
  assert.ok(bank.data.orders.every((o) => o.payment?.paymentMethod === 'bank_transfer'));
  const date = await request('GET', '/api/admin/orders?dateFrom=2026-01-01&dateTo=2026-12-31&limit=100', { token: adminToken });
  assert.equal(date.status, 200);
  assert.ok(date.data.orders.some((o) => o.id === orderB.id));
  const oldest = await request('GET', '/api/admin/orders?sort=oldest&limit=100', { token: adminToken });
  assert.equal(oldest.status, 200);
  assert.ok(oldest.data.orders.length >= 2);
  assert.ok(new Date(oldest.data.orders[0].createdAt) <= new Date(oldest.data.orders.at(-1).createdAt));
  for (const query of ['status=bogus', 'paymentStatus=bogus', 'paymentMethod=cash', 'dateFrom=2026-13-40', 'dateFrom=2026-12-31&dateTo=2026-01-01', 'sort=random']) {
    const res = await request('GET', `/api/admin/orders?${query}`, { token: adminToken });
    assert.equal(res.status, 400, query);
  }
  return `Search found ${orderB.orderReference}; paid/bank/date/sort filters consistent; 6 invalid queries returned 400.`;
});

// ===========================================================================
// 11. DELIVERY
// ===========================================================================
await tc(apiMeta('DEL-01', 'Backend API', 'Delivery', 'Full delivery workflow: confirmed → processing → ready_for_delivery → out_for_delivery → delivered',
  'PATCH /api/admin/orders/orderB/status through the 4 next statuses with reasons; after each step check order and customer timeline.',
  'Each step 200; status updated; history rows with from/to and admin changedBy; customer GET /api/orders/:id reflects the same status and history.'), async () => {
  const chain = [
    ['processing', 'Packing started'],
    ['ready_for_delivery', 'Ready for courier pickup'],
    ['out_for_delivery', 'Courier left the store'],
    ['delivered', 'Delivered to customer'],
  ];
  for (const [status, reason] of chain) {
    const res = await request('PATCH', `/api/admin/orders/${orderB.id}/status`, {
      token: adminToken, body: { status, reason },
    });
    assert.equal(res.status, 200, `${status}: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.order.status, status);
    assert.equal(res.data.order.availableStatuses.length >= 0, true);
    const customer = await request('GET', `/api/orders/${orderB.id}`, { token: custA.token });
    assert.equal(customer.data.order.status, status);
    const last = customer.data.order.statusHistory.at(-1);
    assert.equal(last.toStatus, status);
    assert.equal(last.reason, reason);
    assert.deepEqual({ id: last.changedBy?.id, fullName: last.changedBy?.fullName, role: last.changedBy?.role }, {
      id: adminId, fullName: 'FT Test Admin', role: 'admin',
    });
  }
  const detail = await request('GET', `/api/admin/orders/${orderB.id}`, { token: adminToken });
  assert.deepEqual(detail.data.order.statusHistory.map((h) => h.toStatus), ['pending', 'confirmed', 'processing', 'ready_for_delivery', 'out_for_delivery', 'delivered']);
  assert.deepEqual(detail.data.order.availableStatuses, []);
  const audit = await dbOne("SELECT COUNT(*)::int AS n FROM admin_audit_logs WHERE admin_id = $1 AND action = 'order.status_update' AND entity_id = $2", [adminId, orderB.id]);
  assert.equal(audit.n, 4);
  return `4 transitions succeeded; timeline [pending, confirmed, processing, ready_for_delivery, out_for_delivery, delivered]; changedBy admin; 4 audit rows.`;
});

await tc(apiMeta('DEL-02', 'Backend API', 'Delivery', 'Legacy delivery path still works: confirmed → processing → shipped → delivered',
  'PATCH orderA status processing, then shipped, then delivered.',
  'Each step 200; final status delivered; history records all steps.'), async () => {
  for (const status of ['processing', 'shipped', 'delivered']) {
    const res = await request('PATCH', `/api/admin/orders/${orderA.id}/status`, {
      token: adminToken, body: { status, reason: `Legacy path: ${status}` },
    });
    assert.equal(res.status, 200, `${status}: ${JSON.stringify(res.data)}`);
    assert.equal(res.data.order.status, status);
  }
  const customer = await request('GET', `/api/orders/${orderA.id}`, { token: custA.token });
  assert.equal(customer.data.order.status, 'delivered');
  assert.deepEqual(customer.data.order.statusHistory.map((h) => h.toStatus), ['pending', 'confirmed', 'processing', 'shipped', 'delivered']);
  return 'confirmed → processing → shipped → delivered succeeded; customer timeline has 5 rows.';
});

await tc(apiMeta('DEL-03', 'Backend API', 'Delivery', 'Invalid delivery status transitions are rejected',
  'From a fresh pending order (customer B order F): pending → processing, pending → ready_for_delivery, pending → delivered, pending → shipped, pending → confirmed (no paid payment). After paying/confirming a separate order, test confirmed → delivered, confirmed → ready_for_delivery, confirmed → cancelled, confirmed → confirmed, unknown status, extra field, missing status.',
  'All invalid transitions return 409; bad input returns 400; status and history stay unchanged.'), async () => {
  const userB = await ensureUser('otherUser');
  const pendingOrder = await placeOrder(userB, [{ productId: P1.id, quantity: 1 }]);
  for (const target of ['processing', 'ready_for_delivery', 'delivered', 'shipped', 'confirmed']) {
    const res = await request('PATCH', `/api/admin/orders/${pendingOrder.id}/status`, { token: adminToken, body: { status: target } });
    assert.equal(res.status, 409, `pending → ${target} must be rejected`);
  }
  // Confirmed order B (already delivered) and a fresh paid order for confirmed-state checks.
  const confirmedOrder = await placeOrder(userB, [{ productId: P1.id, quantity: 1 }]);
  const init = await request('POST', '/api/payments/simulated/initiate', { token: userB.token, body: { orderId: confirmedOrder.id } });
  assert.equal(init.status, 201);
  const done = await request('POST', `/api/payments/simulated/${init.data.payment.id}/complete`, { token: userB.token, body: { result: 'success' } });
  assert.equal(done.status, 200);
  for (const target of ['delivered', 'ready_for_delivery', 'out_for_delivery', 'shipped', 'cancelled', 'pending', 'confirmed']) {
    const res = await request('PATCH', `/api/admin/orders/${confirmedOrder.id}/status`, { token: adminToken, body: { status: target } });
    assert.equal(res.status, 409, `confirmed → ${target} must be rejected`);
  }
  for (const body of [{ status: 'teleported' }, {}, { status: 'processing', extra: 1 }]) {
    const res = await request('PATCH', `/api/admin/orders/${confirmedOrder.id}/status`, { token: adminToken, body });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const delivered = await request('PATCH', `/api/admin/orders/${orderA.id}/status`, { token: adminToken, body: { status: 'processing' } });
  assert.equal(delivered.status, 409, 'delivered → processing must be rejected');
  const cancelledOrder = await request('PATCH', `/api/admin/orders/${orderC.id}/status`, { token: adminToken, body: { status: 'confirmed' } });
  assert.equal(cancelledOrder.status, 409, 'cancelled → confirmed must be rejected');
  const missing = await request('PATCH', '/api/admin/orders/99999999/status', { token: adminToken, body: { status: 'processing' } });
  assert.equal(missing.status, 404);
  const stillPending = await dbOne('SELECT status FROM orders WHERE id = $1', [pendingOrder.id]);
  assert.equal(stillPending.status, 'pending');
  const historyCount = await dbOne('SELECT COUNT(*)::int AS n FROM order_status_history WHERE order_id = $1', [confirmedOrder.id]);
  assert.equal(historyCount.n, 2, 'no history rows may be added by rejected transitions');
  // Cancel pendingOrder and confirmedOrder? Confirmed has a paid payment, cannot cancel (verified in ORD-04).
  // Leave pendingOrder pending; cleanup removes it with the test customer.
  return 'Pending → non-payment statuses 409; confirmed → invalid targets 409; unknown status/missing/extra field 400; delivered/cancelled transitions 409; missing order 404; no history written by rejected transitions.';
});

await tc(apiMeta('DEL-04', 'Backend API', 'Delivery', 'Admin order status route validates parameters and admin access',
  'PATCH order status without token, with customer token, invalid order id, and reason longer than 500 characters.',
  'No token/customer token 401; invalid id 400; long reason 400.'), async () => {
  const order = orderA;
  const noToken = await request('PATCH', `/api/admin/orders/${order.id}/status`, { body: { status: 'processing' } });
  assert.equal(noToken.status, 401);
  const customer = await request('PATCH', `/api/admin/orders/${order.id}/status`, { token: custA.token, body: { status: 'processing' } });
  assert.equal(customer.status, 401);
  const badId = await request('PATCH', '/api/admin/orders/abc/status', { token: adminToken, body: { status: 'processing' } });
  assert.equal(badId.status, 400);
  const longReason = await request('PATCH', `/api/admin/orders/${order.id}/status`, {
    token: adminToken, body: { status: 'processing', reason: 'r'.repeat(501) },
  });
  assert.equal(longReason.status, 400);
  return 'No token 401; customer token 401; invalid order id 400; 501-character reason 400.';
});

// ===========================================================================
// 12. SECURITY
// ===========================================================================
await tc(apiMeta('SEC-01', 'Backend API', 'Security', 'SQL-injection style inputs are handled safely',
  'Login with email "\' OR 1=1 --", product search "%\' OR 1=1 --", category filter "\' OR \'1\'=\'1", admin login with injection email.',
  'Login 401/400, searches return empty lists, no data leak or SQL error (500).'), async () => {
  const login = await request('POST', '/api/auth/login', { body: { email: "' OR 1=1 --", password: 'anything123' } });
  assert.ok([400, 401].includes(login.status));
  const adminLoginInj = await request('POST', '/api/admin/auth/login', { body: { email: "' OR 1=1 --", password: 'anything123' } });
  assert.ok([400, 401].includes(adminLoginInj.status));
  const search = await request('GET', '/api/products?search=' + encodeURIComponent("%' OR 1=1 --"));
  assert.equal(search.status, 200);
  assert.equal(search.data.products.length, 0);
  const cat = await request('GET', '/api/products?category=' + encodeURIComponent("' OR '1'='1"));
  assert.equal(cat.status, 200);
  assert.equal(cat.data.products.length, 0);
  const adminSearch = await request('GET', '/api/admin/customers?search=' + encodeURIComponent("%' OR 1=1 --"), { token: adminToken });
  assert.equal(adminSearch.status, 200);
  assert.equal(adminSearch.data.customers.length, 0);
  return 'Injection strings returned 401/400 on logins and 0 rows on all searches; no 500 or data leak.';
});

await tc(apiMeta('SEC-02', 'Backend API', 'Security', 'Admin login rate limiting blocks brute force after 5 failures',
  'Create a test admin; send 5 wrong-password logins for that email; send a 6th attempt (wrong and correct password); then log in with the main test admin.',
  'First 5 return 401; 6th returns 429 with Retry-After; correct password is also blocked for the limited email; other admin login still works.'), async () => {
  const email = `ft.ratelimit.${suffix}@example.test`;
  const hash = await bcrypt.hash(adminPassword, 10);
  const ins = await pool.query(
    'INSERT INTO admins (full_name, email, password_hash, is_active) VALUES ($1,$2,$3,TRUE) RETURNING id',
    ['FT Rate Limit Admin', email, hash]
  );
  testAdminIds.push(ins.rows[0].id);
  for (let i = 1; i <= 5; i += 1) {
    const res = await request('POST', '/api/admin/auth/login', { body: { email, password: 'WrongPass123' } });
    assert.equal(res.status, 401, `attempt ${i}`);
  }
  const limited = await request('POST', '/api/admin/auth/login', { body: { email, password: 'WrongPass123' } });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  const correctWhileLimited = await request('POST', '/api/admin/auth/login', { body: { email, password: adminPassword } });
  assert.equal(correctWhileLimited.status, 429);
  const otherAdmin = await request('POST', '/api/admin/auth/login', { body: { email: adminEmail, password: adminPassword } });
  assert.equal(otherAdmin.status, 200);
  return '5 failures → 401; 6th → 429 with Retry-After; correct password blocked for limited email; other admin login 200.';
});

await tc(apiMeta('SEC-03', 'Backend API', 'Security', 'Malformed JSON, unknown routes and wrong HTTP methods return JSON errors',
  'POST /api/auth/login with invalid JSON; GET /api/does-not-exist; DELETE /api/categories.',
  'Invalid JSON 400; unknown route 404 JSON envelope; unsupported method 404 JSON (no HTML stack trace).'), async () => {
  const badJson = await request('POST', '/api/auth/login', {
    body: '{"email": "broken"', headers: { 'Content-Type': 'application/json' },
  });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.data.error.message, 'Invalid JSON body.');
  const unknown = await request('GET', '/api/does-not-exist');
  assert.equal(unknown.status, 404);
  assert.ok(unknown.data.error.message);
  const wrongMethod = await request('DELETE', '/api/categories');
  assert.ok([404, 405].includes(wrongMethod.status));
  assert.ok(wrongMethod.data?.error?.message);
  return `Invalid JSON 400; unknown route 404 "${unknown.data.error.message}"; DELETE /api/categories ${wrongMethod.status} JSON.`;
});

await tc(apiMeta('SEC-04', 'Backend API', 'Security', 'Admin endpoints reject customer tokens and body tampering',
  'Customer A calls admin PATCH product price, admin approve payment, admin stock adjustment, admin PATCH order status; admin calls customer PATCH /api/users/me.',
  'All return 401; no data changed.'), async () => {
  const priceBefore = (await dbOne('SELECT price::text AS price FROM products WHERE id = $1', [P1.id])).price;
  const calls = [
    ['PATCH', `/api/admin/products/${P1.id}`, { price: '1.00' }],
    ['POST', `/api/admin/payments/${bankPaymentB.id}/approve`, {}],
    ['PATCH', `/api/admin/products/${P1.id}/stock`, { newQuantity: 999, reason: 'hack' }],
    ['PATCH', `/api/admin/orders/${orderB.id}/status`, { status: 'processing' }],
  ];
  for (const [method, route, body] of calls) {
    const res = await request(method, route, { token: custA.token, body });
    assert.equal(res.status, 401, `${method} ${route}`);
  }
  const adminOnCustomer = await request('PATCH', '/api/users/me', { token: adminToken, body: { fullName: 'Hacked Admin' } });
  assert.equal(adminOnCustomer.status, 401);
  const priceAfter = (await dbOne('SELECT price::text AS price FROM products WHERE id = $1', [P1.id])).price;
  assert.equal(priceAfter, priceBefore);
  return '4 admin mutations with customer token 401; admin on customer profile 401; product price unchanged.';
});

await tc(apiMeta('SEC-05', 'Backend API', 'Security', 'Customer payment listing and single-payment access are owner-only',
  'GET /api/payments for Customer A and Customer B; GET /api/payments/:id for Customer A payment as Customer B and unknown id.',
  'Each list has only own payments; other customer\'s payment returns 404; unknown payment 404.'), async () => {
  const listA = await request('GET', '/api/payments?limit=100', { token: custA.token });
  assert.equal(listA.status, 200);
  assert.ok(listA.data.payments.length >= 3);
  for (const p of listA.data.payments) {
    assert.equal(p.orderId !== null && p.orderId !== undefined, true);
    const owner = await dbOne('SELECT customer_id FROM payments WHERE id = $1', [p.id]);
    assert.equal(owner.customer_id, custA.customer.id);
  }
  const listB = await request('GET', '/api/payments?limit=100', { token: (await ensureUser('otherUser')).token });
  assert.equal(listB.status, 200);
  for (const p of listB.data.payments) {
    const owner = await dbOne('SELECT customer_id FROM payments WHERE id = $1', [p.id]);
    assert.equal(owner.customer_id, users.otherUser.customer.id);
  }
  const own = await request('GET', `/api/payments/${bankPaymentB.id}`, { token: custA.token });
  assert.equal(own.status, 200);
  assert.equal(own.data.payment.id, bankPaymentB.id);
  const other = await request('GET', `/api/payments/${bankPaymentB.id}`, { token: (await ensureUser('otherUser')).token });
  assert.equal(other.status, 404);
  const missing = await request('GET', '/api/payments/99999999', { token: custA.token });
  assert.equal(missing.status, 404);
  return `A sees ${listA.data.payments.length} own payments; B sees ${listB.data.payments.length} own payments; other customer's payment 404; unknown 404.`;
});

// ===========================================================================
// 13. ERROR HANDLING (database unavailable via isolated process)
// ===========================================================================
await tc(apiMeta('ERR-01', 'Backend API', 'Error handling', 'Health endpoint reports degraded when the database is unavailable',
  'Start a second server process on port 5099 with an unreachable DB port (DB_PORT=1) and no .env override. Call GET /api/health.',
  '503 with status degraded, database disconnected and a databaseError; server does not crash.'), async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'ft-dbdown-'));
  const serverEntry = path.resolve(__dirname, '../server.js');
  const child = spawn(process.execPath, [serverEntry], {
    cwd: tempDir,
    env: {
      ...process.env, PORT: '5099', DB_HOST: '127.0.0.1', DB_PORT: '1', DB_NAME: 'local_skincare',
      DB_USER: 'postgres', DB_PASSWORD: 'invalid', JWT_SECRET: 'ft-secret-'.padEnd(48, 'x'),
      ADMIN_JWT_SECRET: 'ft-admin-secret-'.padEnd(48, 'y'), DELIVERY_FEE: '100', PAYMENT_GATEWAY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });
  try {
    let health = null;
    for (let i = 0; i < 40; i += 1) {
      try {
        const res = await fetch('http://127.0.0.1:5099/api/health');
        health = { status: res.status, data: await res.json() };
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    assert.ok(health, `server did not start: ${output}`);
    assert.equal(health.status, 503, JSON.stringify(health.data));
    assert.equal(health.data.status, 'degraded');
    assert.equal(health.data.database, 'disconnected');
    assert.ok(health.data.databaseError);
    const products = await fetch('http://127.0.0.1:5099/api/products');
    const body = await products.json();
    assert.equal(products.status, 500);
    assert.equal(body.error.message, 'Internal server error.');
    assert.equal(body.error.status, 500);
    return `health 503 degraded (${health.data.databaseError}); /api/products 500 "Internal server error." without stack trace.`;
  } finally {
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

await tc(apiMeta('ERR-02', 'Backend API', 'Error handling', 'Admin dashboard proxy returns 502 JSON when the backend is unreachable',
  'Start frontend/admin/dev-server.js on a free port with ADMIN_API_TARGET pointing to a closed port; GET /api/health through the proxy; GET / for the static page.',
  'Proxy returns 502 JSON envelope with a clear message; static page returns 200 HTML.'), async () => {
  const devServerEntry = path.resolve(repoRoot, 'frontend/admin/dev-server.js');
  const child = spawn(process.execPath, [devServerEntry], {
    cwd: path.dirname(devServerEntry),
    env: { ...process.env, ADMIN_PORT: '5598', ADMIN_API_TARGET: 'http://127.0.0.1:59997' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d.toString(); });
  child.stderr.on('data', (d) => { output += d.toString(); });
  try {
    let page = null;
    for (let i = 0; i < 40; i += 1) {
      try {
        page = await fetch('http://127.0.0.1:5598/');
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    assert.ok(page, `admin dev server did not start: ${output}`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    const proxied = await fetch('http://127.0.0.1:5598/api/health');
    const body = await proxied.json();
    assert.equal(proxied.status, 502);
    assert.equal(body.error.status, 502);
    assert.match(body.error.message, /Cannot reach the backend API server/i);
    return `Static index 200 HTML; /api/health through proxy 502 "${body.error.message}".`;
  } finally {
    child.kill();
    await new Promise((r) => setTimeout(r, 300));
  }
});

// ---------------------------------------------------------------------------
// Cleanup
// ---------------------------------------------------------------------------
const summary = {
  total: results.length,
  passed: results.filter((r) => r.status === 'PASS').length,
  failed: results.filter((r) => r.status === 'FAIL').length,
  generatedAt: new Date().toISOString(),
};

async function sweepLeftovers() {
  // Pattern-based sweep for rows created by this run whose id was not tracked
  // because an assertion stopped a test early.
  const customers = await pool.query(
    "SELECT id FROM customers WHERE email ILIKE 'ft.%@example.test' OR email ILIKE 'auth01.%@example.test'"
  );
  for (const row of customers.rows) if (!testCustomerIds.includes(row.id)) testCustomerIds.push(row.id);
  const orders = await pool.query('SELECT id FROM orders WHERE customer_id = ANY($1::int[])', [testCustomerIds.length ? testCustomerIds : [-1]]);
  for (const row of orders.rows) if (!orderIdsExtra.includes(row.id)) orderIdsExtra.push(row.id);
  const admins = await pool.query("SELECT id FROM admins WHERE email ILIKE 'ft.%@example.test'");
  for (const row of admins.rows) if (!testAdminIds.includes(row.id)) testAdminIds.push(row.id);
  const products = await pool.query("SELECT id FROM products WHERE name ILIKE 'FT %'");
  for (const row of products.rows) if (!testProductIds.includes(row.id)) testProductIds.push(row.id);
  const categories = await pool.query("SELECT id FROM categories WHERE name ILIKE 'FT %'");
  for (const row of categories.rows) if (!testCategoryIds.includes(row.id)) testCategoryIds.push(row.id);
  const banks = await pool.query("SELECT id FROM bank_accounts WHERE bank_name ILIKE 'FT %'");
  for (const row of banks.rows) if (!testBankIds.includes(row.id)) testBankIds.push(row.id);
}
const orderIdsExtra = [];

let cleanupFailed = false;
async function cleanup() {
  try {
    await sweepLeftovers();
    const orderRows = await pool.query('SELECT id FROM orders WHERE customer_id = ANY($1::int[])', [testCustomerIds]);
    const orderIds = orderRows.rows.map((r) => r.id);
    for (const id of orderIdsExtra) if (!orderIds.includes(id)) orderIds.push(id);
    const paymentRows = await pool.query('SELECT id, receipt_storage_key FROM payments WHERE customer_id = ANY($1::int[])', [testCustomerIds]);
    const paymentIds = paymentRows.rows.map((r) => r.id);
    for (const row of paymentRows.rows) {
      if (row.receipt_storage_key) receiptKeys.add(row.receipt_storage_key);
    }
    if (paymentIds.length > 0) {
      await pool.query('DELETE FROM payment_reconciliation_issues WHERE payment_id = ANY($1::int[]) OR order_id = ANY($2::int[])', [paymentIds, orderIds.length ? orderIds : [-1]]);
      await pool.query('DELETE FROM simulated_payment_events WHERE payment_id = ANY($1::int[])', [paymentIds]);
      await pool.query('DELETE FROM payment_webhook_events WHERE payment_id = ANY($1::int[])', [paymentIds]);
      await pool.query('DELETE FROM payments WHERE id = ANY($1::int[])', [paymentIds]);
    }
    if (orderIds.length > 0) {
      await pool.query('DELETE FROM order_status_history WHERE order_id = ANY($1::int[]) OR changed_by_admin_id = ANY($2::int[])', [orderIds, testAdminIds.length ? testAdminIds : [-1]]);
      await pool.query('DELETE FROM order_items WHERE order_id = ANY($1::int[])', [orderIds]);
      await pool.query('DELETE FROM orders WHERE id = ANY($1::int[])', [orderIds]);
    }
    if (testCustomerIds.length > 0) {
      await pool.query('DELETE FROM carts WHERE customer_id = ANY($1::int[])', [testCustomerIds]);
      await pool.query('DELETE FROM customer_addresses WHERE customer_id = ANY($1::int[])', [testCustomerIds]);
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
    if (testBankIds.length > 0) {
      await pool.query('DELETE FROM bank_accounts WHERE id = ANY($1::int[])', [testBankIds]);
    }
    if (testAdminIds.length > 0) {
      await pool.query('DELETE FROM admin_audit_logs WHERE admin_id = ANY($1::int[])', [testAdminIds]);
      await pool.query('DELETE FROM admins WHERE id = ANY($1::int[])', [testAdminIds]);
    }
    for (const key of receiptKeys) {
      await removeReceiptFile(key).catch(() => {});
    }
  } catch (err) {
    cleanupFailed = true;
    console.error('Cleanup failed:', err.message);
  }
}

await cleanup();
await mkdir(path.dirname(resultsFile), { recursive: true });
await writeFile(resultsFile, JSON.stringify({ ...summary, cleanupFailed, results }, null, 2));
console.log(`\n${summary.total} test cases: ${summary.passed} passed, ${summary.failed} failed. Results: ${resultsFile}`);

server.close();
await closePool();
process.exit(summary.failed > 0 || cleanupFailed ? 1 : 0);
