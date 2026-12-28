import assert from 'node:assert/strict';

// Chapa cases CH-17..CH-34 (webhooks, cancellation, admin verification,
// compatibility with manual bank transfer and simulated payments).
export async function runChapaWebhookCases(h) {
  const {
    tc, request, dbOne, pool, mockChapa, SECRET_KEY, PRE_CHAPA, PNG_BYTES,
    customer, otherCustomer, adminToken, placeOrder, dbPayment, initChapa, setMockState,
    stockOf, orders, pays, sendWebhook, webhookPayload, signWebhook,
  } = h;
  const COMPONENT = 'Backend API — Chapa integration';

  await tc({
    id: 'CH-17', component: COMPONENT, feature: 'Chapa webhook security', title: 'Webhook with an invalid or missing signature is rejected',
    preconditions: 'Order C has pending attempt payC; mock state is set to success (must not matter).',
    steps: 'POST /api/payments/webhooks/chapa with a valid success payload signed with a wrong secret; then without the signature header; then with a tampered body.',
    expected: '401 "Invalid webhook signature." for each; payment stays pending; order pending; no webhook event stored.',
  }, async () => {
    setMockState(pays.C.transaction_reference, 'success');
    const payload = webhookPayload(pays.C);
    const verifyCallsBefore = mockChapa.verifyCalls;
    const badSig = await sendWebhook(payload, { signature: 'a'.repeat(64) });
    assert.equal(badSig.status, 401, badSig.text);
    assert.equal(badSig.data.error.message, 'Invalid webhook signature.');
    const noSig = await sendWebhook(payload, { signature: null });
    assert.equal(noSig.status, 401);
    const raw = JSON.stringify(payload);
    const tamperedRaw = raw.replace('"success"', '"success" ');
    const tampered = await sendWebhook(null, { rawBody: tamperedRaw, signature: signWebhook(raw) });
    assert.equal(tampered.status, 401, tampered.text);
    assert.equal(mockChapa.verifyCalls, verifyCallsBefore, 'Chapa verify not called for unauthenticated webhooks');
    const payment = await dbPayment(pays.C.id);
    assert.equal(payment.status, 'pending');
    const events = await pool.query('SELECT COUNT(*)::int AS count FROM payment_webhook_events WHERE body_sha256 = ANY($1::text[])', [[badSig.bodyHash, noSig.bodyHash, tampered.bodyHash]]);
    assert.equal(events.rows[0].count, 0, 'no webhook event rows stored for invalid deliveries');
    return 'Wrong secret → 401; missing header → 401; tampered body → 401; Chapa verify not called; payment still pending; no webhook event rows stored.';
  });

  await tc({
    id: 'CH-18', component: COMPONENT, feature: 'Chapa webhook success', title: 'A signed success webhook verifies with Chapa, confirms the order and records the event',
    preconditions: 'payC pending; mock state success with matching amount, currency and reference.',
    steps: 'POST /api/payments/webhooks/chapa with signed payment.success payload (mode test).',
    expected: '200 received=true, duplicate=false, outcome=paid; webhook event row processed with outcome paid; payment paid; order C confirmed; stock unchanged.',
  }, async () => {
    const payload = webhookPayload(pays.C);
    const stockBefore = await stockOf();
    const res = await sendWebhook(payload);
    h.ch18Raw = res.raw;
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.received, true);
    assert.equal(res.data.duplicate, false);
    assert.equal(res.data.outcome, 'paid');
    assert.equal(res.data.paymentId, pays.C.id);
    const payment = await dbPayment(pays.C.id);
    assert.equal(payment.status, 'paid');
    assert.equal(payment.gateway_transaction_id, pays.C.provider_reference);
    const order = await dbOne('SELECT status FROM orders WHERE id = $1', [orders.C.id]);
    assert.equal(order.status, 'confirmed');
    assert.equal(await stockOf(), stockBefore);
    const event = await dbOne('SELECT outcome, processed_at FROM payment_webhook_events WHERE body_sha256 = $1', [res.bodyHash]);
    assert.equal(event.outcome, 'paid');
    assert.ok(event.processed_at);
    return '200 received=true duplicate=false outcome=paid; event processed as paid; payment paid; order confirmed; stock unchanged.';
  });

  await tc({
    id: 'CH-19', component: COMPONENT, feature: 'Chapa webhook idempotency', title: 'A retried webhook with the same body is acknowledged as a duplicate without reprocessing',
    preconditions: 'The CH-18 webhook was processed for payC.',
    steps: 'POST the exact same signed body again; count Chapa verify calls and order history entries.',
    expected: '200 duplicate=true; no new Chapa verify call; payment paid; order confirmed; one confirmed history entry.',
  }, async () => {
    assert.ok(h.ch18Raw, 'CH-18 raw body must be available');
    const verifyCallsBefore = mockChapa.verifyCalls;
    const res = await sendWebhook(null, { rawBody: h.ch18Raw });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.duplicate, true);
    assert.equal(mockChapa.verifyCalls, verifyCallsBefore, 'no second Chapa verify');
    const payment = await dbPayment(pays.C.id);
    assert.equal(payment.status, 'paid');
    const history = await pool.query("SELECT COUNT(*)::int AS count FROM order_status_history WHERE order_id = $1 AND to_status = 'confirmed'", [orders.C.id]);
    assert.equal(history.rows[0].count, 1);
    return '200 duplicate=true; no extra Chapa verify; payment paid; one confirmed history entry.';
  });

  await tc({
    id: 'CH-20', component: COMPONENT, feature: 'Chapa webhook verification', title: 'A success webhook whose Chapa verification is still pending does not confirm the order',
    preconditions: 'New pending order E exists with init payE; mock state pending.',
    steps: 'Send signed payment.success webhook while mock verify returns pending.',
    expected: '200 outcome=pending; payment pending; order E pending; webhook event processed as pending.',
  }, async () => {
    orders.E = await placeOrder(customer);
    const init = await initChapa(customer, orders.E.id);
    assert.equal(init.status, 201, init.text);
    pays.E = await dbPayment(init.data.payment.id);
    setMockState(pays.E.transaction_reference, 'pending');
    const res = await sendWebhook(webhookPayload(pays.E));
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'pending');
    const payment = await dbPayment(pays.E.id);
    assert.equal(payment.status, 'pending');
    assert.equal(payment.provider_status, 'pending');
    const order = await dbOne('SELECT status FROM orders WHERE id = $1', [orders.E.id]);
    assert.equal(order.status, 'pending');
    return 'Webhook success but Chapa verify pending → 200 outcome=pending; payment pending; order pending.';
  });

  await tc({
    id: 'CH-21', component: COMPONENT, feature: 'Chapa webhook verification', title: 'A success webhook whose Chapa verification reports failure does not confirm the order',
    preconditions: 'payE pending; mock state failed.',
    steps: 'Set mock state failed; send signed payment.success webhook with a new updated_at (new body).',
    expected: '200 outcome=failed; payment failed; order E pending.',
  }, async () => {
    setMockState(pays.E.transaction_reference, 'failed');
    const payload = webhookPayload(pays.E, { updated_at: new Date(Date.now() + 1000).toISOString() });
    const res = await sendWebhook(payload);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'failed');
    const payment = await dbPayment(pays.E.id);
    assert.equal(payment.status, 'failed');
    const order = await dbOne('SELECT status FROM orders WHERE id = $1', [orders.E.id]);
    assert.equal(order.status, 'pending');
    return 'Webhook success but Chapa verify failed → 200 outcome=failed; payment failed; order pending (not confirmed).';
  });

  await tc({
    id: 'CH-22', component: COMPONENT, feature: 'Chapa webhook ordering', title: 'An out-of-order failure event resolves by verification, and a late failure cannot undo a verified payment',
    preconditions: 'Order E pending after failed attempt; start a new attempt; mock state success.',
    steps: 'Init order E again (attempt 2); set mock state success; send signed payment.failed webhook; then send a second payment.failed webhook with a new updated_at.',
    expected: 'First failure event: verification shows success → order confirmed and payment paid (outcome=paid); second late failure event → already_processed; payment stays paid, order stays confirmed.',
  }, async () => {
    const init = await initChapa(customer, orders.E.id);
    assert.equal(init.status, 201, init.text);
    pays.E = await dbPayment(init.data.payment.id);
    setMockState(pays.E.transaction_reference, 'success');
    const failedPayload = webhookPayload(pays.E, { event: 'payment.failed', status: 'failed', reason: 'insufficient funds', updated_at: new Date(Date.now() + 2000).toISOString() });
    const first = await sendWebhook(failedPayload);
    assert.equal(first.status, 200, first.text);
    assert.equal(first.data.outcome, 'paid');
    let payment = await dbPayment(pays.E.id);
    assert.equal(payment.status, 'paid');
    assert.equal((await dbOne('SELECT status FROM orders WHERE id = $1', [orders.E.id])).status, 'confirmed');
    const latePayload = webhookPayload(pays.E, { event: 'payment.failed', status: 'failed', reason: 'late duplicate', updated_at: new Date(Date.now() + 3000).toISOString() });
    const late = await sendWebhook(latePayload);
    assert.equal(late.status, 200, late.text);
    assert.equal(late.data.outcome, 'already_processed');
    payment = await dbPayment(pays.E.id);
    assert.equal(payment.status, 'paid');
    assert.equal((await dbOne('SELECT status FROM orders WHERE id = $1', [orders.E.id])).status, 'confirmed');
    return 'payment.failed webhook with Chapa verify=success → outcome=paid (order confirmed); later failure webhook → outcome=already_processed; payment paid and order confirmed remain.';
  });

  await tc({
    id: 'CH-23', component: COMPONENT, feature: 'Chapa webhook security', title: 'Webhooks from a different environment (mode live) are rejected',
    preconditions: 'New pending order F exists with init payF.',
    steps: 'Send a correctly signed payment.success webhook with mode "live".',
    expected: '400 "Webhook environment does not match the configured test mode."; payment pending; order pending; Chapa verify not called.',
  }, async () => {
    orders.F = await placeOrder(customer);
    const init = await initChapa(customer, orders.F.id);
    assert.equal(init.status, 201, init.text);
    pays.F = await dbPayment(init.data.payment.id);
    setMockState(pays.F.transaction_reference, 'success');
    const verifyCallsBefore = mockChapa.verifyCalls;
    const res = await sendWebhook(webhookPayload(pays.F, { mode: 'live' }));
    assert.equal(res.status, 400, res.text);
    assert.match(res.data.error.message, /does not match the configured test mode/i);
    assert.equal(mockChapa.verifyCalls, verifyCallsBefore, 'no Chapa verify for rejected mode');
    assert.equal((await dbPayment(pays.F.id)).status, 'pending');
    assert.equal((await dbOne('SELECT status FROM orders WHERE id = $1', [orders.F.id])).status, 'pending');
    return 'mode=live signed webhook → 400 environment mismatch; no Chapa verify; payment pending; order pending.';
  });

  await tc({
    id: 'CH-24', component: COMPONENT, feature: 'Chapa webhook integrity', title: 'Webhook amount and currency must match the payment record',
    preconditions: 'payF pending; mock state success.',
    steps: 'Send signed payment.success webhooks with amount "1" and with currency "USD".',
    expected: '400 for each ("Webhook amount/currency does not match the payment."); payment pending; order pending.',
  }, async () => {
    const amountBad = await sendWebhook(webhookPayload(pays.F, { amount: '1' }));
    assert.equal(amountBad.status, 400, amountBad.text);
    assert.match(amountBad.data.error.message, /amount does not match/i);
    const currencyBad = await sendWebhook(webhookPayload(pays.F, { currency: 'USD' }));
    assert.equal(currencyBad.status, 400, currencyBad.text);
    assert.match(currencyBad.data.error.message, /currency does not match/i);
    assert.equal((await dbPayment(pays.F.id)).status, 'pending');
    assert.equal((await dbOne('SELECT status FROM orders WHERE id = $1', [orders.F.id])).status, 'pending');
    return 'amount "1" → 400 amount mismatch; currency "USD" → 400 currency mismatch; payment and order stay pending.';
  });

  await tc({
    id: 'CH-25', component: COMPONENT, feature: 'Chapa webhook integrity', title: 'A signed webhook for an unknown transaction reference is rejected',
    preconditions: 'payF pending.',
    steps: 'Send signed payment.success webhook with merchant_reference LSUNKNOWN00000000.',
    expected: '400 "Unknown transaction reference."; event recorded as rejected; no payment or order changes.',
  }, async () => {
    const res = await sendWebhook(webhookPayload(pays.F, { merchant_reference: 'LSUNKNOWN00000000' }));
    assert.equal(res.status, 400, res.text);
    assert.equal(res.data.error.message, 'Unknown transaction reference.');
    const event = await dbOne('SELECT outcome FROM payment_webhook_events WHERE body_sha256 = $1', [res.bodyHash]);
    assert.equal(event.outcome, 'rejected');
    return '400 Unknown transaction reference.; webhook event recorded with outcome rejected; no payment changes.';
  });

  await tc({
    id: 'CH-26', component: COMPONENT, feature: 'Chapa webhook handling', title: 'Signed non-payment webhook events are acknowledged and ignored',
    preconditions: 'payF pending.',
    steps: 'Send a signed webhook with webhook_type "payout" and event "payout.success".',
    expected: '200 outcome=ignored; payment and order unchanged.',
  }, async () => {
    const res = await sendWebhook({ webhook_type: 'payout', event: 'payout.success', status: 'success', mode: 'test', amount: '100', currency: 'ETB' });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.data.outcome, 'ignored');
    assert.equal((await dbPayment(pays.F.id)).status, 'pending');
    return '200 outcome=ignored for payout webhook; payment stays pending.';
  });

  await tc({
    id: 'CH-27', component: COMPONENT, feature: 'Chapa payment cancellation', title: 'A customer can cancel a pending Chapa attempt so a new attempt can start',
    preconditions: 'Order C has paid attempt; Order F has pending attempt payF.',
    steps: 'Cancel paid payC via POST /api/payments/:id/cancel; cancel pending payF via the same endpoint; then initiate a new Chapa payment for order F.',
    expected: 'Paid payment cannot be cancelled (409); pending attempt becomes failed with cancellation message; new init for order F → 201 with a new reference.',
  }, async () => {
    const paidCancel = await request('POST', `/api/payments/${pays.C.id}/cancel`, { token: customer.token });
    assert.equal(paidCancel.status, 409, paidCancel.text);
    const oldReference = pays.F.transaction_reference;
    const cancel = await request('POST', `/api/payments/${pays.F.id}/cancel`, { token: customer.token });
    assert.equal(cancel.status, 200, cancel.text);
    assert.equal(cancel.data.payment.status, 'failed');
    assert.equal(cancel.data.payment.providerStatus, 'cancelled_by_customer');
    assert.match(cancel.data.payment.statusMessage, /cancelled/i);
    const again = await request('POST', `/api/payments/${pays.F.id}/cancel`, { token: customer.token });
    assert.equal(again.status, 409);
    const retry = await initChapa(customer, orders.F.id);
    assert.equal(retry.status, 201, retry.text);
    assert.notEqual(retry.data.payment.transactionReference, oldReference);
    pays.F = await dbPayment(retry.data.payment.id);
    return `Paid payment cancel → 409; pending payF cancel → failed (cancelled_by_customer); second cancel → 409; new init → 201 new reference ${pays.F.transaction_reference}.`;
  });

  await tc({
    id: 'CH-28', component: COMPONENT, feature: 'Chapa payment authorization', title: 'Verification and cancellation are owner-only and admin endpoints reject customer tokens',
    preconditions: 'Order F has pending payF; other verified customer exists.',
    steps: 'As other customer: verify and cancel payF. As main customer: POST /api/admin/payments/:payF/verify-chapa.',
    expected: '404 for other customer on verify/cancel; 401 for customer token on admin verify; payment remains pending.',
  }, async () => {
    const foreignVerify = await request('POST', `/api/payments/${pays.F.id}/chapa/verify`, { token: otherCustomer.token });
    assert.equal(foreignVerify.status, 404, foreignVerify.text);
    const foreignCancel = await request('POST', `/api/payments/${pays.F.id}/cancel`, { token: otherCustomer.token });
    assert.equal(foreignCancel.status, 404, foreignCancel.text);
    const customerOnAdmin = await request('POST', `/api/admin/payments/${pays.F.id}/verify-chapa`, { token: customer.token, body: {} });
    assert.equal(customerOnAdmin.status, 401, customerOnAdmin.text);
    assert.equal((await dbPayment(pays.F.id)).status, 'pending');
    return 'Other customer verify/cancel → 404; customer token on admin verify → 401; payment still pending.';
  });

  await tc({
    id: 'CH-29', component: COMPONENT, feature: 'Admin manual actions on Chapa payments', title: 'Admins cannot manually approve or reject a Chapa payment',
    preconditions: 'payF is a pending Chapa payment; admin token available.',
    steps: 'POST /api/admin/payments/:payF/approve and /reject with a reason.',
    expected: '409 for approve ("Only bank transfer payments can be manually approved.") and for reject; payment stays pending; order stays pending.',
  }, async () => {
    const approve = await request('POST', `/api/admin/payments/${pays.F.id}/approve`, { token: adminToken, body: {} });
    assert.equal(approve.status, 409, approve.text);
    assert.match(approve.data.error.message, /Only bank transfer payments can be manually approved/i);
    const reject = await request('POST', `/api/admin/payments/${pays.F.id}/reject`, { token: adminToken, body: { reason: 'Manual reject attempt' } });
    assert.equal(reject.status, 409, reject.text);
    assert.match(reject.data.error.message, /Only bank transfer payments can be manually rejected/i);
    assert.equal((await dbPayment(pays.F.id)).status, 'pending');
    assert.equal((await dbOne('SELECT status FROM orders WHERE id = $1', [orders.F.id])).status, 'pending');
    return 'Admin approve → 409; admin reject → 409; Chapa payment and order stay pending; no manual paid marking possible.';
  });

  await tc({
    id: 'CH-30', component: COMPONENT, feature: 'Chapa provider verification availability', title: 'A temporary Chapa verification outage returns 502 and does not mark the payment failed or paid',
    preconditions: 'payF pending; mock state success; mock verify set to return HTTP 500.',
    steps: 'POST /api/payments/:payF/chapa/verify while mock verify is unavailable.',
    expected: '502 "Could not verify the payment with Chapa. Please try again."; payment stays pending; order stays pending; no reconciliation issue.',
  }, async () => {
    mockChapa.verifyUnavailable = true;
    try {
      const res = await request('POST', `/api/payments/${pays.F.id}/chapa/verify`, { token: customer.token });
      assert.equal(res.status, 502, res.text);
      assert.match(res.data.error.message, /Could not verify the payment with Chapa/i);
      assert.equal((await dbPayment(pays.F.id)).status, 'pending');
      assert.equal((await dbOne('SELECT status FROM orders WHERE id = $1', [orders.F.id])).status, 'pending');
      const issues = await pool.query('SELECT COUNT(*)::int AS count FROM payment_reconciliation_issues WHERE payment_id = $1', [pays.F.id]);
      assert.equal(issues.rows[0].count, 0);
      return '502 verification unavailable; payment pending; order pending; no reconciliation issue; no state change.';
    } finally {
      mockChapa.verifyUnavailable = false;
    }
  });

  await tc({
    id: 'CH-31', component: COMPONENT, feature: 'Admin provider verification', title: 'Admin dashboard shows Chapa payment details and admin verification confirms only through Chapa evidence',
    preconditions: 'payJ pending for order J; mock state success.',
    steps: 'Init order J (payJ) as other customer; admin GET /api/admin/payments/:payJ; POST /api/admin/payments/:payJ/verify-chapa; check audit log and filtered admin list.',
    expected: 'Detail shows provider=chapa, providerReference, amount 250 ETB, status pending, providerMode test, no secret; verify → outcome=paid, payment paid with gatewayTransactionId and providerPaymentMethod telebirr, order confirmed, admin audit payment.chapa_verify; list filter provider=chapa includes the payment.',
  }, async () => {
    orders.J = await placeOrder(otherCustomer);
    const init = await initChapa(otherCustomer, orders.J.id, { preferredPaymentMethods: ['telebirr'] });
    assert.equal(init.status, 201, init.text);
    pays.J = await dbPayment(init.data.payment.id);
    setMockState(pays.J.transaction_reference, 'success');

    const before = await request('GET', `/api/admin/payments/${pays.J.id}`, { token: adminToken });
    assert.equal(before.status, 200, before.text);
    assert.equal(before.data.payment.provider, 'chapa');
    assert.equal(before.data.payment.providerReference, pays.J.provider_reference);
    assert.equal(before.data.payment.providerMode, 'test');
    assert.equal(before.data.payment.status, 'pending');
    assert.equal(before.data.payment.amount, 250);
    assert.equal(before.data.payment.currency, 'ETB');
    assert.ok(!before.text.includes(SECRET_KEY));

    const verify = await request('POST', `/api/admin/payments/${pays.J.id}/verify-chapa`, { token: adminToken, body: {} });
    assert.equal(verify.status, 200, verify.text);
    assert.equal(verify.data.outcome, 'paid');
    assert.equal(verify.data.payment.status, 'paid');
    assert.equal(verify.data.payment.gatewayTransactionId, pays.J.provider_reference);
    assert.equal(verify.data.payment.providerPaymentMethod, 'telebirr');
    assert.equal(verify.data.payment.providerStatus, 'success');
    assert.equal(verify.data.payment.order.status, 'confirmed');

    const audit = await dbOne("SELECT action, entity_type, details FROM admin_audit_logs WHERE entity_type = 'payment' AND entity_id = $1 AND action = 'payment.chapa_verify'", [pays.J.id]);
    assert.ok(audit, 'admin audit log written');
    assert.equal(audit.details.outcome, 'paid');

    const list = await request('GET', '/api/admin/payments?provider=chapa&limit=100', { token: adminToken });
    assert.equal(list.status, 200);
    const listed = list.data.payments.find((p) => p.id === pays.J.id);
    assert.ok(listed, 'Chapa payment in filtered admin list');
    assert.equal(listed.provider, 'chapa');
    assert.equal(listed.transactionReference, pays.J.transaction_reference);
    assert.equal(listed.amount, 250);
    assert.equal(listed.status, 'paid');
    for (const other of list.data.payments) assert.equal(other.provider, 'chapa');
    assert.ok(!list.text.includes(SECRET_KEY));
    return `Admin detail: provider=chapa, providerReference=${pays.J.provider_reference}, amount=250 ETB, status pending → verify-chapa → paid, order confirmed, providerPaymentMethod=telebirr, audit payment.chapa_verify recorded; list filter provider=chapa includes it; no secret exposed.`;
  });

  await tc({
    id: 'CH-32', component: COMPONENT, feature: 'Order cancellation with Chapa attempts', title: 'Cancelling a pending order with a failed Chapa attempt restores stock once; paid orders cannot be cancelled',
    preconditions: 'New pending order K with a failed Chapa attempt exists; order A is paid/confirmed.',
    steps: 'Init order K; set mock failed; verify (payment failed); cancel order K as customer; cancel again; try cancelling paid order A.',
    expected: 'Cancel order K → 200 cancelled, stock +1 once; second cancel → 409; cancel paid order A → 409 "Order cannot be cancelled in its current status."; stock unchanged by paid cancel attempt.',
  }, async () => {
    orders.K = await placeOrder(customer);
    const init = await initChapa(customer, orders.K.id);
    assert.equal(init.status, 201, init.text);
    pays.K = await dbPayment(init.data.payment.id);
    setMockState(pays.K.transaction_reference, 'failed');
    const verify = await request('POST', `/api/payments/${pays.K.id}/chapa/verify`, { token: customer.token });
    assert.equal(verify.status, 200);
    assert.equal(verify.data.outcome, 'failed');
    const stockBeforeCancel = await stockOf();
    const cancel = await request('POST', `/api/orders/${orders.K.id}/cancel`, { token: customer.token, body: {} });
    assert.equal(cancel.status, 200, cancel.text);
    assert.equal(cancel.data.order.status, 'cancelled');
    assert.equal(await stockOf(), stockBeforeCancel + 1, 'stock restored once');
    const again = await request('POST', `/api/orders/${orders.K.id}/cancel`, { token: customer.token, body: {} });
    assert.equal(again.status, 409, again.text);
    const stockBeforePaidCancel = await stockOf();
    const paidCancel = await request('POST', `/api/orders/${orders.A.id}/cancel`, { token: customer.token, body: {} });
    assert.equal(paidCancel.status, 409, paidCancel.text);
    assert.match(paidCancel.data.error.message, /cannot be cancelled in its current status/i);
    assert.equal(await stockOf(), stockBeforePaidCancel);
    return `Failed-attempt order cancelled → stock ${stockBeforeCancel} → ${stockBeforeCancel + 1}; second cancel → 409; paid order A cancel → 409; stock unchanged.`;
  });

  await tc({
    id: 'CH-33', component: COMPONENT, feature: 'Manual bank transfer compatibility', title: 'Existing manual bank transfer workflow still works alongside Chapa',
    preconditions: 'Demo bank account "Dashen Bank (DEMO)" is active; product stock available.',
    steps: 'Place order L; POST /api/payments/bank-transfer; upload PNG receipt; admin approves payment.',
    expected: 'Bank transfer created (submitted, provider null), receipt uploaded → under_review; admin approve → payment paid, order confirmed, stock unchanged.',
  }, async () => {
    orders.L = await placeOrder(customer);
    const stockBefore = await stockOf();
    const submit = await request('POST', '/api/payments/bank-transfer', {
      token: customer.token,
      body: { orderId: orders.L.id, bankName: 'Dashen Bank (DEMO)', transactionReference: `FTREF${h.suffix}`.slice(0, 60) },
    });
    assert.equal(submit.status, 201, submit.text);
    const paymentId = submit.data.payment.id;
    assert.equal(submit.data.payment.status, 'submitted');
    assert.equal(submit.data.payment.provider, null);
    assert.equal(submit.data.payment.paymentMethod, 'bank_transfer');
    const form = new FormData();
    form.append('receipt', new Blob([PNG_BYTES], { type: 'image/png' }), 'receipt.png');
    const uploadRes = await fetch(`${h.baseUrl}/api/payments/${paymentId}/receipt`, { method: 'POST', headers: { Authorization: `Bearer ${customer.token}` }, body: form });
    const uploadData = await uploadRes.json();
    assert.equal(uploadRes.status, 200, JSON.stringify(uploadData));
    assert.equal(uploadData.payment.status, 'under_review');
    const key = (await dbPayment(paymentId)).receipt_storage_key;
    if (key) h.receiptKeys.add(key);
    const approve = await request('POST', `/api/admin/payments/${paymentId}/approve`, { token: adminToken, body: {} });
    assert.equal(approve.status, 200, approve.text);
    assert.equal(approve.data.payment.status, 'paid');
    assert.equal(approve.data.payment.order.status, 'confirmed');
    assert.equal(await stockOf(), stockBefore, 'manual approval does not deduct stock again');
    return `Bank transfer → submitted; receipt upload → under_review; admin approve → paid, order confirmed (outcome=${approve.data.outcome}); stock unchanged.`;
  });

  await tc({
    id: 'CH-34', component: COMPONENT, feature: 'Simulated payment compatibility', title: 'Existing simulated payment flow is unchanged and stays distinct from Chapa',
    preconditions: 'Product stock available.',
    steps: 'Place order M; POST /api/payments/simulated/initiate; POST /api/payments/simulated/:id/complete {result:"success"}; admin verify-chapa and approve on the simulated payment.',
    expected: 'Simulated payment provider=simulated, paid after completion, order confirmed; admin verify-chapa → 409; admin approve → 409; payment stays simulated.',
  }, async () => {
    orders.M = await placeOrder(customer);
    const init = await request('POST', '/api/payments/simulated/initiate', { token: customer.token, body: { orderId: orders.M.id } });
    assert.equal(init.status, 201, init.text);
    assert.equal(init.data.payment.provider, 'simulated');
    const paymentId = init.data.payment.id;
    const complete = await request('POST', `/api/payments/simulated/${paymentId}/complete`, { token: customer.token, body: { result: 'success' } });
    assert.equal(complete.status, 200, complete.text);
    assert.equal(complete.data.outcome, 'paid');
    assert.equal(complete.data.payment.provider, 'simulated');
    const verifyChapa = await request('POST', `/api/admin/payments/${paymentId}/verify-chapa`, { token: adminToken, body: {} });
    assert.equal(verifyChapa.status, 409, verifyChapa.text);
    assert.match(verifyChapa.data.error.message, /Only Chapa payments/i);
    const approve = await request('POST', `/api/admin/payments/${paymentId}/approve`, { token: adminToken, body: {} });
    assert.equal(approve.status, 409, approve.text);
    const payment = await dbPayment(paymentId);
    assert.equal(payment.status, 'paid');
    assert.equal(payment.provider, 'simulated');
    assert.equal((await dbOne('SELECT status FROM orders WHERE id = $1', [orders.M.id])).status, 'confirmed');
    return 'Simulated initiate → provider=simulated; complete success → paid, order confirmed; admin verify-chapa → 409; admin approve → 409; provider stays simulated.';
  });
}
