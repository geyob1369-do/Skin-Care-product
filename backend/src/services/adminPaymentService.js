import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { centsToNumber, decimalToCents } from '../utils/money.js';
import { readReceiptFile, receiptExtensionFromMime } from './receiptStorage.js';
import { logAdminAction } from './auditService.js';

function paymentAmount(row) {
  return centsToNumber(decimalToCents(row.amount));
}

function formatAwaitingPayment(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    customerId: row.customer_id,
    paymentMethod: row.payment_method,
    status: row.status,
    amount: paymentAmount(row),
    currency: row.currency,
    transactionReference: row.transaction_reference ?? null,
    bankName: row.bank_name ?? null,
    hasReceipt: Boolean(row.has_receipt),
    receiptUploadedAt: row.receipt_uploaded_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    order: {
      id: row.order_id,
      status: row.order_status,
      total: centsToNumber(decimalToCents(row.order_total)),
      createdAt: row.order_created_at,
    },
    customer: {
      id: row.customer_id,
      fullName: row.customer_name,
      email: row.customer_email,
    },
  };
}

function formatAdminPayment(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    customerId: row.customer_id,
    paymentMethod: row.payment_method,
    status: row.status,
    amount: paymentAmount(row),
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
    receiptMimeType: row.receipt_mime_type ?? null,
    receiptSizeBytes: row.receipt_size_bytes ?? null,
    statusMessage: row.status_message ?? null,
    rejectionReason: row.rejection_reason ?? null,
    reviewedAt: row.reviewed_at ?? null,
    reviewedBy: row.reviewed_by_admin_id
      ? {
          id: row.reviewed_by_admin_id,
          fullName: row.reviewed_by_name,
          email: row.reviewed_by_email,
        }
      : null,
    verifiedAt: row.verified_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    order: {
      id: row.order_id,
      status: row.order_status,
      total: centsToNumber(decimalToCents(row.order_total)),
      createdAt: row.order_created_at,
    },
    customer: {
      id: row.customer_id,
      fullName: row.customer_name,
      email: row.customer_email,
    },
  };
}

