import crypto from 'node:crypto';
import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { centsToNumber, decimalToCents } from '../utils/money.js';
import { getActivePaymentProvider, getPaymentProviderByName } from './gateway/index.js';
import {
  detectImageType,
  readReceiptFile,
  receiptExtensionFromMime,
  removeReceiptFile,
  storeReceiptFile,
} from './receiptStorage.js';
import { logAdminAction } from './auditService.js';

// Payment logic for Task 6C. All amounts come from the database (orders.total_amount),
// never from the client. Payment confirmation always uses a PostgreSQL
// transaction that locks the payment and order and updates both atomically.
// Orders created through checkout already reserved (deducted) stock atomically,
// so confirmation must not deduct it a second time. Legacy orders without a
// stock reservation still revalidate and deduct stock at confirmation.

const ACTIVE_PAYMENT_STATUSES = ['pending', 'submitted', 'under_review'];
const UNPAID_ORDER_STATUSES = ['pending', 'pending_payment'];
const SETTLED_ORDER_STATUSES = ['paid', 'confirmed', 'processing', 'shipped', 'delivered'];

const PAYMENT_SELECT_COLUMNS = `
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
  provider_reference,
  provider_mode,
  provider_payment_method,
  provider_status,
  checkout_expires_at,
  idempotency_key,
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
    providerReference: row.provider_reference ?? null,
    providerMode: row.provider_mode ?? null,
    providerPaymentMethod: row.provider_payment_method ?? null,
    providerStatus: row.provider_status ?? null,
    checkoutExpiresAt: row.checkout_expires_at ?? null,
    simulated: row.provider === 'simulated',
    chapa: row.provider === 'chapa',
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

// Internal signal: the money was genuinely confirmed, but the order cannot be
// fulfilled safely (for example insufficient stock or a second payment for an
// already-paid order). The confirmation transaction is rolled back and an
// issue is stored for administrative reconciliation.
class PaymentReconciliationError extends Error {
  constructor(issueType, details) {
    super(issueType);
    this.issueType = issueType;
    this.details = details ?? {};
  }
}

class WebhookRejectionError extends Error {
  constructor(message, paymentId = null) {
    super(message);
    this.status = 400;
    this.paymentId = paymentId;
  }
}

async function recordReconciliationIssue({
  paymentId,
  orderId,
  issueType,
  details,
  gatewayTransactionId,
}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const paymentResult = await client.query(
      'SELECT id, status FROM payments WHERE id = $1 FOR UPDATE',
      [paymentId]
    );
    if (paymentResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return;
    }

    if (gatewayTransactionId) {
      const conflict = await client.query(
        'SELECT id FROM payments WHERE gateway_transaction_id = $1 AND id <> $2',
        [gatewayTransactionId, paymentId]
      );
      if (conflict.rows.length === 0) {
        await client.query(
          `UPDATE payments
           SET gateway_transaction_id = COALESCE(gateway_transaction_id, $2),
               status = CASE WHEN status IN ('pending', 'failed') THEN 'under_review' ELSE status END,
               status_message = CASE WHEN status <> 'paid' THEN 'Payment requires administrative review.' ELSE status_message END
           WHERE id = $1`,
          [paymentId, gatewayTransactionId]
        );
      } else {
        await client.query(
          `UPDATE payments
           SET status = CASE WHEN status IN ('pending', 'failed') THEN 'under_review' ELSE status END,
               status_message = CASE WHEN status <> 'paid' THEN 'Payment requires administrative review.' ELSE status_message END
           WHERE id = $1`,
          [paymentId]
        );
      }
    } else {
      await client.query(
        `UPDATE payments
         SET status_message = CASE WHEN status <> 'paid' THEN 'Payment requires administrative review.' ELSE status_message END
         WHERE id = $1`,
        [paymentId]
      );
    }

    await client.query(
      `INSERT INTO payment_reconciliation_issues (payment_id, order_id, issue_type, details)
       VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (payment_id, issue_type) WHERE status = 'open' DO NOTHING`,
      [paymentId, orderId, issueType, JSON.stringify(details ?? {})]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Must run inside a transaction with the payment row already locked.
async function confirmPaymentRecord(
  client,
  payment,
  {
    gatewayTransactionId = null,
    adminId = null,
    historyReason = 'Payment verified.',
  } = {}
) {
  if (payment.status === 'paid') {
    return {
      outcome: 'already_processed',
      paymentId: payment.id,
      orderId: payment.order_id,
    };
  }

  const expectedCents = decimalToCents(payment.amount);

  // Lock the order and verify it is still eligible for payment.
  const orderResult = await client.query(
    `SELECT id, status, stock_reserved, total_amount::text AS total_amount
     FROM orders
     WHERE id = $1
     FOR UPDATE`,
    [payment.order_id]
  );
  const order = orderResult.rows[0];
  if (!order) {
    throw new PaymentReconciliationError('order_missing', { orderId: payment.order_id });
  }
  if (!UNPAID_ORDER_STATUSES.includes(order.status)) {
    throw new PaymentReconciliationError(
      SETTLED_ORDER_STATUSES.includes(order.status)
        ? 'order_already_paid'
        : 'order_not_eligible',
      { orderStatus: order.status }
    );
  }
  const orderTotalCents = decimalToCents(order.total_amount);
  if (orderTotalCents !== expectedCents) {
    throw new PaymentReconciliationError('amount_mismatch', {
      paymentCents: expectedCents,
      orderCents: orderTotalCents,
    });
  }

  const itemsResult = await client.query(
    'SELECT product_id, quantity FROM order_items WHERE order_id = $1 ORDER BY id ASC',
    [payment.order_id]
  );
  if (itemsResult.rows.length === 0) {
    throw new PaymentReconciliationError('order_has_no_items', {});
  }

  // Checkout orders already reserved stock. Only legacy orders without a
  // reservation need the old revalidate-and-deduct path.
  if (!order.stock_reserved) {
    const required = new Map();
    for (const row of itemsResult.rows) {
      if (row.product_id === null) {
        throw new PaymentReconciliationError('product_unavailable', {
          productId: null,
          quantity: row.quantity,
        });
      }
      required.set(row.product_id, (required.get(row.product_id) ?? 0) + row.quantity);
    }

    // Lock product rows in a deterministic order to avoid deadlocks.
    const productIds = [...required.keys()].sort((a, b) => a - b);
    const productsResult = await client.query(
      `SELECT id, name, stock_quantity, is_available
       FROM products
       WHERE id = ANY($1::int[])
       ORDER BY id ASC
       FOR UPDATE`,
      [productIds]
    );
    const products = new Map(productsResult.rows.map((row) => [row.id, row]));

    const shortages = [];
    for (const productId of productIds) {
      const quantity = required.get(productId);
      const product = products.get(productId);
      if (!product || !product.is_available || product.stock_quantity < quantity) {
        shortages.push({
          productId,
          productName: product?.name ?? null,
          requested: quantity,
          available: product?.stock_quantity ?? 0,
          isAvailable: product ? product.is_available : false,
        });
      }
    }
    if (shortages.length > 0) {
      throw new PaymentReconciliationError('insufficient_stock', { shortages });
    }

    // Deduct stock safely. The WHERE condition guards against negative stock.
    for (const productId of productIds) {
      const quantity = required.get(productId);
      const update = await client.query(
        `UPDATE products
         SET stock_quantity = stock_quantity - $1
         WHERE id = $2 AND stock_quantity >= $1`,
        [quantity, productId]
      );
      if (update.rowCount !== 1) {
        throw new PaymentReconciliationError('insufficient_stock', {
          shortages: [{ productId, requested: quantity }],
        });
      }
    }
  }

  const paymentUpdate = await client.query(
    `UPDATE payments
     SET status = 'paid',
         gateway_transaction_id = COALESCE($2, gateway_transaction_id),
         verified_at = NOW(),
         status_message = NULL
     WHERE id = $1
     RETURNING ${PAYMENT_SELECT_COLUMNS}`,
    [payment.id, gatewayTransactionId]
  );

  const orderUpdate = await client.query(
    `UPDATE orders
     SET status = 'confirmed',
         stock_reserved = TRUE
     WHERE id = $1 AND status IN ('pending', 'pending_payment')`,
    [payment.order_id]
  );
  if (orderUpdate.rowCount !== 1) {
    throw new PaymentReconciliationError('order_not_eligible', {});
  }

  // Record the pending -> confirmed status change in the order history.
  await client.query(
    `INSERT INTO order_status_history
       (order_id, from_status, to_status, changed_by_admin_id, reason)
     VALUES ($1, $2, 'confirmed', $3, $4)`,
    [payment.order_id, order.status, adminId, historyReason]
  );

  return {
    outcome: 'paid',
    paymentId: payment.id,
    orderId: payment.order_id,
    payment: formatPayment(paymentUpdate.rows[0]),
  };
}

async function runConfirmation(paymentId, { gatewayTransactionId = null } = {}) {
  const client = await pool.connect();
  let payment = null;
  try {
    await client.query('BEGIN');

    const paymentResult = await client.query(
      `SELECT id, order_id, customer_id, payment_method, status,
              amount::text AS amount, currency, transaction_reference,
              gateway_transaction_id, provider
       FROM payments
       WHERE id = $1
       FOR UPDATE`,
      [paymentId]
    );
    if (paymentResult.rows.length === 0) {
      throw createHttpError(404, 'Payment not found.');
    }
    payment = paymentResult.rows[0];

    const result = await confirmPaymentRecord(client, payment, { gatewayTransactionId });
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});

    if (payment && err instanceof PaymentReconciliationError) {
      await recordReconciliationIssue({
        paymentId: payment.id,
        orderId: payment.order_id,
        issueType: err.issueType,
        details: err.details,
        gatewayTransactionId,
      });
      return {
        outcome: 'reconciliation_required',
        issueType: err.issueType,
        paymentId: payment.id,
        orderId: payment.order_id,
      };
    }

    if (payment && err?.code === '23505') {
      await recordReconciliationIssue({
        paymentId: payment.id,
        orderId: payment.order_id,
        issueType: 'payment_conflict',
        details: { constraint: err.constraint ?? 'unique' },
        gatewayTransactionId,
      });
      return {
        outcome: 'reconciliation_required',
        issueType: 'payment_conflict',
        paymentId: payment.id,
        orderId: payment.order_id,
      };
    }

    throw err;
  } finally {
    client.release();
  }
}

export async function markPaymentFailedIfPending(paymentId, message) {
  const result = await pool.query(
    `UPDATE payments
     SET status = 'failed', status_message = $2
     WHERE id = $1 AND status = 'pending'`,
    [paymentId, message]
  );
  return result.rowCount === 1;
}

// Reusable confirmation entry point for the simulated payment flow. It runs
// the same atomic payment -> order -> history transaction as webhook and
// manual approval confirmation.
export async function confirmPaymentAndOrder(paymentId, options = {}) {
  return runConfirmation(paymentId, options);
}

export async function listActiveBankAccounts() {
  const result = await pool.query(
    `SELECT id, bank_name, account_holder_name, account_number, instructions
     FROM bank_accounts
     WHERE is_active = TRUE
     ORDER BY bank_name ASC, id ASC`
  );
  return {
    bankAccounts: result.rows.map((row) => ({
      id: row.id,
      bankName: row.bank_name,
      accountHolderName: row.account_holder_name,
      accountNumber: row.account_number,
      instructions: row.instructions ?? null,
    })),
  };
}

export async function submitBankTransfer(
  customerId,
  { orderId, bankName, transactionReference }
) {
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
    if (!UNPAID_ORDER_STATUSES.includes(order.status)) {
      throw createHttpError(409, 'Order is not eligible for payment.');
    }

    const existing = await client.query(
      `SELECT id, status
       FROM payments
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

    // The bank must be configured by the seller (seller-controlled table).
    const bankResult = await client.query(
      `SELECT id FROM bank_accounts
       WHERE is_active = TRUE AND lower(bank_name) = lower($1)
       LIMIT 1`,
      [bankName]
    );
    if (bankResult.rows.length === 0) {
      throw createHttpError(409, 'Bank transfer is not configured for this bank.');
    }

    // Amount always comes from orders.total_amount, never from the client.
    const insertResult = await client.query(
      `INSERT INTO payments (
         order_id,
         customer_id,
         payment_method,
         status,
         amount,
         currency,
         bank_name,
         transaction_reference
       )
       VALUES ($1, $2, 'bank_transfer', 'submitted', $3, 'ETB', $4, $5)
       RETURNING ${PAYMENT_SELECT_COLUMNS}`,
      [orderId, customerId, order.total_amount, bankName, transactionReference]
    );

    await client.query('COMMIT');
    return { payment: formatPayment(insertResult.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      throw createHttpError(409, 'A payment with this reference already exists.');
    }
    throw err;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Online gateway payments (Chapa hosted checkout, test mode).
//
// The payable amount always comes from orders.total_amount. Each attempt gets
// a unique merchant reference and a stable Idempotency-Key. The Chapa
// reference and checkout details returned by initialization are stored on the
// payment row. A payment becomes 'paid' only after server-to-server
// verification with Chapa (verify endpoint) matches amount, currency and
// reference. A customer returning from checkout never marks an order paid.
// ---------------------------------------------------------------------------

export async function initOnlinePayment(customerId, orderId, options = {}) {
  const provider = getActivePaymentProvider();
  if (!provider) {
    throw createHttpError(503, 'Online payment is not configured.');
  }

  // Optional customer preference from the enabled Chapa payment methods.
  let preferredMethods = [];
  const rawPreferred = options.preferredPaymentMethods;
  if (rawPreferred !== undefined && rawPreferred !== null) {
    if (!Array.isArray(rawPreferred) || rawPreferred.some((slug) => typeof slug !== 'string')) {
      throw createHttpError(
        400,
        'preferredPaymentMethods must be an array of payment method slugs.'
      );
    }
    preferredMethods = [
      ...new Set(
        rawPreferred
          .map((slug) => slug.trim().toLowerCase())
          .filter((slug) => slug.length > 0)
      ),
    ];
    if (preferredMethods.length > 10) {
      throw createHttpError(400, 'Too many preferred payment methods.');
    }
    if (preferredMethods.length > 0) {
      if (provider.name !== 'chapa') {
        throw createHttpError(400, 'Payment method selection is not supported for this provider.');
      }
      let enabled;
      try {
        enabled = await provider.fetchEnabledPaymentMethods();
      } catch (err) {
        console.error(`Chapa payment methods could not be loaded (${err?.code || 'unknown'}).`);
        throw createHttpError(502, 'Could not load Chapa payment methods. Please try again.');
      }
      const allowed = new Set(enabled.map((method) => method.slug));
      if (preferredMethods.some((slug) => !allowed.has(slug))) {
        throw createHttpError(400, 'Selected payment method is not available.');
      }
    }
  }

  const client = await pool.connect();
  let paymentRow;
  let orderInfo;
  let customerInfo;
  try {
    await client.query('BEGIN');

    const orderResult = await client.query(
      `SELECT id, customer_id, status, total_amount::text AS total_amount,
              delivery_recipient_name, delivery_phone
       FROM orders
       WHERE id = $1 AND customer_id = $2
       FOR UPDATE`,
      [orderId, customerId]
    );
    if (orderResult.rows.length === 0) {
      throw createHttpError(404, 'Order not found.');
    }
    const order = orderResult.rows[0];
    if (!UNPAID_ORDER_STATUSES.includes(order.status)) {
      throw createHttpError(409, 'Order is not eligible for payment.');
    }

    const existing = await client.query(
      `SELECT id, status, payment_method, provider, checkout_expires_at,
              (checkout_expires_at IS NOT NULL AND checkout_expires_at <= NOW()) AS expired
       FROM payments
       WHERE order_id = $1 AND status IN ('pending', 'submitted', 'under_review', 'paid')
       LIMIT 1`,
      [orderId]
    );
    if (existing.rows.length > 0) {
      const active = existing.rows[0];
      const expiredChapaCheckout =
        provider.name === 'chapa' &&
        active.payment_method === 'online_gateway' &&
        active.provider === 'chapa' &&
        active.status === 'pending' &&
        active.expired === true;
      if (expiredChapaCheckout) {
        // The old hosted checkout can no longer be paid. Close it safely and
        // create a fresh attempt below.
        await client.query(
          `UPDATE payments
           SET status = 'failed',
               provider_status = 'expired',
               status_message = 'The previous Chapa checkout expired. Start a new payment.'
           WHERE id = $1 AND status = 'pending'`,
          [active.id]
        );
      } else {
        throw createHttpError(
          409,
          active.status === 'paid'
            ? 'Order has already been paid.'
            : 'An active payment already exists for this order.'
        );
      }
    }

    const customerResult = await client.query(
      'SELECT email FROM customers WHERE id = $1',
      [customerId]
    );

    // Merchant reference: unique, maximum 20 characters (Chapa v2 limit).
    const transactionReference = `LS${crypto.randomBytes(8).toString('hex')}`;
    // One idempotency key per payment attempt.
    const idempotencyKey = `${provider.name}-${transactionReference}`;
    const providerMode = typeof provider.getMode === 'function' ? provider.getMode() : null;

    const insertResult = await client.query(
      `INSERT INTO payments (
         order_id,
         customer_id,
         payment_method,
         status,
         amount,
         currency,
         transaction_reference,
         provider,
         provider_mode,
         idempotency_key
       )
       VALUES ($1, $2, 'online_gateway', 'pending', $3, 'ETB', $4, $5, $6, $7)
       RETURNING ${PAYMENT_SELECT_COLUMNS}`,
      [
        orderId,
        customerId,
        order.total_amount,
        transactionReference,
        provider.name,
        providerMode,
        idempotencyKey,
      ]
    );
    paymentRow = insertResult.rows[0];

    const nameParts = String(order.delivery_recipient_name || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    customerInfo = {
      firstName: nameParts[0] || 'Customer',
      lastName: nameParts.slice(1).join(' ') || undefined,
      email: customerResult.rows[0]?.email ?? undefined,
      phone: order.delivery_phone ?? undefined,
    };
    orderInfo = { id: order.id };

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      throw createHttpError(409, 'An active payment already exists for this order.');
    }
    throw err;
  } finally {
    client.release();
  }

  try {
    const initialized = await provider.initializePayment({
      payment: {
        id: paymentRow.id,
        amount: paymentRow.amount,
        currency: paymentRow.currency,
        transaction_reference: paymentRow.transaction_reference,
        idempotency_key: paymentRow.idempotency_key,
      },
      order: orderInfo,
      customer: customerInfo,
      preferredPaymentMethods: preferredMethods,
    });

    const expiresAt =
      initialized.expiresAt && !Number.isNaN(Date.parse(initialized.expiresAt))
        ? new Date(initialized.expiresAt)
        : null;
    const updated = await pool.query(
      `UPDATE payments
       SET provider_reference = $2,
           provider_checkout_url = $3,
           checkout_expires_at = $4,
           provider_status = 'initialized'
       WHERE id = $1
       RETURNING ${PAYMENT_SELECT_COLUMNS}`,
      [paymentRow.id, initialized.providerReference ?? null, initialized.checkoutUrl, expiresAt]
    );
    const payment = updated.rows.length > 0 ? updated.rows[0] : paymentRow;

    return {
      payment: formatPayment(payment),
      checkoutUrl: initialized.checkoutUrl,
      provider: provider.name,
      providerReference: initialized.providerReference ?? null,
      mode: initialized.mode ?? (typeof provider.getMode === 'function' ? provider.getMode() : null),
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
    };
  } catch (err) {
    console.error(
      'Online payment initialization failed:',
      err?.code || err?.name || 'unknown'
    );
    await pool
      .query(
        `UPDATE payments
         SET status = 'failed', status_message = 'Could not initialize online payment.'
         WHERE id = $1 AND status = 'pending'`,
        [paymentRow.id]
      )
      .catch(() => {});
    throw createHttpError(502, 'Could not initialize online payment. Please try again.');
  }
}

// Chapa v2 reports the total the customer paid in verification. When the
// customer pays Chapa's processing fee, that total is the order amount plus
// service_fee (confirmed in the real test checkout receipt: Sub Total 2,080.00
// + Charge 52.00 = Total 2,132.00 ETB, verify amount 213200, service_fee 5200).
// Accept the exact order amount or order amount + the reported service fee.
// Any other amount (including any underpayment) is a mismatch.
function chapaAmountMatches(expectedCents, value) {
  const amountCents = value?.amountCents;
  if (!Number.isSafeInteger(amountCents)) {
    return false;
  }
  if (amountCents === expectedCents) {
    return true;
  }
  const serviceFeeCents = value?.serviceFeeCents;
  return (
    Number.isSafeInteger(serviceFeeCents) &&
    serviceFeeCents > 0 &&
    amountCents === expectedCents + serviceFeeCents
  );
}

const CHAPA_STATE_MESSAGES = {
  failed: 'Chapa reports the payment failed. You can try again.',
  cancelled: 'Chapa reports the payment was cancelled. You can try again.',
  incomplete: 'Chapa checkout was not completed. You can try again.',
  blocked: 'Chapa blocked this payment. Please contact support.',
};

const CHAPA_PAYMENT_COLUMNS = `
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
  provider_reference,
  provider_mode,
  provider_status,
  provider_payment_method,
  provider_service_fee_cents,
  checkout_expires_at,
  status_message,
  bank_name,
  (receipt_storage_key IS NOT NULL) AS has_receipt,
  receipt_uploaded_at,
  rejection_reason,
  created_at,
  updated_at,
  verified_at
`;

async function getPaymentForSync(paymentId) {
  const result = await pool.query(
    `SELECT ${CHAPA_PAYMENT_COLUMNS} FROM payments WHERE id = $1`,
    [paymentId]
  );
  return result.rows.length === 0 ? null : result.rows[0];
}

async function recordProviderVerificationMismatch(payment, issueType, details, verification) {
  await pool.query(
    `UPDATE payments
     SET provider_status = COALESCE($2, provider_status),
         provider_payment_method = COALESCE($3, provider_payment_method),
         provider_service_fee_cents = COALESCE($4, provider_service_fee_cents),
         status = CASE WHEN status IN ('pending', 'failed', 'under_review') THEN 'under_review' ELSE status END,
         status_message = CASE
           WHEN status <> 'paid' THEN 'Chapa verification did not match this payment. It needs administrative review.'
           ELSE status_message
         END
     WHERE id = $1`,
    [
      payment.id,
      verification?.rawStatus ?? null,
      verification?.paymentMethod ?? null,
      verification?.serviceFeeCents ?? null,
    ]
  );
  await recordReconciliationIssue({
    paymentId: payment.id,
    orderId: payment.order_id,
    issueType,
    details,
    gatewayTransactionId:
      issueType === 'gateway_reference_conflict' ? verification?.gatewayTransactionId ?? null : null,
  });
  return {
    outcome: 'reconciliation_required',
    issueType,
    paymentId: payment.id,
    orderId: payment.order_id,
  };
}

// Applies a server-to-server Chapa verification result to a payment.
async function applyChapaVerification(payment, verification, { trigger = 'verify' } = {}) {
  const expectedCents = decimalToCents(payment.amount);

  if (
    verification.merchantReference &&
    verification.merchantReference !== payment.transaction_reference
  ) {
    return recordProviderVerificationMismatch(
      payment,
      'verification_reference_mismatch',
      { expected: payment.transaction_reference, verified: verification.merchantReference, trigger },
      verification
    );
  }
  if (!verification.currency || verification.currency !== payment.currency || verification.currency !== 'ETB') {
    return recordProviderVerificationMismatch(
      payment,
      'verification_currency_mismatch',
      { expected: payment.currency, verified: verification.currency, trigger },
      verification
    );
  }
  if (!chapaAmountMatches(expectedCents, verification)) {
    return recordProviderVerificationMismatch(
      payment,
      'verification_amount_mismatch',
      {
        expectedCents,
        verifiedCents: verification.amountCents,
        serviceFeeCents: verification.serviceFeeCents ?? null,
        trigger,
      },
      verification
    );
  }

  if (verification.state === 'paid') {
    // Store provider evidence, then confirm through the shared atomic path.
    // A duplicate gateway reference on another payment is detected there and
    // recorded as a reconciliation issue instead of double-confirming.
    await pool.query(
      `UPDATE payments
       SET provider_status = 'success',
           provider_payment_method = COALESCE($2, provider_payment_method),
           provider_service_fee_cents = COALESCE($3, provider_service_fee_cents),
           provider_reference = COALESCE(provider_reference, $5),
           gateway_transaction_id = COALESCE(gateway_transaction_id, $4)
       WHERE id = $1`,
      [
        payment.id,
        verification.paymentMethod ?? null,
        verification.serviceFeeCents ?? null,
        verification.gatewayTransactionId ?? null,
        verification.gatewayTransactionId ?? null,
      ]
    );
    const confirmation = await confirmPaymentAndOrder(payment.id, {
      gatewayTransactionId: verification.gatewayTransactionId ?? null,
    });
    return { ...confirmation, paymentId: payment.id };
  }

  if (['failed', 'cancelled', 'incomplete', 'blocked'].includes(verification.state)) {
    const message = CHAPA_STATE_MESSAGES[verification.state] || 'Chapa reports the payment failed.';
    const updated = await pool.query(
      `UPDATE payments
       SET status = 'failed',
           provider_status = COALESCE($2, provider_status),
           provider_payment_method = COALESCE($3, provider_payment_method),
           provider_service_fee_cents = COALESCE($4, provider_service_fee_cents),
           status_message = $5
       WHERE id = $1 AND status IN ('pending', 'under_review')
       RETURNING id`,
      [
        payment.id,
        verification.rawStatus ?? verification.state,
        verification.paymentMethod ?? null,
        verification.serviceFeeCents ?? null,
        message,
      ]
    );
    if (updated.rows.length === 0) {
      return { outcome: 'ignored', paymentId: payment.id, orderId: payment.order_id };
    }
    return {
      outcome: verification.state === 'cancelled' ? 'cancelled' : 'failed',
      reason: message,
      paymentId: payment.id,
      orderId: payment.order_id,
    };
  }

  // Pending / auth needed / unknown non-final states: keep the payment pending.
  await pool.query(
    `UPDATE payments
     SET provider_status = COALESCE($2, provider_status),
         provider_payment_method = COALESCE($3, provider_payment_method),
         provider_service_fee_cents = COALESCE($4, provider_service_fee_cents),
         status_message = CASE WHEN status = 'pending' THEN 'Waiting for Chapa payment confirmation.' ELSE status_message END
     WHERE id = $1`,
    [
      payment.id,
      verification.rawStatus ?? 'pending',
      verification.paymentMethod ?? null,
      verification.serviceFeeCents ?? null,
    ]
  );
  return { outcome: 'pending', paymentId: payment.id, orderId: payment.order_id };
}

async function runChapaVerification(payment, { trigger }) {
  const provider = getPaymentProviderByName('chapa');
  if (!provider || !provider.isConfigured()) {
    throw createHttpError(503, 'Chapa payment verification is not configured.');
  }
  if (payment.provider_mode && payment.provider_mode !== 'test') {
    throw createHttpError(409, 'Only Chapa test-mode payments can be verified by this server.');
  }
  if (payment.status === 'paid') {
    return { outcome: 'already_processed', paymentId: payment.id, orderId: payment.order_id };
  }
  if (!['pending', 'under_review'].includes(payment.status)) {
    return {
      outcome: 'not_pending',
      status: payment.status,
      paymentId: payment.id,
      orderId: payment.order_id,
    };
  }

  let verification;
  try {
    verification = await provider.verifyPayment({
      transactionReference: payment.transaction_reference,
      providerReference: payment.provider_reference,
    });
  } catch (err) {
    console.error(`Chapa verification failed (${err?.code || 'unknown'}).`);
    throw createHttpError(502, 'Could not verify the payment with Chapa. Please try again.');
  }
  return applyChapaVerification(payment, verification, { trigger });
}

/** Customer return flow: verify the owner's Chapa payment with Chapa. */
export async function verifyChapaPaymentForCustomer(customerId, paymentId) {
  const owned = await pool.query(
    'SELECT id FROM payments WHERE id = $1 AND customer_id = $2',
    [paymentId, customerId]
  );
  if (owned.rows.length === 0) {
    throw createHttpError(404, 'Payment not found.');
  }
  const payment = await getPaymentForSync(paymentId);
  if (payment.payment_method !== 'online_gateway' || payment.provider !== 'chapa') {
    throw createHttpError(409, 'This payment is not a Chapa payment.');
  }

  const result = await runChapaVerification(payment, { trigger: 'customer_return' });
  const fresh = await getPaymentForSync(paymentId);
  const orderResult = await pool.query(
    'SELECT id, order_reference, status FROM orders WHERE id = $1',
    [payment.order_id]
  );
  const orderRow = orderResult.rows[0];
  return {
    outcome: result.outcome,
    ...(result.issueType ? { issueType: result.issueType } : {}),
    ...(result.reason ? { reason: result.reason } : {}),
    payment: formatPayment(fresh),
    order: {
      id: orderRow.id,
      orderReference: orderRow.order_reference,
      status: orderRow.status,
    },
  };
}

/** Customer cancels a pending Chapa attempt so a new attempt can start. */
export async function cancelPendingChapaAttempt(customerId, paymentId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT id, order_id, payment_method, provider, status
       FROM payments
       WHERE id = $1 AND customer_id = $2
       FOR UPDATE`,
      [paymentId, customerId]
    );
    if (result.rows.length === 0) {
      throw createHttpError(404, 'Payment not found.');
    }
    const payment = result.rows[0];
    if (payment.payment_method !== 'online_gateway' || payment.provider !== 'chapa') {
      throw createHttpError(409, 'Only a Chapa payment attempt can be cancelled here.');
    }
    if (payment.status !== 'pending') {
      throw createHttpError(409, 'Only a pending Chapa payment attempt can be cancelled.');
    }
    await client.query(
      `UPDATE payments
       SET status = 'failed',
           provider_status = 'cancelled_by_customer',
           status_message = 'Payment attempt cancelled. You can start a new payment.'
       WHERE id = $1 AND status = 'pending'`,
      [paymentId]
    );
    await client.query('COMMIT');
    const fresh = await getPaymentForSync(paymentId);
    return { payment: formatPayment(fresh) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Admin-triggered provider verification. This never marks a Chapa payment
 * paid without verified provider evidence: it asks Chapa's verify endpoint
 * and applies the verified result through the same rules as webhooks.
 */
export async function verifyChapaPaymentForAdmin(
  paymentId,
  adminId,
  { ipAddress = null } = {}
) {
  const payment = await getPaymentForSync(paymentId);
  if (!payment) {
    throw createHttpError(404, 'Payment not found.');
  }
  if (payment.payment_method !== 'online_gateway' || payment.provider !== 'chapa') {
    throw createHttpError(409, 'Only Chapa payments can be verified with the provider.');
  }
  const result = await runChapaVerification(payment, { trigger: 'admin' });
  await logAdminAction(pool, {
    adminId,
    action: 'payment.chapa_verify',
    entityType: 'payment',
    entityId: payment.id,
    details: {
      orderId: payment.order_id,
      outcome: result.outcome,
      ...(result.issueType ? { issueType: result.issueType } : {}),
    },
    ipAddress,
  });
  return result;
}

export async function uploadReceipt(customerId, paymentId, file) {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw createHttpError(400, 'Receipt image is required (multipart field "receipt").');
  }

  const paymentResult = await pool.query(
    `SELECT id, payment_method, status, receipt_storage_key
     FROM payments
     WHERE id = $1 AND customer_id = $2`,
    [paymentId, customerId]
  );
  if (paymentResult.rows.length === 0) {
    throw createHttpError(404, 'Payment not found.');
  }
  const payment = paymentResult.rows[0];
  if (payment.payment_method !== 'bank_transfer') {
    throw createHttpError(400, 'Receipts are only accepted for bank transfer payments.');
  }
  if (!ACTIVE_PAYMENT_STATUSES.includes(payment.status)) {
    throw createHttpError(409, 'Receipt cannot be uploaded for a payment in this status.');
  }

  // Validate the actual file bytes, not just the filename or MIME header.
  const imageType = detectImageType(file.buffer);
  if (!imageType) {
    throw createHttpError(400, 'Receipt must be a valid JPEG, PNG or WebP image.');
  }

  const stored = await storeReceiptFile({ buffer: file.buffer, imageType });

  let updateResult;
  try {
    updateResult = await pool.query(
      `UPDATE payments
       SET receipt_storage_key = $1,
           receipt_mime_type = $2,
           receipt_size_bytes = $3,
           receipt_uploaded_at = NOW(),
           status = CASE WHEN status IN ('pending', 'submitted') THEN 'under_review' ELSE status END
       WHERE id = $4
         AND customer_id = $5
         AND payment_method = 'bank_transfer'
         AND status IN ('pending', 'submitted', 'under_review')
       RETURNING ${PAYMENT_SELECT_COLUMNS}`,
      [stored.storageKey, stored.mimeType, stored.sizeBytes, paymentId, customerId]
    );
  } catch (err) {
    await removeReceiptFile(stored.storageKey);
    throw err;
  }

  if (updateResult.rows.length === 0) {
    await removeReceiptFile(stored.storageKey);
    throw createHttpError(409, 'Receipt cannot be uploaded for a payment in this status.');
  }

  if (payment.receipt_storage_key && payment.receipt_storage_key !== stored.storageKey) {
    await removeReceiptFile(payment.receipt_storage_key);
  }

  return { payment: formatPayment(updateResult.rows[0]) };
}

export async function getReceiptFile(customerId, paymentId) {
  const paymentResult = await pool.query(
    `SELECT id, receipt_storage_key, receipt_mime_type
     FROM payments
     WHERE id = $1 AND customer_id = $2`,
    [paymentId, customerId]
  );
  if (paymentResult.rows.length === 0) {
    throw createHttpError(404, 'Payment not found.');
  }
  const payment = paymentResult.rows[0];
  if (!payment.receipt_storage_key) {
    throw createHttpError(404, 'Receipt not found.');
  }

  const buffer = await readReceiptFile(payment.receipt_storage_key);
  if (!buffer) {
    throw createHttpError(404, 'Receipt not found.');
  }

  return {
    buffer,
    mimeType: payment.receipt_mime_type || 'application/octet-stream',
    extension: receiptExtensionFromMime(payment.receipt_mime_type),
  };
}

export async function getPaymentForCustomer(customerId, paymentId) {
  const result = await pool.query(
    `SELECT ${PAYMENT_SELECT_COLUMNS}
     FROM payments
     WHERE id = $1 AND customer_id = $2`,
    [paymentId, customerId]
  );
  return result.rows.length === 0 ? null : formatPayment(result.rows[0]);
}

export async function listPayments(customerId, { page, limit }) {
  const countResult = await pool.query(
    'SELECT COUNT(*)::int AS total FROM payments WHERE customer_id = $1',
    [customerId]
  );
  const total = countResult.rows[0].total;

  const result = await pool.query(
    `SELECT ${PAYMENT_SELECT_COLUMNS}
     FROM payments
     WHERE customer_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT $2 OFFSET $3`,
    [customerId, limit, (page - 1) * limit]
  );

  return {
    payments: result.rows.map(formatPayment),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

// Webhook handling. Signature verification happens before any event field is
// used. The raw body hash is stored so repeated deliveries are acknowledged
// without being processed again. Successful online payments are always
// confirmed with the provider's server-to-server verification endpoint.
export async function processPaymentWebhook(providerName, { rawBody, headers }) {
  const provider = getPaymentProviderByName(providerName);
  if (!provider || !provider.isConfigured()) {
    throw createHttpError(404, 'Payment provider not found.');
  }
  if (!provider.isWebhookConfigured || !provider.isWebhookConfigured()) {
    throw createHttpError(503, 'Payment webhook is not configured.');
  }
  if (!provider.verifyWebhookSignature({ rawBody, headers })) {
    throw createHttpError(401, 'Invalid webhook signature.');
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(rawBody).toString('utf8'));
  } catch {
    throw createHttpError(400, 'Invalid JSON webhook body.');
  }

  const event = provider.parseWebhookEvent(payload);
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');

  const insertResult = await pool.query(
    `INSERT INTO payment_webhook_events (provider, body_sha256, event_type)
     VALUES ($1, $2, $3)
     ON CONFLICT (provider, body_sha256) DO NOTHING
     RETURNING id`,
    [provider.name, bodyHash, event.eventType ? String(event.eventType).slice(0, 100) : null]
  );
  if (insertResult.rows.length === 0) {
    return { received: true, duplicate: true };
  }
  const eventRowId = insertResult.rows[0].id;

  try {
    const result = await handleWebhookEvent(provider, event);
    await pool.query(
      `UPDATE payment_webhook_events
       SET processed_at = NOW(), outcome = $2, payment_id = $3
       WHERE id = $1`,
      [eventRowId, String(result.outcome ?? 'processed').slice(0, 60), result.paymentId ?? null]
    );
    return {
      received: true,
      duplicate: false,
      outcome: result.outcome,
      ...(result.paymentId ? { paymentId: result.paymentId } : {}),
    };
  } catch (err) {
    const status = Number.isInteger(err?.status) ? err.status : 500;
    if (status < 500) {
      // A valid, signed delivery with invalid data: record the rejection and
      // do not change any payment state.
      await pool
        .query(
          `UPDATE payment_webhook_events
           SET processed_at = NOW(), outcome = 'rejected', payment_id = $2
           WHERE id = $1`,
          [eventRowId, err?.paymentId ?? null]
        )
        .catch(() => {});
      throw err;
    }
    // Unexpected failure: remove the event record so the provider can retry.
    await pool
      .query('DELETE FROM payment_webhook_events WHERE id = $1', [eventRowId])
      .catch(() => {});
    throw err;
  }
}

async function handleWebhookEvent(provider, event) {
  if (!event.supported) {
    return { outcome: 'ignored' };
  }
  // Webhooks carry the provider environment. This server only processes test
  // mode events for the configured test key.
  if (provider.name === 'chapa' && event.mode && event.mode !== 'test') {
    throw new WebhookRejectionError('Webhook environment does not match the configured test mode.');
  }
  if (!event.merchantReference) {
    throw new WebhookRejectionError('Missing transaction reference.');
  }

  const paymentResult = await pool.query(
    `SELECT id, order_id, customer_id, payment_method, status,
            amount::text AS amount, currency, transaction_reference,
            gateway_transaction_id, provider, provider_reference
     FROM payments
     WHERE transaction_reference = $1 AND payment_method = 'online_gateway'`,
    [event.merchantReference]
  );
  if (paymentResult.rows.length === 0) {
    throw new WebhookRejectionError('Unknown transaction reference.');
  }
  const payment = paymentResult.rows[0];

  if (payment.provider && payment.provider !== provider.name) {
    throw new WebhookRejectionError(
      'Transaction reference does not belong to this payment provider.',
      payment.id
    );
  }

  if (!event.currency || event.currency !== payment.currency || event.currency !== 'ETB') {
    throw new WebhookRejectionError(
      'Webhook currency does not match the payment.',
      payment.id
    );
  }

  const expectedCents = decimalToCents(payment.amount);
  if (!chapaAmountMatches(expectedCents, event)) {
    throw new WebhookRejectionError(
      'Webhook amount does not match the payment.',
      payment.id
    );
  }

  // A confirmed payment is final. Duplicate or late events (including a late
  // failure after success) are acknowledged without changing state.
  if (payment.status === 'paid') {
    return { outcome: 'already_processed', paymentId: payment.id };
  }

  // Never rely on the webhook body or a redirect alone: always verify
  // server-to-server before changing payment or order state. This also
  // resolves out-of-order events (for example a late failure event for a
  // payment that Chapa now reports as success).
  let verification;
  try {
    verification = await provider.verifyPayment({
      transactionReference: payment.transaction_reference,
      providerReference: payment.provider_reference,
    });
  } catch (err) {
    console.error(`Chapa verification failed during webhook (${err?.code || 'unknown'}).`);
    throw createHttpError(502, 'Payment verification is temporarily unavailable.');
  }

  if (
    verification.merchantReference &&
    verification.merchantReference !== payment.transaction_reference
  ) {
    throw new WebhookRejectionError(
      'Verified transaction reference does not match the payment.',
      payment.id
    );
  }
  if (verification.currency !== payment.currency || verification.currency !== 'ETB') {
    throw new WebhookRejectionError(
      'Verified payment currency does not match the payment.',
      payment.id
    );
  }
  if (!chapaAmountMatches(expectedCents, verification)) {
    throw new WebhookRejectionError(
      'Verified payment amount does not match the payment.',
      payment.id
    );
  }

  const result = await applyChapaVerification(payment, verification, {
    trigger: `webhook.${event.kind}`,
  });
  return { ...result, paymentId: payment.id };
}

// ---------------------------------------------------------------------------
// Administrative manual-payment verification (used by protected admin routes).
//
// Approval reuses confirmPaymentRecord above, so stock deduction, order status
// and rollback behavior stay identical to the existing confirmation path.
// ---------------------------------------------------------------------------

export async function approveManualPayment(paymentId, adminId, { ipAddress = null } = {}) {
  const client = await pool.connect();
  let payment = null;
  try {
    await client.query('BEGIN');

    const paymentResult = await client.query(
      `SELECT id, order_id, status, payment_method, receipt_storage_key,
              amount::text AS amount, currency, transaction_reference,
              gateway_transaction_id, provider
       FROM payments
       WHERE id = $1
       FOR UPDATE`,
      [paymentId]
    );
    if (paymentResult.rows.length === 0) {
      throw createHttpError(404, 'Payment not found.');
    }
    payment = paymentResult.rows[0];

    if (payment.payment_method !== 'bank_transfer') {
      throw createHttpError(409, 'Only bank transfer payments can be manually approved.');
    }
    if (payment.status === 'paid') {
      throw createHttpError(409, 'Payment has already been approved.');
    }
    if (!ACTIVE_PAYMENT_STATUSES.includes(payment.status)) {
      throw createHttpError(409, 'Payment is not eligible for approval.');
    }
    if (!payment.receipt_storage_key) {
      throw createHttpError(409, 'A receipt must be uploaded before approval.');
    }

    const result = await confirmPaymentRecord(client, payment, {
      gatewayTransactionId: null,
      adminId,
      historyReason: 'Manual bank transfer approved.',
    });

    const reviewResult = await client.query(
      `UPDATE payments
       SET reviewed_by_admin_id = $2,
           reviewed_at = NOW(),
           rejection_reason = NULL
       WHERE id = $1
       RETURNING ${PAYMENT_SELECT_COLUMNS}`,
      [payment.id, adminId]
    );

    await logAdminAction(client, {
      adminId,
      action: 'payment.approve',
      entityType: 'payment',
      entityId: payment.id,
      details: { orderId: payment.order_id, outcome: result.outcome },
      ipAddress,
    });

    await client.query('COMMIT');
    return {
      ...result,
      payment: formatPayment(reviewResult.rows[0]),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (payment && err instanceof PaymentReconciliationError) {
      await recordReconciliationIssue({
        paymentId: payment.id,
        orderId: payment.order_id,
        issueType: err.issueType,
        details: err.details,
        gatewayTransactionId: null,
      });
      await logAdminAction(pool, {
        adminId,
        action: 'payment.approve',
        entityType: 'payment',
        entityId: payment.id,
        details: {
          orderId: payment.order_id,
          outcome: 'reconciliation_required',
          issueType: err.issueType,
        },
        ipAddress,
      });
      return {
        outcome: 'reconciliation_required',
        issueType: err.issueType,
        paymentId: payment.id,
        orderId: payment.order_id,
      };
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function rejectManualPayment(
  paymentId,
  reason,
  adminId,
  { ipAddress = null } = {}
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const paymentResult = await client.query(
      `SELECT id, order_id, payment_method, status
       FROM payments
       WHERE id = $1
       FOR UPDATE`,
      [paymentId]
    );
    if (paymentResult.rows.length === 0) {
      throw createHttpError(404, 'Payment not found.');
    }
    const payment = paymentResult.rows[0];
    if (payment.payment_method !== 'bank_transfer') {
      throw createHttpError(409, 'Only bank transfer payments can be manually rejected.');
    }
    if (payment.status === 'paid') {
      throw createHttpError(409, 'A paid payment cannot be rejected.');
    }
    if (!ACTIVE_PAYMENT_STATUSES.includes(payment.status)) {
      throw createHttpError(409, 'Payment is not eligible for rejection.');
    }

    const result = await client.query(
      `UPDATE payments
       SET status = 'rejected',
           status_message = $2,
           rejection_reason = $2,
           reviewed_by_admin_id = $3,
           reviewed_at = NOW()
       WHERE id = $1
       RETURNING ${PAYMENT_SELECT_COLUMNS}`,
      [paymentId, reason, adminId]
    );

    await logAdminAction(client, {
      adminId,
      action: 'payment.reject',
      entityType: 'payment',
      entityId: paymentId,
      details: { orderId: payment.order_id, reason },
      ipAddress,
    });

    await client.query('COMMIT');
    return { payment: formatPayment(result.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
