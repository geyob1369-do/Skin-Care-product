import crypto from 'node:crypto';
import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { centsToNumber, decimalToCents } from '../utils/money.js';
import {
  confirmPaymentAndOrder,
  markPaymentFailedIfPending,
} from './paymentService.js';

// SIMULATED ONLINE PAYMENT (academic demonstration only).
//
// This flow never contacts a bank or a payment gateway and never moves real
// money. It records a normal online_gateway payment with provider = 'simulated'
// and lets the customer choose a successful or failed outcome on the demo
// payment screen. A successful simulated payment is confirmed through the same
// atomic confirmation path used by verified gateway webhooks, so the order,
// stock and payment records stay consistent.

export const SIMULATED_PROVIDER = 'simulated';
export const SIMULATED_LABEL =
  'SIMULATED PAYMENT — academic demonstration only. No real money is transferred.';

const PAYMENT_COLUMNS = `
  id,
  order_id,
  customer_id,
  payment_method,
  status,
  amount::text AS amount,
  currency,
  transaction_reference,
  gateway_transaction_id,
  provider,
  bank_name,
  (receipt_storage_key IS NOT NULL) AS has_receipt,
  receipt_uploaded_at,
  status_message,
  rejection_reason,
  created_at,
  updated_at,
  verified_at
`;

function formatPayment(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    paymentMethod: row.payment_method,
    status: row.status,
    amount: centsToNumber(decimalToCents(row.amount)),
    currency: row.currency,
    transactionReference: row.transaction_reference ?? null,
    gatewayTransactionId: row.gateway_transaction_id ?? null,
    provider: row.provider ?? null,
    simulated: row.provider === SIMULATED_PROVIDER,
    bankName: row.bank_name ?? null,
    hasReceipt: Boolean(row.has_receipt),
    receiptUploadedAt: row.receipt_uploaded_at ?? null,
    statusMessage: row.status_message ?? null,
    rejectionReason: row.rejection_reason ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    verifiedAt: row.verified_at ?? null,
  };
}