export async function listPaymentsAwaitingReview({ page, limit, status }) {
  const statuses = status ? [status] : ['submitted', 'under_review'];

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM payments
     WHERE payment_method = 'bank_transfer'
       AND status = ANY($1::text[])`,
    [statuses]
  );
  const total = countResult.rows[0].total;

  const result = await pool.query(
    `SELECT
       p.id,
       p.order_id,
       p.customer_id,
       p.payment_method,
       p.status,
       p.amount::text AS amount,
       p.currency,
       p.transaction_reference,
       p.bank_name,
       (p.receipt_storage_key IS NOT NULL) AS has_receipt,
       p.receipt_uploaded_at,
       p.created_at,
       p.updated_at,
       o.status AS order_status,
       o.total_amount::text AS order_total,
       o.created_at AS order_created_at,
       c.full_name AS customer_name,
       c.email AS customer_email
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     JOIN customers c ON c.id = p.customer_id
     WHERE p.payment_method = 'bank_transfer'
       AND p.status = ANY($1::text[])
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT $2 OFFSET $3`,
    [statuses, limit, (page - 1) * limit]
  );

  return {
    payments: result.rows.map(formatAwaitingPayment),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function formatAdminPaymentListItem(row) {
  const base = formatAdminPayment(row);
  return {
    ...base,
    simulated: row.provider === 'simulated',
    order: {
      ...base.order,
      orderReference: row.order_reference,
    },
    customer: {
      ...base.customer,
      phone: row.customer_phone ?? null,
    },
  };
}

// Lists every payment record (manual bank transfers, simulated demo payments
// and real gateway payments) with filters for the seller dashboard.
export async function listAdminPayments({
  page,
  limit,
  status,
  paymentMethod,
  provider,
  search,
}) {
  const conditions = [];
  const params = [];
  if (status) {
    params.push(status);
    conditions.push(`p.status = $${params.length}`);
  }
  if (paymentMethod) {
    params.push(paymentMethod);
    conditions.push(`p.payment_method = $${params.length}`);
  }
  if (provider) {
    params.push(provider);
    conditions.push(`p.provider = $${params.length}`);
  }
  if (search) {
    params.push(`%${escapeLike(search)}%`);
    const ref = params.length;
    params.push(`%${escapeLike(search)}%`);
    const orderRef = params.length;
    params.push(`%${escapeLike(search)}%`);
    const name = params.length;
    params.push(`%${escapeLike(search)}%`);
    const email = params.length;
    params.push(`%${escapeLike(search)}%`);
    const txn = params.length;
    conditions.push(
      `(o.order_reference ILIKE $${orderRef} ESCAPE '\\'
        OR c.full_name ILIKE $${name} ESCAPE '\\'
        OR c.email ILIKE $${email} ESCAPE '\\'
        OR COALESCE(p.transaction_reference, '') ILIKE $${txn} ESCAPE '\\'
        OR CAST(p.id AS text) = $${ref})`
    );
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     JOIN customers c ON c.id = p.customer_id
     ${whereClause}`,
    params
  );
  const total = countResult.rows[0].total;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;
  const result = await pool.query(
    `SELECT
       p.id,
       p.order_id,
       p.customer_id,
       p.payment_method,
       p.status,
       p.amount::text AS amount,
       p.currency,
       p.transaction_reference,
       p.gateway_transaction_id,
       p.provider,
       p.provider_reference,
       p.provider_mode,
       p.provider_payment_method,
       p.provider_status,
       p.checkout_expires_at,
       p.bank_name,
       (p.receipt_storage_key IS NOT NULL) AS has_receipt,
       p.receipt_mime_type,
       p.receipt_size_bytes,
       p.receipt_uploaded_at,
       p.status_message,
       p.rejection_reason,
       p.reviewed_at,
       p.reviewed_by_admin_id,
       p.verified_at,
       p.created_at,
       p.updated_at,
       o.order_reference,
       o.status AS order_status,
       o.total_amount::text AS order_total,
       o.created_at AS order_created_at,
       c.full_name AS customer_name,
       c.email AS customer_email,
       c.phone AS customer_phone,
       ra.full_name AS reviewed_by_name,
       ra.email AS reviewed_by_email
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     JOIN customers c ON c.id = p.customer_id
     LEFT JOIN admins ra ON ra.id = p.reviewed_by_admin_id
     ${whereClause}
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...params, limit, (page - 1) * limit]
  );

  return {
    payments: result.rows.map(formatAdminPaymentListItem),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getAdminPaymentById(id) {
  const result = await pool.query(
    `SELECT
       p.id,
       p.order_id,
       p.customer_id,
       p.payment_method,
       p.status,
       p.amount::text AS amount,
       p.currency,
       p.transaction_reference,
       p.gateway_transaction_id,
       p.provider,
       p.provider_reference,
       p.provider_mode,
       p.provider_payment_method,
       p.provider_status,
       p.checkout_expires_at,
       p.bank_name,
       (p.receipt_storage_key IS NOT NULL) AS has_receipt,
       p.receipt_mime_type,
       p.receipt_size_bytes,
       p.receipt_uploaded_at,
       p.status_message,
       p.rejection_reason,
       p.reviewed_at,
       p.reviewed_by_admin_id,
       p.verified_at,
       p.created_at,
       p.updated_at,
       o.status AS order_status,
       o.total_amount::text AS order_total,
       o.created_at AS order_created_at,
       c.full_name AS customer_name,
       c.email AS customer_email,
       ra.full_name AS reviewed_by_name,
       ra.email AS reviewed_by_email
     FROM payments p
     JOIN orders o ON o.id = p.order_id
     JOIN customers c ON c.id = p.customer_id
     LEFT JOIN admins ra ON ra.id = p.reviewed_by_admin_id
     WHERE p.id = $1`,
    [id]
  );

  return result.rows.length === 0 ? null : formatAdminPayment(result.rows[0]);
}

export async function getAdminReceiptFile(paymentId, adminId, { ipAddress = null } = {}) {
  const paymentResult = await pool.query(
    `SELECT id, receipt_storage_key, receipt_mime_type
     FROM payments
     WHERE id = $1`,
    [paymentId]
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

  await logAdminAction(pool, {
    adminId,
    action: 'payment.receipt_view',
    entityType: 'payment',
    entityId: paymentId,
    details: null,
    ipAddress,
  });

  return {
    buffer,
    mimeType: payment.receipt_mime_type || 'application/octet-stream',
    extension: receiptExtensionFromMime(payment.receipt_mime_type),
  };
}
