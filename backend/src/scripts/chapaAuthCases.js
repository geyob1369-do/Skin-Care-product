import assert from 'node:assert/strict';

// Customer authentication and checkout cases AC-01..AC-05 for testChapa.js.
// Email verification is not required: customers can register, log in and
// check out without verifying their email address.
export async function runAuthCases(h) {
  const {
    tc, request, dbOne, register, placeOrder, stockOf, PRE_CHAPA, PASSWORD,
  } = h;
  const COMPONENT = 'Backend API — customer auth and checkout';
  let ac1 = null;

  await tc({
    id: 'AC-01', component: COMPONENT, feature: 'Registration without email verification',
    title: 'Registration creates an account and returns a token without sending a verification email',
    preconditions: PRE_CHAPA,
    steps: 'POST /api/auth/register for a new email. Inspect the response and the database.',
    expected: '201 with customer and token; message "Account created successfully."; no verification-required fields; no verification token rows are created; no password hash in the response.',
  }, async () => {
    const before = await dbOne('SELECT COUNT(*)::int AS count FROM email_verification_tokens');
    const user = await register('ac1');
    ac1 = user;
    assert.ok(user.token, 'token returned');
    assert.equal(user.customer.email, user.email);
    assert.equal(user.raw.message, 'Account created successfully.');
    assert.equal(user.raw.verificationRequired, undefined);
    assert.equal(user.raw.verificationEmailSent, undefined);
    assert.equal(user.raw.verificationError, undefined);
    const rawText = JSON.stringify(user.raw);
    assert.ok(!rawText.includes('passwordHash') && !rawText.includes('password_hash'));
    const after = await dbOne('SELECT COUNT(*)::int AS count FROM email_verification_tokens');
    assert.equal(after.count, before.count, 'no verification token is created at registration');
    const dbCustomer = await dbOne('SELECT email_verified, email_verified_at FROM customers WHERE id = $1', [user.customer.id]);
    assert.ok(dbCustomer, 'customer row exists');
    return '201; token returned; message "Account created successfully."; no verification fields; no token rows created.';
  });

  await tc({
    id: 'AC-02', component: COMPONENT, feature: 'Checkout without email verification',
    title: 'A customer with an unverified email can log in and place an order',
    preconditions: PRE_CHAPA + ' Test product price 150.00 ETB, delivery 100.00 ETB.',
    steps: 'Register ac2 (unverified); login; confirm email_verified=false in PostgreSQL; add product to cart; POST /api/orders/checkout; then cancel the order.',
    expected: 'Login 200 with token and emailVerified=false; checkout 201 with pending order total 250 and stock reserved once; cancel 200 restores stock once.',
  }, async () => {
    const user = await register('ac2');
    const dbCustomer = await dbOne('SELECT email_verified FROM customers WHERE id = $1', [user.customer.id]);
    assert.equal(dbCustomer.email_verified, false, 'fixture customer is unverified');
    const login = await request('POST', '/api/auth/login', { body: { email: user.email, password: PASSWORD } });
    assert.equal(login.status, 200, login.text);
    assert.ok(login.data.token);
    assert.equal(login.data.customer.emailVerified, false);
    const stockBefore = await stockOf();
    const order = await placeOrder(user);
    assert.equal(order.status, 'pending');
    assert.equal(order.total, 250);
    assert.equal(await stockOf(), stockBefore - 1, 'stock reserved once');
    const cancel = await request('POST', `/api/orders/${order.id}/cancel`, { token: user.token, body: {} });
    assert.equal(cancel.status, 200, cancel.text);
    assert.equal(cancel.data.order.status, 'cancelled');
    assert.equal(await stockOf(), stockBefore, 'stock restored once');
    return 'Unverified login 200; checkout 201 pending (total 250, stock -1); cancel 200 and stock restored once.';
  });

  await tc({
    id: 'AC-03', component: COMPONENT, feature: 'Registration compatibility',
    title: 'Duplicate registration returns 409 and a wrong password returns 401',
    preconditions: 'ac1 exists.',
    steps: 'POST /api/auth/register with the ac1 email again; POST /api/auth/login with the ac1 email and a wrong password.',
    expected: 'Duplicate → 409 "An account with this email already exists."; wrong password → 401 "Invalid email or password.".',
  }, async () => {
    assert.ok(ac1, 'ac1 must be registered first');
    const dup = await request('POST', '/api/auth/register', {
      body: { fullName: 'Duplicate User', email: ac1.email, phone: '+251911223344', password: PASSWORD },
    });
    assert.equal(dup.status, 409, dup.text);
    assert.equal(dup.data.error.message, 'An account with this email already exists.');
    const bad = await request('POST', '/api/auth/login', { body: { email: ac1.email, password: 'WrongPass123' } });
    assert.equal(bad.status, 401, bad.text);
    assert.equal(bad.data.error.message, 'Invalid email or password.');
    return 'Duplicate registration → 409 with the existing message; wrong password → 401.';
  });

  await tc({
    id: 'AC-04', component: COMPONENT, feature: 'Customer profile',
    title: 'An unverified customer can read and update the profile',
    preconditions: 'ac1 exists.',
    steps: 'GET /api/users/me with the ac1 token; PATCH /api/users/me {fullName, phone}; GET /api/users/me again.',
    expected: 'GET 200 with the customer; PATCH 200 with the new name and phone; GET returns the saved profile.',
  }, async () => {
    const user = await register('ac4');
    const me = await request('GET', '/api/users/me', { token: user.token });
    assert.equal(me.status, 200, me.text);
    assert.equal(me.data.customer.email, user.email);
    const patch = await request('PATCH', '/api/users/me', {
      token: user.token, body: { fullName: 'Updated Chapa Tester', phone: '+251900112233' },
    });
    assert.equal(patch.status, 200, patch.text);
    assert.equal(patch.data.customer.fullName, 'Updated Chapa Tester');
    assert.equal(patch.data.customer.phone, '+251900112233');
    const again = await request('GET', '/api/users/me', { token: user.token });
    assert.equal(again.status, 200, again.text);
    assert.equal(again.data.customer.fullName, 'Updated Chapa Tester');
    return 'Profile read 200; update 200 with the new name and phone; second read returns the saved values.';
  });

  await tc({
    id: 'AC-05', component: COMPONENT, feature: 'Removed email verification endpoints',
    title: 'The email verification and landing page routes are removed',
    preconditions: PRE_CHAPA,
    steps: 'POST /api/auth/verify-email; POST /api/auth/verify-email/resend; GET /verify-email?token=abc.',
    expected: '404 for each route.',
  }, async () => {
    const verify = await request('POST', '/api/auth/verify-email', { body: { token: 'x'.repeat(40) } });
    assert.equal(verify.status, 404, verify.text);
    const resend = await request('POST', '/api/auth/verify-email/resend', { body: { email: 'nobody@example.test' } });
    assert.equal(resend.status, 404, resend.text);
    const landing = await request('GET', '/verify-email?token=abc');
    assert.equal(landing.status, 404, landing.text);
    return 'POST /api/auth/verify-email → 404; POST /api/auth/verify-email/resend → 404; GET /verify-email → 404.';
  });
}
