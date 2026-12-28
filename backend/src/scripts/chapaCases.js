import assert from 'node:assert/strict';

// Chapa hosted-checkout cases CH-01..CH-16 (initialization + verification).
export async function runChapaCases(h) {
  const {
    tc, request, dbOne, pool, mockChapa, SECRET_KEY, PRE_CHAPA,
    customer, otherCustomer, adminToken, placeOrder, dbPayment, initChapa, setMockState,
    stockOf, orders, pays,
  } = h;
  const COMPONENT = 'Backend API — Chapa integration';

  await tc({
    id: 'CH-01', component: COMPONENT, feature: 'Chapa payment methods', title: 'Chapa payment methods endpoint requires customer authentication',
    preconditions: PRE_CHAPA,
    steps: 'GET /api/payments/chapa/methods without a token and with an admin token.',
    expected: '401 for both; no Chapa API call is made.',
  }, async () => {
    const callsBefore = mockChapa.methodsCalls;
    const none = await request('GET', '/api/payments/chapa/methods');
    assert.equal(none.status, 401);
    const asAdmin = await request('GET', '/api/payments/chapa/methods', { token: adminToken });
    assert.equal(asAdmin.status, 401);
    assert.equal(mockChapa.methodsCalls, callsBefore);
    return '401 without token; 401 with admin token; mock Chapa methods not called.';
  });

  await tc({
    id: 'CH-02', component: COMPONENT, feature: 'Chapa payment methods', title: 'Enabled ETB payment methods are retrieved from Chapa (Telebirr and others)',
    preconditions: PRE_CHAPA + ' Mock Chapa lists telebirr, card, a USD-only method and a disabled method.',
    steps: 'GET /api/payments/chapa/methods as the customer. Inspect mock request auth and response.',
    expected: '200 with configured=true, mode=test, provider=chapa; methods telebirr (mobile money, min 1 ETB) and card only; USD-only and disabled methods excluded; mock called with Bearer CHAPA_TEST_ key; secret key absent from response.',
  }, async () => {
    const res = await request('GET', '/api/payments/chapa/methods', { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.provider, 'chapa');
    assert.equal(res.data.configured, true);
    assert.equal(res.data.mode, 'test');
    assert.equal(res.data.currency, 'ETB');
    const slugs = res.data.methods.map((m) => m.slug);
    assert.deepEqual(slugs.sort(), ['card', 'telebirr']);
    const telebirr = res.data.methods.find((m) => m.slug === 'telebirr');
    assert.equal(telebirr.name, 'Telebirr');
    assert.equal(telebirr.isMobileMoney, true);
    assert.equal(telebirr.minAmount, 1);
    assert.equal(telebirr.maxAmount, 1000000);
    const lastMethodsCall = [...mockChapa.requests].reverse().find((r) => r.kind === 'methods');
    assert.equal(lastMethodsCall.auth, `Bearer ${SECRET_KEY}`);
    assert.ok(!res.text.includes(SECRET_KEY), 'secret key not exposed to customer');
    return 'Configured=true, mode=test; methods: telebirr (mobile money, 1–1,000,000 ETB) and card; usd_bank/disabled_method filtered out; mock received the test Bearer key; no secret in response.';
  });

  await tc({
    id: 'CH-03', component: COMPONENT, feature: 'Chapa initialization', title: 'Chapa initialization requires customer auth and order ownership',
    preconditions: PRE_CHAPA,
    steps: 'POST /api/payments/chapa/initiate without token; with admin token; as other customer for main customer order; with invalid orderId.',
    expected: '401 without customer token (admin token rejected); 404 for another customer order; 400 for invalid orderId; no payment created.',
  }, async () => {
    orders.A = await placeOrder(customer);
    const none = await request('POST', '/api/payments/chapa/initiate', { body: { orderId: orders.A.id } });
    assert.equal(none.status, 401);
    const asAdmin = await request('POST', '/api/payments/chapa/initiate', { token: adminToken, body: { orderId: orders.A.id } });
    assert.equal(asAdmin.status, 401);
    const other = await initChapa(otherCustomer, orders.A.id);
    assert.equal(other.status, 404, other.text);
    const bad = await initChapa(customer, 'abc');
    assert.equal(bad.status, 400);
    const count = await dbOne('SELECT COUNT(*)::int AS count FROM payments WHERE order_id = $1', [orders.A.id]);
    assert.equal(count.count, 0);
    return '401 without customer token / with admin token; 404 for another customer; 400 for invalid orderId; zero payment rows.';
  });

  await tc({
    id: 'CH-04', component: COMPONENT, feature: 'Chapa initialization', title: 'Initialization uses the server-side ETB amount and stores the attempt details',
    preconditions: PRE_CHAPA + ' Pending order A (total 250.00 ETB) exists.',
    steps: 'POST /api/payments/chapa/initiate {orderId: orderA}. Inspect response and payments row.',
    expected: '201; checkoutUrl from mock (https://checkout.chapa.global/CHREF...); provider chapa; mode test; payment pending; amount 250 ETB from order; unique merchant reference (LS + 16 hex, max 20 chars); idempotency key stored; Chapa reference, checkout URL, expiry, provider_mode=test stored.',
  }, async () => {
    const res = await initChapa(customer, orders.A.id);
    assert.equal(res.status, 201, res.text);
    assert.equal(res.data.provider, 'chapa');
    assert.equal(res.data.mode, 'test');
    assert.match(res.data.checkoutUrl, /^https:\/\/checkout\.chapa\.global\/CHREF\d+$/);
    assert.match(res.data.providerReference, /^CHREF\d+$/);
    assert.ok(res.data.expiresAt && !Number.isNaN(Date.parse(res.data.expiresAt)));
    const row = await dbPayment(res.data.payment.id);
    pays.A = row;
    assert.equal(row.status, 'pending');
    assert.equal(row.payment_method, 'online_gateway');
    assert.equal(row.provider, 'chapa');
    assert.equal(row.currency, 'ETB');
    assert.equal(row.amount, '250.00');
    assert.match(row.transaction_reference, /^LS[0-9a-f]{16}$/);
    assert.ok(row.transaction_reference.length <= 20);
    assert.equal(row.idempotency_key, `chapa-${row.transaction_reference}`);
    assert.equal(row.provider_reference, res.data.providerReference);
    assert.equal(row.provider_checkout_url, res.data.checkoutUrl);
    assert.equal(row.provider_mode, 'test');
    assert.equal(row.provider_status, 'initialized');
    assert.ok(row.checkout_expires_at);
    assert.ok(!res.text.includes(SECRET_KEY));
    return `201; checkoutUrl=${res.data.checkoutUrl}; amount 250.00 ETB (server order total); ref=${row.transaction_reference}; key=${row.idempotency_key}; provider_reference and expiry stored.`;
  });

  await tc({
    id: 'CH-05', component: COMPONENT, feature: 'Chapa initialization', title: 'Chapa request carries correct cents, ETB currency, idempotency key and preferred methods; client amount is ignored',
    preconditions: PRE_CHAPA + ' New pending order B exists.',
    steps: 'POST /api/payments/chapa/initiate {orderId: orderB, amount: 1, currency: "USD", preferredPaymentMethods: ["telebirr"]}. Inspect mock request.',
    expected: '201; mock received amount=25000 integer cents, currency=ETB, merchant_reference matching the DB reference, Idempotency-Key equal to the stored key, Bearer test key, preferred_payment_methods=["telebirr"]; client amount/currency ignored.',
  }, async () => {
    orders.B = await placeOrder(customer);
    const res = await initChapa(customer, orders.B.id, { amount: 1, currency: 'USD', preferredPaymentMethods: ['telebirr'] });
    assert.equal(res.status, 201, res.text);
    pays.B = await dbPayment(res.data.payment.id);
    assert.equal(pays.B.amount, '250.00');
    assert.equal(pays.B.currency, 'ETB');
    const initRequest = [...mockChapa.requests].reverse().find((r) => r.kind === 'init');
    assert.equal(initRequest.auth, `Bearer ${SECRET_KEY}`);
    assert.equal(initRequest.idempotencyKey, pays.B.idempotency_key);
    assert.equal(initRequest.body.amount, 25000);
    assert.equal(initRequest.body.currency, 'ETB');
    assert.equal(initRequest.body.merchant_reference, pays.B.transaction_reference);
    assert.deepEqual(initRequest.body.preferred_payment_methods, ['telebirr']);
    assert.equal(initRequest.body.customer.email, customer.email);
    assert.equal(initRequest.body.meta.payment_id, String(pays.B.id));
    assert.equal(initRequest.body.meta.order_id, String(orders.B.id));
    assert.ok(!JSON.stringify(res.data).includes(SECRET_KEY));
    return 'Mock received amount=25000, currency=ETB, merchant_reference matching DB, Idempotency-Key matching stored key, Bearer test key, preferred_payment_methods=[telebirr]. Client amount 1 / USD ignored.';
  });

  await tc({
    id: 'CH-06', component: COMPONENT, feature: 'Chapa initialization', title: 'Unavailable preferred payment methods are rejected before calling Chapa',
    preconditions: PRE_CHAPA + ' New pending order C exists.',
    steps: 'Initiate order C with preferredPaymentMethods ["bitcoin"], then ["usd_bank"], then a non-array value.',
    expected: '400 "Selected payment method is not available." for unknown/unsupported slugs; 400 for non-array; no Chapa init call and no payment row created.',
  }, async () => {
    orders.C = await placeOrder(customer);
    const initCallsBefore = mockChapa.requests.filter((r) => r.kind === 'init').length;
    const unknown = await initChapa(customer, orders.C.id, { preferredPaymentMethods: ['bitcoin'] });
    assert.equal(unknown.status, 400, unknown.text);
    assert.equal(unknown.data.error.message, 'Selected payment method is not available.');
    const usdOnly = await initChapa(customer, orders.C.id, { preferredPaymentMethods: ['usd_bank'] });
    assert.equal(usdOnly.status, 400, usdOnly.text);
    const notArray = await initChapa(customer, orders.C.id, { preferredPaymentMethods: 'telebirr' });
    assert.equal(notArray.status, 400, notArray.text);
    assert.equal(mockChapa.requests.filter((r) => r.kind === 'init').length, initCallsBefore, 'no Chapa init request');
    const count = await dbOne('SELECT COUNT(*)::int AS count FROM payments WHERE order_id = $1', [orders.C.id]);
    assert.equal(count.count, 0);
    return 'bitcoin → 400 not available; usd_bank → 400 not available; string value → 400; no Chapa init request; no payment row.';
  });

  await tc({
    id: 'CH-07', component: COMPONENT, feature: 'Duplicate initialization guard', title: 'A second initialization while a payment is pending returns 409',
    preconditions: 'Order A has a pending Chapa attempt (payA).',
    steps: 'POST /api/payments/chapa/initiate for order A again; count mock init requests and payment rows for the order.',
    expected: '409 "An active payment already exists for this order."; no new Chapa init call; still one payment row; same reference.',
  }, async () => {
    const initCallsBefore = mockChapa.requests.filter((r) => r.kind === 'init').length;
    const res = await initChapa(customer, orders.A.id);
    assert.equal(res.status, 409, res.text);
    assert.equal(res.data.error.message, 'An active payment already exists for this order.');
    assert.equal(mockChapa.requests.filter((r) => r.kind === 'init').length, initCallsBefore);
    const rows = await pool.query('SELECT id, transaction_reference FROM payments WHERE order_id = $1', [orders.A.id]);
    assert.equal(rows.rows.length, 1);
    assert.equal(rows.rows[0].transaction_reference, pays.A.transaction_reference);
    return '409 active payment exists; mock init count unchanged; one payment row with the original reference.';
  });

  await tc({
    id: 'CH-08', component: COMPONENT, feature: 'Chapa initialization retry', title: 'Failed initialization is marked failed, retries with the same idempotency key, and a new attempt uses a new key',
    preconditions: 'Pending order C has no payment.',
    steps: 'Make mock Chapa return 500 twice; initiate order C; inspect attempts, payment row; then initiate order C again with mock healthy.',
    expected: 'First call → 502; payment failed; two mock requests used the same Idempotency-Key; second init → 201 with a different merchant reference and idempotency key.',
  }, async () => {
    mockChapa.initFailuresRemaining = 2;
    const failed = await initChapa(customer, orders.C.id);
    assert.equal(failed.status, 502, failed.text);
    const failedRow = await dbOne(
      'SELECT id, status, transaction_reference, idempotency_key, status_message FROM payments WHERE order_id = $1 ORDER BY id DESC LIMIT 1',
      [orders.C.id]
    );
    assert.equal(failedRow.status, 'failed');
    assert.match(failedRow.status_message, /Could not initialize/i);
    const attempts = mockChapa.requests.filter((r) => r.kind === 'init' && r.body?.merchant_reference === failedRow.transaction_reference);
    assert.equal(attempts.length, 2, 'provider retried once');
    assert.equal(attempts[0].idempotencyKey, failedRow.idempotency_key);
    assert.equal(attempts[1].idempotencyKey, failedRow.idempotency_key, 'retry reuses the same idempotency key');

    const retry = await initChapa(customer, orders.C.id);
    assert.equal(retry.status, 201, retry.text);
    pays.C = await dbPayment(retry.data.payment.id);
    assert.equal(pays.C.status, 'pending');
    assert.notEqual(pays.C.transaction_reference, failedRow.transaction_reference);
    assert.notEqual(pays.C.idempotency_key, failedRow.idempotency_key);
    const order = await request('GET', `/api/orders/${orders.C.id}`, { token: customer.token });
    assert.equal(order.data.order.status, 'pending');
    return `First init → 502; payment marked failed after 2 mock attempts sharing Idempotency-Key ${failedRow.idempotency_key}; retry → 201 with new reference ${pays.C.transaction_reference} and new key ${pays.C.idempotency_key}.`;
  });

  await tc({
    id: 'CH-09', component: COMPONENT, feature: 'Chapa verification states', title: 'A pending verification keeps the payment and order pending (return flow alone never marks paid)',
    preconditions: 'Order A has pending payment payA; mock Chapa state is pending.',
    steps: 'GET /api/orders/:id before verification; set mock state pending; POST /api/payments/:payA/chapa/verify.',
    expected: 'Order stays pending before verification; verify returns outcome=pending; payment pending with provider_status pending and status message; order pending.',
  }, async () => {
    const before = await request('GET', `/api/orders/${orders.A.id}`, { token: customer.token });
    assert.equal(before.data.order.status, 'pending');
    assert.equal(before.data.order.payments[0].status, 'pending');
    setMockState(pays.A.transaction_reference, 'pending');
    const res = await request('POST', `/api/payments/${pays.A.id}/chapa/verify`, { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'pending');
    assert.equal(res.data.payment.status, 'pending');
    assert.equal(res.data.payment.providerStatus, 'pending');
    assert.match(res.data.payment.statusMessage, /Waiting for Chapa payment confirmation/i);
    assert.equal(res.data.order.status, 'pending');
    return 'Before verify: order pending. Verify with Chapa status pending → outcome pending; payment pending (providerStatus=pending); order pending.';
  });

  await tc({
    id: 'CH-10', component: COMPONENT, feature: 'Chapa verification success', title: 'Verified Chapa success marks the payment paid and confirms the order without double stock deduction',
    preconditions: 'payA pending; mock Chapa verify returns status success, amount 25000 ETB and the matching merchant reference.',
    steps: 'Set mock state success; POST /api/payments/:payA/chapa/verify; inspect payment, order, stock and status history.',
    expected: 'outcome=paid; payment paid with gatewayTransactionId=Chapa reference, providerPaymentMethod=telebirr, verified_at set; order confirmed; stock unchanged; one confirmed status history entry.',
  }, async () => {
    setMockState(pays.A.transaction_reference, 'success');
    const stockBefore = await stockOf();
    const res = await request('POST', `/api/payments/${pays.A.id}/chapa/verify`, { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'paid');
    assert.equal(res.data.payment.status, 'paid');
    assert.equal(res.data.payment.gatewayTransactionId, pays.A.provider_reference);
    assert.equal(res.data.payment.providerStatus, 'success');
    assert.equal(res.data.payment.providerPaymentMethod, 'telebirr');
    assert.ok(res.data.payment.verifiedAt);
    assert.equal(res.data.order.status, 'confirmed');
    const after = await dbPayment(pays.A.id);
    assert.equal(after.status, 'paid');
    assert.ok(after.verified_at);
    assert.equal(await stockOf(), stockBefore, 'stock reserved at checkout, not deducted again');
    const history = await pool.query("SELECT COUNT(*)::int AS count FROM order_status_history WHERE order_id = $1 AND to_status = 'confirmed'", [orders.A.id]);
    assert.equal(history.rows[0].count, 1);
    const mockVerify = [...mockChapa.verifyRequests].reverse()[0];
    assert.equal(mockVerify.reference, pays.A.provider_reference, 'verified with the Chapa reference');
    return `outcome=paid; payment paid; gatewayTransactionId=${pays.A.provider_reference}; method telebirr; order confirmed; stock unchanged (${stockBefore}); one confirmed history entry.`;
  });

  await tc({
    id: 'CH-11', component: COMPONENT, feature: 'Chapa verification idempotency', title: 'Repeated verification of a paid payment does not change state or duplicate history',
    preconditions: 'payA is paid and order A is confirmed (CH-10).',
    steps: 'Set mock state success again; POST /api/payments/:payA/chapa/verify again.',
    expected: '200 outcome=already_processed; no additional verify call to Chapa; payment paid; order confirmed; still one confirmed history entry.',
  }, async () => {
    const verifyCallsBefore = mockChapa.verifyCalls;
    const res = await request('POST', `/api/payments/${pays.A.id}/chapa/verify`, { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'already_processed');
    assert.equal(res.data.payment.status, 'paid');
    assert.equal(res.data.order.status, 'confirmed');
    assert.equal(mockChapa.verifyCalls, verifyCallsBefore, 'no extra provider verify call');
    const history = await pool.query("SELECT COUNT(*)::int AS count FROM order_status_history WHERE order_id = $1 AND to_status = 'confirmed'", [orders.A.id]);
    assert.equal(history.rows[0].count, 1);
    return 'outcome=already_processed; no extra Chapa verify call; payment paid; order confirmed; confirmed history count still 1.';
  });

  await tc({
    id: 'CH-12', component: COMPONENT, feature: 'Chapa verification failure', title: 'A failed Chapa payment is recorded and a new attempt can be started',
    preconditions: 'Order B has pending payment payB.',
    steps: 'Set mock state failed; POST verify; then initiate a new Chapa payment for order B.',
    expected: 'outcome=failed; payment failed with message; order pending; new initialization → 201 with a new reference; old failed payment is kept.',
  }, async () => {
    setMockState(pays.B.transaction_reference, 'failed');
    const res = await request('POST', `/api/payments/${pays.B.id}/chapa/verify`, { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'failed');
    assert.equal(res.data.payment.status, 'failed');
    assert.match(res.data.payment.statusMessage, /failed/i);
    assert.equal(res.data.order.status, 'pending');
    const oldReference = pays.B.transaction_reference;
    const retry = await initChapa(customer, orders.B.id);
    assert.equal(retry.status, 201, retry.text);
    pays.B = await dbPayment(retry.data.payment.id);
    assert.notEqual(pays.B.transaction_reference, oldReference);
    return `outcome=failed; payment failed; order pending; retry → 201 with new reference ${pays.B.transaction_reference} (old reference ${oldReference} kept as failed).`;
  });

  await tc({
    id: 'CH-13', component: COMPONENT, feature: 'Chapa verification cancellation', title: 'A cancelled Chapa payment is recorded as failed with a cancellation message',
    preconditions: 'Order B has pending attempt payB (retry from CH-12).',
    steps: 'Set mock state cancelled; POST verify for payB.',
    expected: 'outcome=cancelled; payment failed with "cancelled" message; order pending; a new attempt is allowed afterwards.',
  }, async () => {
    setMockState(pays.B.transaction_reference, 'cancelled');
    const res = await request('POST', `/api/payments/${pays.B.id}/chapa/verify`, { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'cancelled');
    assert.equal(res.data.payment.status, 'failed');
    assert.match(res.data.payment.statusMessage, /cancelled/i);
    assert.equal(res.data.order.status, 'pending');
    const order = await dbOne('SELECT status FROM orders WHERE id = $1', [orders.B.id]);
    assert.equal(order.status, 'pending');
    return `outcome=cancelled; payment failed with "${res.data.payment.statusMessage}"; order pending.`;
  });

  await tc({
    id: 'CH-14', component: COMPONENT, feature: 'Chapa verification integrity', title: 'A verified amount mismatch never marks the order paid and opens a reconciliation issue',
    preconditions: 'New pending order G exists.',
    steps: 'Init G; set mock success with amount 24999 cents (order total 25000); POST verify.',
    expected: 'outcome=reconciliation_required; payment not paid (under_review); order pending; open reconciliation issue verification_amount_mismatch.',
  }, async () => {
    orders.G = await placeOrder(customer);
    const init = await initChapa(customer, orders.G.id);
    assert.equal(init.status, 201, init.text);
    pays.G = await dbPayment(init.data.payment.id);
    setMockState(pays.G.transaction_reference, 'success', { amountOverride: 24999 });
    const res = await request('POST', `/api/payments/${pays.G.id}/chapa/verify`, { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'reconciliation_required');
    assert.equal(res.data.issueType, 'verification_amount_mismatch');
    assert.equal(res.data.payment.status, 'under_review');
    assert.equal(res.data.order.status, 'pending');
    const issue = await dbOne("SELECT issue_type, status FROM payment_reconciliation_issues WHERE payment_id = $1 AND status = 'open'", [pays.G.id]);
    assert.equal(issue.issue_type, 'verification_amount_mismatch');
    return 'Amount 24999 vs expected 25000 → outcome=reconciliation_required (verification_amount_mismatch); payment under_review; order not confirmed; open issue recorded.';
  });

  await tc({
    id: 'CH-15', component: COMPONENT, feature: 'Chapa verification integrity', title: 'A verified currency mismatch never marks the order paid',
    preconditions: 'New pending order H exists.',
    steps: 'Init H; set mock success with currency USD; POST verify.',
    expected: 'outcome=reconciliation_required; payment not paid; order pending; open issue verification_currency_mismatch.',
  }, async () => {
    orders.H = await placeOrder(customer);
    const init = await initChapa(customer, orders.H.id);
    assert.equal(init.status, 201, init.text);
    pays.H = await dbPayment(init.data.payment.id);
    setMockState(pays.H.transaction_reference, 'success', { currencyOverride: 'USD' });
    const res = await request('POST', `/api/payments/${pays.H.id}/chapa/verify`, { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'reconciliation_required');
    assert.equal(res.data.issueType, 'verification_currency_mismatch');
    assert.notEqual(res.data.payment.status, 'paid');
    assert.equal(res.data.order.status, 'pending');
    const issue = await dbOne("SELECT issue_type FROM payment_reconciliation_issues WHERE payment_id = $1 AND status = 'open'", [pays.H.id]);
    assert.equal(issue.issue_type, 'verification_currency_mismatch');
    return 'Currency USD vs ETB → outcome=reconciliation_required (verification_currency_mismatch); payment not paid; order pending; issue recorded.';
  });

  await tc({
    id: 'CH-16', component: COMPONENT, feature: 'Chapa verification integrity', title: 'A verified merchant reference mismatch never marks the order paid',
    preconditions: 'New pending order I exists.',
    steps: 'Init I; set mock success but merchant_reference "OTHERREF"; POST verify.',
    expected: 'outcome=reconciliation_required; payment not paid; order pending; open issue verification_reference_mismatch.',
  }, async () => {
    orders.I = await placeOrder(customer);
    const init = await initChapa(customer, orders.I.id);
    assert.equal(init.status, 201, init.text);
    pays.I = await dbPayment(init.data.payment.id);
    setMockState(pays.I.transaction_reference, 'success', { merchantRefOverride: 'OTHERREF' });
    const res = await request('POST', `/api/payments/${pays.I.id}/chapa/verify`, { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'reconciliation_required');
    assert.equal(res.data.issueType, 'verification_reference_mismatch');
    assert.notEqual(res.data.payment.status, 'paid');
    assert.equal(res.data.order.status, 'pending');
    const issue = await dbOne("SELECT issue_type FROM payment_reconciliation_issues WHERE payment_id = $1 AND status = 'open'", [pays.I.id]);
    assert.equal(issue.issue_type, 'verification_reference_mismatch');
    return 'Reference OTHERREF vs expected merchant reference → outcome=reconciliation_required (verification_reference_mismatch); payment not paid; order pending; issue recorded.';
  });

  await tc({
    id: 'CH-35', component: COMPONENT, feature: 'Chapa verification integrity', title: 'A verified total equal to the order amount plus Chapa service fee confirms the payment',
    preconditions: 'New pending order J exists. Real Chapa v2 verify reports amount = order total + service_fee when the customer pays the fee.',
    steps: 'Init J (order total 25000 cents); set mock success with service_fee 5200 and amount 30200 (25000 + 5200); POST verify.',
    expected: 'outcome=paid; payment paid with provider_service_fee_cents=5200; order J confirmed; no reconciliation issue.',
  }, async () => {
    orders.J = await placeOrder(customer);
    const init = await initChapa(customer, orders.J.id);
    assert.equal(init.status, 201, init.text);
    pays.J = await dbPayment(init.data.payment.id);
    setMockState(pays.J.transaction_reference, 'success', { amountOverride: 30200, serviceFeeOverride: 5200 });
    const res = await request('POST', `/api/payments/${pays.J.id}/chapa/verify`, { token: customer.token });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'paid');
    assert.equal(res.data.payment.status, 'paid');
    assert.equal(res.data.order.status, 'confirmed');
    const row = await dbPayment(pays.J.id);
    assert.equal(row.provider_service_fee_cents, 5200);
    const issues = await dbOne('SELECT COUNT(*)::int AS count FROM payment_reconciliation_issues WHERE payment_id = $1', [pays.J.id]);
    assert.equal(issues.count, 0);
    return 'Verified total 30200 = 25000 order + 5200 service fee → outcome=paid; payment paid (fee 5200 stored); order confirmed; no issue.';
  });
}
