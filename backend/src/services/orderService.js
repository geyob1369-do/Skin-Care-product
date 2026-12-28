import crypto from 'node:crypto';
import { pool } from '../config/database.js';
import { config } from '../config/env.js';
import { createHttpError } from '../utils/httpError.js';
import {
  centsToDecimalString,
  centsToNumber,
  decimalToCents,
} from '../utils/money.js';

// New orders wait for payment. Stock is validated and reserved (deducted)
// atomically at checkout, so payment confirmation must not deduct it again.
// Cancellation restores reserved stock exactly once.
const NEW_ORDER_STATUS = 'pending';
const CANCELLABLE_ORDER_STATUSES = ['pending', 'pending_payment'];
const ACTIVE_OR_PAID_PAYMENT_STATUSES = ['pending', 'submitted', 'under_review', 'paid'];
const MAX_REFERENCE_ATTEMPTS = 5;

const ORDER_COLUMNS = `
  id,
  order_reference,
  status,
  subtotal::text AS subtotal,
  delivery_fee::text AS delivery_fee,
  total_amount::text AS total_amount,
  delivery_recipient_name,
  delivery_phone,
  delivery_region,
  delivery_city,
  delivery_subcity,
  delivery_woreda,
  delivery_address,
  delivery_instructions,
  stock_reserved,
  cancelled_at,
  created_at,
  updated_at
`;

function generateOrderReference() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  const random = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `LS-${year}${month}${day}-${random}`;
}

function formatLatestPayment(row) {
  if (!row.latest_payment_id) return null;
  return {
    id: row.latest_payment_id,
    paymentMethod: row.latest_payment_method,
    status: row.latest_payment_status,
    amount: centsToNumber(decimalToCents(row.latest_payment_amount)),
    currency: row.latest_payment_currency || 'ETB',
    transactionReference: row.latest_payment_reference ?? null,
    provider: row.latest_payment_provider ?? null,
    simulated: row.latest_payment_provider === 'simulated',
    bankName: row.latest_payment_bank_name ?? null,
    createdAt: row.latest_payment_created_at,
    verifiedAt: row.latest_payment_verified_at ?? null,
  };
}

function formatOrderSummary(row) {
  return {
    id: row.id,
    orderReference: row.order_reference,
    status: row.status,
    currency: 'ETB',
    subtotal: centsToNumber(decimalToCents(row.subtotal)),
    deliveryFee: centsToNumber(decimalToCents(row.delivery_fee)),
    total: centsToNumber(decimalToCents(row.total_amount)),
    createdAt: row.created_at,
    payment: formatLatestPayment(row),
  };
}

