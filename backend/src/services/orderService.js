import { pool } from '../config/database.js';
import { config } from '../config/env.js';
import { createHttpError } from '../utils/httpError.js';
import {
  centsToDecimalString,
  centsToNumber,
  decimalToCents,
} from '../utils/money.js';

// New orders wait for payment. Stock is checked here but NOT decremented.
// When payment is confirmed (Task 6C), stock must be revalidated and deducted
// in one transaction. Until then, two unpaid orders can both pass the stock
// check, so this design does not fully prevent overselling before payment.
const NEW_ORDER_STATUS = 'pending_payment';

const ORDER_COLUMNS = `
  id,
  status,
  subtotal::text AS subtotal,
  delivery_fee::text AS delivery_fee,
  total_amount::text AS total_amount,
  delivery_recipient_name,
  delivery_phone,
  delivery_address,
  delivery_instructions,
  created_at,
  updated_at
`;

function formatOrderSummary(row) {
  return {
    id: row.id,
    status: row.status,
    subtotal: centsToNumber(decimalToCents(row.subtotal)),
    deliveryFee: centsToNumber(decimalToCents(row.delivery_fee)),
    total: centsToNumber(decimalToCents(row.total_amount)),
    createdAt: row.created_at,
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

function formatOrderDetail(orderRow, itemRows) {
  return {
    ...formatOrderSummary(orderRow),
    updatedAt: orderRow.updated_at,
    delivery: {
      recipientName: orderRow.delivery_recipient_name,
      phone: orderRow.delivery_phone,
      address: orderRow.delivery_address,
      instructions: orderRow.delivery_instructions,
    },
    items: itemRows.map(formatOrderItem),
  };
}

export async function createOrder(customerId, delivery) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the customer's cart row for this transaction.
    const cartResult = await client.query(
      'SELECT id FROM carts WHERE customer_id = $1 FOR UPDATE',
      [customerId]
    );
    if (cartResult.rows.length === 0) {
      throw createHttpError(400, 'Cart is empty.');
    }
    const cartId = cartResult.rows[0].id;

    // Prices, names and stock come from PostgreSQL, never from the client.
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
       ORDER BY ci.id ASC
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

    const deliveryFeeCents = decimalToCents(config.deliveryFee);
    const totalCents = subtotalCents + deliveryFeeCents;

    const orderResult = await client.query(
      `INSERT INTO orders (
         customer_id,
         status,
         subtotal,
         delivery_fee,
         total_amount,
         delivery_recipient_name,
         delivery_phone,
         delivery_address,
         delivery_instructions
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING ${ORDER_COLUMNS}`,
      [
        customerId,
        NEW_ORDER_STATUS,
        centsToDecimalString(subtotalCents),
        centsToDecimalString(deliveryFeeCents),
        centsToDecimalString(totalCents),
        delivery.recipientName,
        delivery.phone,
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

    // Clear the cart only inside this transaction. Stock is not decremented.
    await client.query('DELETE FROM cart_items WHERE cart_id = $1', [cartId]);
    await client.query('UPDATE carts SET updated_at = NOW() WHERE id = $1', [cartId]);

    await client.query('COMMIT');
    return { order: formatOrderDetail(orderRow, itemRows) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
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
       id,
       status,
       subtotal::text AS subtotal,
       delivery_fee::text AS delivery_fee,
       total_amount::text AS total_amount,
       created_at
     FROM orders
     WHERE customer_id = $1
     ORDER BY created_at DESC, id DESC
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

  return formatOrderDetail(orderResult.rows[0], itemsResult.rows);
}
