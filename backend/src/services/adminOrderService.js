import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { centsToNumber, decimalToCents } from '../utils/money.js';
import { logAdminAction } from './auditService.js';

// Seller-side order management (Task 7).
// All order reads and writes use parameterized SQL. Status changes run in a
// PostgreSQL transaction that locks the order row, validates the transition,
// records history and writes an admin audit log row.

export const ORDER_STATUSES = Object.freeze([
  'pending',
  'pending_payment',
  'confirmed',
  'processing',
  'ready_for_delivery',
  'shipped',
  'out_for_delivery',
  'delivered',
  'cancelled',
]);

export const PAYMENT_STATUSES = Object.freeze([
  'pending',
  'submitted',
  'under_review',
  'paid',
  'failed',
  'rejected',
  'refunded',
]);

export const PAYMENT_METHODS = Object.freeze(['bank_transfer', 'online_gateway']);

export const ORDER_SORTS = Object.freeze(['newest', 'oldest']);

// Fulfilment flow:
//   pending -> confirmed -> processing -> ready_for_delivery
//           -> out_for_delivery -> delivered
// The older 'shipped' status stays valid for existing rows and as an alias
// step between processing/ready_for_delivery and delivered.
// Cancellation is allowed only for unpaid orders without an active payment.
const ORDER_TRANSITIONS = Object.freeze({
  pending: ['confirmed', 'cancelled'],
  pending_payment: ['confirmed', 'cancelled'],
  confirmed: ['processing'],
  processing: ['ready_for_delivery', 'shipped'],
  ready_for_delivery: ['out_for_delivery', 'shipped'],
  shipped: ['delivered', 'out_for_delivery'],
  out_for_delivery: ['delivered'],
  delivered: [],
  cancelled: [],
});

const ACTIVE_OR_PAID_PAYMENT_STATUSES = ['pending', 'submitted', 'under_review', 'paid'];

const SORT_SQL = {
  newest: 'o.created_at DESC, o.id DESC',
  oldest: 'o.created_at ASC, o.id ASC',
};

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function money(value) {
  return centsToNumber(decimalToCents(value));
}

function availableNextStatuses(status, hasPaidPayment, hasBlockingPayment) {
  const next = ORDER_TRANSITIONS[status] ?? [];
  return next.filter((target) => {
    if (target === 'confirmed') {
      return Boolean(hasPaidPayment);
    }
    if (target === 'cancelled') {
      return (
        (status === 'pending' || status === 'pending_payment') &&
        !hasBlockingPayment
      );
    }
    return true;
  });
}

const LATEST_PAYMENT_JOIN = `
  LEFT JOIN LATERAL (
    SELECT
      p.id,
      p.payment_method,
      p.status,
      p.amount::text AS amount,
      p.currency,
      p.bank_name,
      p.transaction_reference,
      p.created_at,
      p.verified_at
    FROM payments p
    WHERE p.order_id = o.id
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT 1
  ) lp ON TRUE
`;

const ORDER_LIST_SELECT = `
  SELECT
    o.id,
    o.order_reference,
    o.status,
    o.subtotal::text AS subtotal,
    o.delivery_fee::text AS delivery_fee,
    o.total_amount::text AS total_amount,
    o.created_at,
    o.updated_at,
    o.cancelled_at,
    c.id AS customer_id,
    c.full_name AS customer_name,
    c.email AS customer_email,
    c.phone AS customer_phone,
    (SELECT COALESCE(SUM(oi.quantity), 0)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
    EXISTS (
      SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status = 'paid'
    ) AS has_paid_payment,
    EXISTS (
      SELECT 1 FROM payments p
      WHERE p.order_id = o.id
        AND p.status IN ('pending', 'submitted', 'under_review', 'paid')
    ) AS has_blocking_payment,
    lp.id AS latest_payment_id,
    lp.payment_method AS latest_payment_method,
    lp.status AS latest_payment_status,
    lp.amount::text AS latest_payment_amount,
    lp.currency AS latest_payment_currency,
    lp.bank_name AS latest_payment_bank_name,
    lp.transaction_reference AS latest_payment_reference,
    lp.created_at AS latest_payment_created_at,
    lp.verified_at AS latest_payment_verified_at
  FROM orders o
  JOIN customers c ON c.id = o.customer_id
  ${LATEST_PAYMENT_JOIN}
`;