function formatCustomerPayment(row) {
  return {
    id: row.id,
    orderId: row.order_id,
    paymentMethod: row.payment_method,
    status: row.status,
    amount: centsToNumber(decimalToCents(row.amount)),
    currency: row.currency,
    transactionReference: row.transaction_reference ?? null,
    provider: row.provider ?? null,
    providerReference: row.provider_reference ?? null,
    providerMode: row.provider_mode ?? null,
    providerPaymentMethod: row.provider_payment_method ?? null,
    providerStatus: row.provider_status ?? null,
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

function formatOrderItem(row) {
  return {
    id: row.id,
    productId: row.product_id,
    productName: row.product_name,
    unitPrice: centsToNumber(decimalToCents(row.unit_price)),
    quantity: row.quantity,
    lineSubtotal: centsToNumber(decimalToCents(row.line_subtotal)),
  };
}

function formatOrderDetail(
  orderRow,
  itemRows,
  { payments = [], statusHistory = [], canPay = null, canCancel = null } = {}
) {
  const isUnpaidStatus = ['pending', 'pending_payment'].includes(orderRow.status);
  const blockingPayment = payments.some((payment) =>
    ['pending', 'submitted', 'under_review', 'paid'].includes(payment.status)
  );
  return {
    ...formatOrderSummary(orderRow),
    payment: payments[0] ?? null,
    updatedAt: orderRow.updated_at,
    cancelledAt: orderRow.cancelled_at ?? null,
    delivery: {
      recipientName: orderRow.delivery_recipient_name,
      phone: orderRow.delivery_phone,
      region: orderRow.delivery_region ?? null,
      city: orderRow.delivery_city ?? null,
      subcity: orderRow.delivery_subcity ?? null,
      woreda: orderRow.delivery_woreda ?? null,
      address: orderRow.delivery_address,
      instructions: orderRow.delivery_instructions,
    },
    items: itemRows.map(formatOrderItem),
    payments,
    statusHistory,
    canPay: canPay === null ? isUnpaidStatus && !blockingPayment : canPay,
    canCancel: canCancel === null ? isUnpaidStatus && !blockingPayment : canCancel,
  };
}

async function createOrderInTransaction(client, customerId, delivery) {
  // Lock the customer's cart row so two checkout requests for the same
  // customer cannot both create an order from the same cart.
  const cartResult = await client.query(
    'SELECT id FROM carts WHERE customer_id = $1 FOR UPDATE',
    [customerId]
  );
  if (cartResult.rows.length === 0) {
    throw createHttpError(400, 'Cart is empty.');
  }
  const cartId = cartResult.rows[0].id;

  // Prices, names and stock come from PostgreSQL, never from the client.
  // Product rows are locked in id order to avoid deadlocks.
  const itemsResult = await client.query(
    `SELECT
       ci.quantity,
       p.id AS product_id,
       p.name AS product_name,
       p.price::text AS unit_price,
       p.stock_quantity,
       p.is_available
     FROM cart_items ci
     JOIN products p ON p.id = ci.product_id
     WHERE ci.cart_id = $1
     ORDER BY p.id ASC
     FOR UPDATE OF p`,
    [cartId]
  );
  if (itemsResult.rows.length === 0) {
    throw createHttpError(400, 'Cart is empty.');
  }

  const lines = [];
  let subtotalCents = 0;

  for (const row of itemsResult.rows) {
    if (!row.is_available) {
      throw createHttpError(409, `Product "${row.product_name}" is not available.`);
    }
    if (row.quantity > row.stock_quantity) {
      throw createHttpError(
        409,
        `Insufficient stock for "${row.product_name}". ${row.stock_quantity} available.`
      );
    }

    const unitPriceCents = decimalToCents(row.unit_price);
    const lineCents = unitPriceCents * row.quantity;
    subtotalCents += lineCents;

    lines.push({
      productId: row.product_id,
      productName: row.product_name,
      unitPrice: centsToDecimalString(unitPriceCents),
      quantity: row.quantity,
      lineSubtotal: centsToDecimalString(lineCents),
    });
  }

  // Reserve inventory safely. The WHERE guard prevents negative stock even if
  // another transaction changed the row. Any later failure rolls back all
  // deductions above.
  for (const line of lines) {
    const update = await client.query(
      `UPDATE products
       SET stock_quantity = stock_quantity - $1
       WHERE id = $2 AND stock_quantity >= $1 AND is_available = TRUE`,
      [line.quantity, line.productId]
    );
    if (update.rowCount !== 1) {
      throw createHttpError(
        409,
        `Insufficient stock for "${line.productName}".`
      );
    }
  }

  const deliveryFeeCents = decimalToCents(config.deliveryFee);
  const totalCents = subtotalCents + deliveryFeeCents;
  const orderReference = generateOrderReference();

  const orderResult = await client.query(
    `INSERT INTO orders (
       customer_id,
       order_reference,
       status,
       subtotal,
       delivery_fee,
       total_amount,
       delivery_recipient_name,
       delivery_phone,
       delivery_region,
       delivery_city,
       delivery_subcity,
       delivery_woreda,
       delivery_address,
       delivery_instructions,
       stock_reserved
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, TRUE)
     RETURNING ${ORDER_COLUMNS}`,
    [
      customerId,
      orderReference,
      NEW_ORDER_STATUS,
      centsToDecimalString(subtotalCents),
      centsToDecimalString(deliveryFeeCents),
      centsToDecimalString(totalCents),
      delivery.recipientName,
      delivery.phone,
      delivery.region,
      delivery.city,
      delivery.subcity,
      delivery.woreda,
      delivery.address,
      delivery.instructions,
    ]
  );
  const orderRow = orderResult.rows[0];

  const itemRows = [];
  for (const line of lines) {
    const itemResult = await client.query(
      `INSERT INTO order_items (
         order_id, product_id, product_name, unit_price, quantity, line_subtotal
       )
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING
         id,
         product_id,
         product_name,
         unit_price::text AS unit_price,
         quantity,
         line_subtotal::text AS line_subtotal`,
      [
        orderRow.id,
        line.productId,
        line.productName,
        line.unitPrice,
        line.quantity,
        line.lineSubtotal,
      ]
    );
    itemRows.push(itemResult.rows[0]);
  }

  // Record the starting status for the order status history.
  await client.query(
    `INSERT INTO order_status_history
       (order_id, from_status, to_status, changed_by_admin_id, reason)
     VALUES ($1, NULL, $2, NULL, $3)`,
    [orderRow.id, NEW_ORDER_STATUS, 'Order created at checkout.']
  );

  // Clear the cart only inside this transaction, after order creation succeeds.
  await client.query('DELETE FROM cart_items WHERE cart_id = $1', [cartId]);
  await client.query('UPDATE carts SET updated_at = NOW() WHERE id = $1', [cartId]);

  return formatOrderDetail(orderRow, itemRows, {
    payments: [],
    statusHistory: [],
    canPay: true,
    canCancel: true,
  });
}

export async function createOrder(customerId, delivery) {
  for (let attempt = 1; ; attempt += 1) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const order = await createOrderInTransaction(client, customerId, delivery);
      await client.query('COMMIT');
      return { order };
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      const referenceCollision =
        err?.code === '23505' && err?.constraint === 'orders_order_reference_unique';
      if (referenceCollision && attempt < MAX_REFERENCE_ATTEMPTS) {
        continue;
      }
      throw err;
    } finally {
      client.release();
    }
  }
}