async function getPaymentById(paymentId) {
  const result = await pool.query(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE id = $1`,
    [paymentId]
  );
  return result.rows.length === 0 ? null : formatPayment(result.rows[0]);
}

async function getOrderSummary(orderId) {
  const result = await pool.query(
    `SELECT id, order_reference, status, total_amount::text AS total_amount, created_at
     FROM orders WHERE id = $1`,
    [orderId]
  );
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  return {
    id: row.id,
    orderReference: row.order_reference,
    status: row.status,
    total: centsToNumber(decimalToCents(row.total_amount)),
    currency: 'ETB',
    createdAt: row.created_at,
  };
}

export async function initiateSimulatedPayment(customerId, orderId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Ownership is part of the query, so another customer's order is 404.
    const orderResult = await client.query(
      `SELECT id, status, total_amount::text AS total_amount
       FROM orders
       WHERE id = $1 AND customer_id = $2
       FOR UPDATE`,
      [orderId, customerId]
    );
    if (orderResult.rows.length === 0) {
      throw createHttpError(404, 'Order not found.');
    }
    const order = orderResult.rows[0];
    if (!['pending', 'pending_payment'].includes(order.status)) {
      throw createHttpError(409, 'Order is not eligible for payment.');
    }

    const existing = await client.query(
      `SELECT id, status FROM payments
       WHERE order_id = $1 AND status IN ('pending', 'submitted', 'under_review', 'paid')
       LIMIT 1`,
      [orderId]
    );
    if (existing.rows.length > 0) {
      throw createHttpError(
        409,
        existing.rows[0].status === 'paid'
          ? 'Order has already been paid.'
          : 'An active payment already exists for this order.'
      );
    }

    const transactionReference = `SIM${crypto.randomBytes(8).toString('hex')}`;
    const insertResult = await client.query(
      `INSERT INTO payments (
         order_id, customer_id, payment_method, status, amount, currency,
         transaction_reference, provider, status_message
       )
       VALUES ($1, $2, 'online_gateway', 'pending', $3, 'ETB', $4, $5, $6)
       RETURNING ${PAYMENT_COLUMNS}`,
      [
        orderId,
        customerId,
        order.total_amount,
        transactionReference,
        SIMULATED_PROVIDER,
        'SIMULATED PAYMENT: waiting for the customer to choose the demo result.',
      ]
    );
    const payment = formatPayment(insertResult.rows[0]);

    await client.query(
      `INSERT INTO simulated_payment_events (payment_id, customer_id, result, note)
       VALUES ($1, $2, 'initiated', $3)`,
      [payment.id, customerId, 'Simulated payment session started.']
    );

    await client.query('COMMIT');
    return {
      payment,
      simulation: {
        simulated: true,
        provider: SIMULATED_PROVIDER,
        notice: SIMULATED_LABEL,
        orderId,
        amount: payment.amount,
        currency: payment.currency,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      throw createHttpError(409, 'An active payment already exists for this order.');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function completeSimulatedPayment(customerId, paymentId, { result }) {
  if (result !== 'success' && result !== 'failure') {
    throw createHttpError(400, 'result must be "success" or "failure".');
  }

  const paymentResult = await pool.query(
    `SELECT id, order_id, customer_id, payment_method, status, provider
     FROM payments
     WHERE id = $1 AND customer_id = $2`,
    [paymentId, customerId]
  );
  if (paymentResult.rows.length === 0) {
    throw createHttpError(404, 'Payment not found.');
  }
  const payment = paymentResult.rows[0];
  if (payment.payment_method !== 'online_gateway' || payment.provider !== SIMULATED_PROVIDER) {
    throw createHttpError(409, 'This payment is not a simulated payment.');
  }
  if (payment.status !== 'pending') {
    throw createHttpError(409, 'This simulated payment has already been completed.');
  }

  if (result === 'failure') {
    const failed = await markPaymentFailedIfPending(
      paymentId,
      'SIMULATED PAYMENT: the customer chose the failed outcome in the demonstration flow. No real money was transferred.'
    );
    if (!failed) {
      throw createHttpError(409, 'This simulated payment has already been completed.');
    }
    await pool.query(
      `INSERT INTO simulated_payment_events (payment_id, customer_id, result, note)
       VALUES ($1, $2, 'failure', $3)`,
      [paymentId, customerId, 'Simulated transaction failed by customer choice.']
    );
    return {
      outcome: 'failed',
      simulated: true,
      payment: await getPaymentById(paymentId),
      order: await getOrderSummary(payment.order_id),
    };
  }

  const gatewayReference = `SIMTX-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const confirmation = await confirmPaymentAndOrder(paymentId, {
    gatewayTransactionId: gatewayReference,
  });
  if (confirmation.outcome !== 'paid') {
    throw createHttpError(
      409,
      'The simulated payment could not be confirmed because the order is no longer eligible.'
    );
  }

  await pool.query(
    `INSERT INTO simulated_payment_events (payment_id, customer_id, result, gateway_reference, note)
     VALUES ($1, $2, 'success', $3, $4)`,
    [
      paymentId,
      customerId,
      gatewayReference,
      'Simulated transaction succeeded by customer choice.',
    ]
  );

  return {
    outcome: 'paid',
    simulated: true,
    gatewayReference,
    payment: await getPaymentById(paymentId),
    order: await getOrderSummary(payment.order_id),
  };
}

export async function listSimulatedEventsForPayment(paymentId) {
  const result = await pool.query(
    `SELECT id, result, gateway_reference, note, created_at
     FROM simulated_payment_events
     WHERE payment_id = $1
     ORDER BY created_at ASC, id ASC`,
    [paymentId]
  );
  return result.rows.map((row) => ({
    id: row.id,
    result: row.result,
    gatewayReference: row.gateway_reference ?? null,
    note: row.note ?? null,
    createdAt: row.created_at,
  }));
}