function formatOrderListItem(row) {
  const hasPaidPayment = Boolean(row.has_paid_payment);
  const hasBlockingPayment = Boolean(row.has_blocking_payment);
  return {
    id: row.id,
    orderReference: row.order_reference,
    status: row.status,
    currency: 'ETB',
    subtotal: money(row.subtotal),
    deliveryFee: money(row.delivery_fee),
    total: money(row.total_amount),
    itemCount: row.item_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    cancelledAt: row.cancelled_at ?? null,
    customer: {
      id: row.customer_id,
      fullName: row.customer_name,
      email: row.customer_email,
      phone: row.customer_phone ?? null,
    },
    payment: row.latest_payment_id
      ? {
          id: row.latest_payment_id,
          paymentMethod: row.latest_payment_method,
          status: row.latest_payment_status,
          amount: money(row.latest_payment_amount),
          currency: row.latest_payment_currency || 'ETB',
          bankName: row.latest_payment_bank_name ?? null,
          transactionReference: row.latest_payment_reference ?? null,
          createdAt: row.latest_payment_created_at,
          verifiedAt: row.latest_payment_verified_at ?? null,
        }
      : null,
    availableStatuses: availableNextStatuses(
      row.status,
      hasPaidPayment,
      hasBlockingPayment
    ),
  };
}