export async function listOrders(customerId, { page, limit }) {
  const countResult = await pool.query(
    'SELECT COUNT(*)::int AS total FROM orders WHERE customer_id = $1',
    [customerId]
  );
  const total = countResult.rows[0].total;

  const result = await pool.query(
    `SELECT
       o.id,
       o.order_reference,
       o.status,
       o.subtotal::text AS subtotal,
       o.delivery_fee::text AS delivery_fee,
       o.total_amount::text AS total_amount,
       o.created_at,
       lp.id AS latest_payment_id,
       lp.payment_method AS latest_payment_method,
       lp.status AS latest_payment_status,
       lp.amount::text AS latest_payment_amount,
       lp.currency AS latest_payment_currency,
       lp.transaction_reference AS latest_payment_reference,
       lp.provider AS latest_payment_provider,
       lp.bank_name AS latest_payment_bank_name,
       lp.created_at AS latest_payment_created_at,
       lp.verified_at AS latest_payment_verified_at
     FROM orders o
     LEFT JOIN LATERAL (
       SELECT p.id, p.payment_method, p.status, p.amount, p.currency,
              p.transaction_reference, p.provider, p.bank_name, p.created_at, p.verified_at
       FROM payments p
       WHERE p.order_id = o.id
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT 1
     ) lp ON TRUE
     WHERE o.customer_id = $1
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT $2 OFFSET $3`,
    [customerId, limit, (page - 1) * limit]
  );

  return {
    orders: result.rows.map(formatOrderSummary),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function findOrderById(customerId, orderId) {
  const orderResult = await pool.query(
    `SELECT ${ORDER_COLUMNS}
     FROM orders
     WHERE id = $1 AND customer_id = $2`,
    [orderId, customerId]
  );
  if (orderResult.rows.length === 0) {
    return null;
  }

  const itemsResult = await pool.query(
    `SELECT
       id,
       product_id,
       product_name,
       unit_price::text AS unit_price,
       quantity,
       line_subtotal::text AS line_subtotal
     FROM order_items
     WHERE order_id = $1
     ORDER BY id ASC`,
    [orderId]
  );

  const paymentsResult = await pool.query(
    `SELECT
       id,
       order_id,
       payment_method,
       status,
       amount::text AS amount,
       currency,
       transaction_reference,
       provider,
       provider_reference,
       provider_mode,
       provider_payment_method,
       provider_status,
       bank_name,
       (receipt_storage_key IS NOT NULL) AS has_receipt,
       receipt_uploaded_at,
       status_message,
       rejection_reason,
       created_at,
       updated_at,
       verified_at
     FROM payments
     WHERE order_id = $1
     ORDER BY created_at DESC, id DESC`,
    [orderId]
  );
  const payments = paymentsResult.rows.map(formatCustomerPayment);

  const historyResult = await pool.query(
    `SELECT h.id, h.from_status, h.to_status, h.reason, h.created_at,
            h.changed_by_admin_id, a.full_name AS admin_full_name
     FROM order_status_history h
     LEFT JOIN admins a ON a.id = h.changed_by_admin_id
     WHERE h.order_id = $1
     ORDER BY h.created_at ASC, h.id ASC`,
    [orderId]
  );
  const statusHistory = historyResult.rows.map((row) => ({
    id: row.id,
    fromStatus: row.from_status ?? null,
    toStatus: row.to_status,
    reason: row.reason ?? null,
    createdAt: row.created_at,
    changedBy: row.changed_by_admin_id
      ? { id: row.changed_by_admin_id, fullName: row.admin_full_name, role: 'admin' }
      : null,
  }));

  return formatOrderDetail(orderResult.rows[0], itemsResult.rows, {
    payments,
    statusHistory,
  });
}

export async function cancelOrder(customerId, orderId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Ownership is part of the query, so another customer's order is 404.
    const orderResult = await client.query(
      `SELECT id, status, stock_reserved
       FROM orders
       WHERE id = $1 AND customer_id = $2
       FOR UPDATE`,
      [orderId, customerId]
    );
    if (orderResult.rows.length === 0) {
      throw createHttpError(404, 'Order not found.');
    }
    const order = orderResult.rows[0];

    if (order.status === 'cancelled') {
      throw createHttpError(409, 'Order is already cancelled.');
    }
    if (!CANCELLABLE_ORDER_STATUSES.includes(order.status)) {
      throw createHttpError(409, 'Order cannot be cancelled in its current status.');
    }

    // An order with an active or paid payment needs administrative handling.
    const paymentResult = await client.query(
      `SELECT id, status
       FROM payments
       WHERE order_id = $1 AND status = ANY($2::text[])
       LIMIT 1`,
      [orderId, ACTIVE_OR_PAID_PAYMENT_STATUSES]
    );
    if (paymentResult.rows.length > 0) {
      throw createHttpError(
        409,
        'Order has an active or completed payment and cannot be cancelled.'
      );
    }

    // Return reserved stock once. Products are locked/updated in id order.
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

    await client.query(
      `UPDATE orders
       SET status = 'cancelled',
           cancelled_at = NOW(),
           stock_reserved = FALSE
       WHERE id = $1`,
      [orderId]
    );

    await client.query(
      `INSERT INTO order_status_history
         (order_id, from_status, to_status, changed_by_admin_id, reason)
       VALUES ($1, $2, 'cancelled', NULL, $3)`,
      [orderId, order.status, 'Cancelled by customer.']
    );

    await client.query('COMMIT');
    const orderDetail = await findOrderById(customerId, orderId);
    return { order: orderDetail };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