export async function listAdminOrders({
  page,
  limit,
  search,
  status,
  paymentStatus,
  paymentMethod,
  dateFrom,
  dateTo,
  sort = 'newest',
}) {
  const conditions = [];
  const params = [];

  if (status) {
    params.push(status);
    conditions.push(`o.status = $${params.length}`);
  }
  if (paymentStatus) {
    params.push(paymentStatus);
    conditions.push(`lp.status = $${params.length}`);
  }
  if (paymentMethod) {
    params.push(paymentMethod);
    conditions.push(`lp.payment_method = $${params.length}`);
  }
  if (dateFrom) {
    params.push(dateFrom);
    conditions.push(`o.created_at >= $${params.length}::date`);
  }
  if (dateTo) {
    params.push(dateTo);
    conditions.push(`o.created_at < ($${params.length}::date + INTERVAL '1 day')`);
  }
  if (search) {
    params.push(`%${escapeLike(search)}%`);
    const ref = params.length;
    params.push(`%${escapeLike(search)}%`);
    const name = params.length;
    params.push(`%${escapeLike(search)}%`);
    const phone = params.length;
    conditions.push(
      `(o.order_reference ILIKE $${ref} ESCAPE '\\'
        OR c.full_name ILIKE $${name} ESCAPE '\\'
        OR COALESCE(c.phone, '') ILIKE $${phone} ESCAPE '\\')`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = SORT_SQL[sort] || SORT_SQL.newest;

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM orders o
     JOIN customers c ON c.id = o.customer_id
     ${LATEST_PAYMENT_JOIN}
     ${whereClause}`,
    params
  );
  const total = countResult.rows[0].total;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;
  const result = await pool.query(
    `${ORDER_LIST_SELECT}
     ${whereClause}
     ORDER BY ${orderBy}
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...params, limit, (page - 1) * limit]
  );

  return {
    orders: result.rows.map(formatOrderListItem),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

function formatOrderItem(row) {
  return {
    id: row.id,
    productId: row.product_id,
    productName: row.product_name,
    imageUrl: row.image_url ?? null,
    unitPrice: money(row.unit_price),
    quantity: row.quantity,
    lineSubtotal: money(row.line_subtotal),
  };
}

function formatAdminPayment(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    customerId: row.customer_id,
    paymentMethod: row.payment_method,
    status: row.status,
    amount: money(row.amount),
    currency: row.currency,
    transactionReference: row.transaction_reference ?? null,
    gatewayTransactionId: row.gateway_transaction_id ?? null,
    provider: row.provider ?? null,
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
  };
}

async function fetchOrderPayments(orderId) {
  const paymentsResult = await pool.query(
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
       ra.full_name AS reviewed_by_name,
       ra.email AS reviewed_by_email
     FROM payments p
     LEFT JOIN admins ra ON ra.id = p.reviewed_by_admin_id
     WHERE p.order_id = $1
     ORDER BY p.created_at DESC, p.id DESC`,
    [orderId]
  );

  const payments = paymentsResult.rows.map(formatAdminPayment);
  const paymentIds = payments.map((payment) => payment.id);

  let paymentHistory = [];
  if (paymentIds.length > 0) {
    const historyResult = await pool.query(
      `SELECT
         l.id,
         l.entity_id AS payment_id,
         l.action,
         l.details,
         l.created_at,
         l.admin_id,
         a.full_name AS admin_full_name,
         a.email AS admin_email
       FROM admin_audit_logs l
       JOIN admins a ON a.id = l.admin_id
       WHERE l.entity_type = 'payment'
         AND l.entity_id = ANY($1::int[])
       ORDER BY l.created_at DESC, l.id DESC`,
      [paymentIds]
    );
    paymentHistory = historyResult.rows.map((row) => ({
      id: row.id,
      paymentId: row.payment_id,
      action: row.action,
      details: row.details ?? null,
      createdAt: row.created_at,
      admin: {
        id: row.admin_id,
        fullName: row.admin_full_name,
        email: row.admin_email,
      },
    }));
  }

  return { payments, paymentHistory };
}

export async function getAdminOrderPaymentsForOrder(orderId) {
  const orderResult = await pool.query(
    'SELECT id, order_reference, status FROM orders WHERE id = $1',
    [orderId]
  );
  if (orderResult.rows.length === 0) {
    throw createHttpError(404, 'Order not found.');
  }
  const order = orderResult.rows[0];
  const { payments, paymentHistory } = await fetchOrderPayments(orderId);
  return {
    orderId: order.id,
    orderReference: order.order_reference,
    orderStatus: order.status,
    payments,
    paymentHistory,
  };
}

export async function getAdminOrderById(orderId) {
  const orderResult = await pool.query(
    `${ORDER_LIST_SELECT}
     WHERE o.id = $1`,
    [orderId]
  );
  if (orderResult.rows.length === 0) {
    return null;
  }
  const row = orderResult.rows[0];

  const itemsResult = await pool.query(
    `SELECT
       oi.id,
       oi.product_id,
       oi.product_name,
       oi.unit_price::text AS unit_price,
       oi.quantity,
       oi.line_subtotal::text AS line_subtotal,
       (
         SELECT i.image_url
         FROM product_images i
         WHERE i.product_id = oi.product_id
         ORDER BY i.is_primary DESC, i.id ASC
         LIMIT 1
       ) AS image_url
     FROM order_items oi
     WHERE oi.order_id = $1
     ORDER BY oi.id ASC`,
    [orderId]
  );

  const historyResult = await pool.query(
    `SELECT
       h.id,
       h.from_status,
       h.to_status,
       h.reason,
       h.created_at,
       h.changed_by_admin_id,
       a.full_name AS admin_full_name,
       a.email AS admin_email
     FROM order_status_history h
     LEFT JOIN admins a ON a.id = h.changed_by_admin_id
     WHERE h.order_id = $1
     ORDER BY h.created_at ASC, h.id ASC`,
    [orderId]
  );

  // Delivery fields are read directly from the order row.
  const deliveryResult = await pool.query(
    `SELECT
       delivery_recipient_name,
       delivery_phone,
       delivery_region,
       delivery_city,
       delivery_subcity,
       delivery_woreda,
       delivery_address,
       delivery_instructions,
       stock_reserved
     FROM orders
     WHERE id = $1`,
    [orderId]
  );
  const delivery = deliveryResult.rows[0];

  const { payments, paymentHistory } = await fetchOrderPayments(orderId);
  const summary = formatOrderListItem(row);

  return {
    id: row.id,
    orderReference: row.order_reference,
    status: row.status,
    currency: 'ETB',
    subtotal: money(row.subtotal),
    deliveryFee: money(row.delivery_fee),
    total: money(row.total_amount),
    itemCount: row.item_count,
    stockReserved: Boolean(delivery.stock_reserved),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    cancelledAt: row.cancelled_at ?? null,
    customer: {
      id: row.customer_id,
      fullName: row.customer_name,
      email: row.customer_email,
      phone: row.customer_phone ?? null,
    },
    delivery: {
      recipientName: delivery.delivery_recipient_name,
      phone: delivery.delivery_phone,
      region: delivery.delivery_region ?? null,
      city: delivery.delivery_city ?? null,
      subcity: delivery.delivery_subcity ?? null,
      woreda: delivery.delivery_woreda ?? null,
      address: delivery.delivery_address,
      instructions: delivery.delivery_instructions ?? null,
    },
    items: itemsResult.rows.map(formatOrderItem),
    payments,
    paymentHistory,
    statusHistory: historyResult.rows.map((historyRow) => ({
      id: historyRow.id,
      fromStatus: historyRow.from_status ?? null,
      toStatus: historyRow.to_status,
      reason: historyRow.reason ?? null,
      createdAt: historyRow.created_at,
      changedBy: historyRow.changed_by_admin_id
        ? {
            id: historyRow.changed_by_admin_id,
            fullName: historyRow.admin_full_name,
            email: historyRow.admin_email,
          }
        : null,
    })),
    availableStatuses: summary.availableStatuses,
  };
}

export async function updateAdminOrderStatus(
  orderId,
  { status, reason = null },
  adminId,
  { ipAddress = null } = {}
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderResult = await client.query(
      `SELECT id, order_reference, status, stock_reserved
       FROM orders
       WHERE id = $1
       FOR UPDATE`,
      [orderId]
    );
    if (orderResult.rows.length === 0) {
      throw createHttpError(404, 'Order not found.');
    }
    const order = orderResult.rows[0];
    const currentStatus = order.status;

    if (status === currentStatus) {
      throw createHttpError(409, `Order is already in status "${currentStatus}".`);
    }

    const allowedNext = ORDER_TRANSITIONS[currentStatus] ?? [];
    if (!allowedNext.includes(status)) {
      throw createHttpError(
        409,
        `Order status cannot change from "${currentStatus}" to "${status}".`
      );
    }

    if (status === 'confirmed') {
      const paidResult = await client.query(
        `SELECT id FROM payments
         WHERE order_id = $1 AND status = 'paid'
         LIMIT 1`,
        [orderId]
      );
      if (paidResult.rows.length === 0) {
        throw createHttpError(
          409,
          'Order can only be confirmed after a payment is verified.'
        );
      }
    }

    if (status === 'cancelled') {
      const blockingPayment = await client.query(
        `SELECT id, status FROM payments
         WHERE order_id = $1 AND status = ANY($2::text[])
         LIMIT 1`,
        [orderId, ACTIVE_OR_PAID_PAYMENT_STATUSES]
      );
      if (blockingPayment.rows.length > 0) {
        throw createHttpError(
          409,
          'Order has an active or completed payment. Resolve or reject the payment before cancelling.'
        );
      }

      if (order.stock_reserved) {
        const itemsResult = await client.query(
          `SELECT product_id, SUM(quantity)::int AS quantity
           FROM order_items
           WHERE order_id = $1 AND product_id IS NOT NULL
           GROUP BY product_id
           ORDER BY product_id ASC`,
          [orderId]
        );
        for (const row of itemsResult.rows) {
          await client.query(
            `UPDATE products
             SET stock_quantity = stock_quantity + $1
             WHERE id = $2`,
            [row.quantity, row.product_id]
          );
        }
      }
    }

    await client.query(
      `UPDATE orders
       SET status = $2::varchar,
           cancelled_at = CASE WHEN $2 = 'cancelled' THEN NOW() ELSE cancelled_at END,
           stock_reserved = CASE WHEN $2 = 'cancelled' THEN FALSE ELSE stock_reserved END
       WHERE id = $1`,
      [orderId, status]
    );

    await client.query(
      `INSERT INTO order_status_history
         (order_id, from_status, to_status, changed_by_admin_id, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [orderId, currentStatus, status, adminId, reason ?? null]
    );

    await logAdminAction(client, {
      adminId,
      action: status === 'cancelled' ? 'order.cancel' : 'order.status_update',
      entityType: 'order',
      entityId: orderId,
      details: {
        orderReference: order.order_reference,
        fromStatus: currentStatus,
        toStatus: status,
        reason: reason ?? null,
      },
      ipAddress,
    });

    await client.query('COMMIT');
    return getAdminOrderById(orderId);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
