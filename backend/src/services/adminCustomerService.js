import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { centsToNumber, decimalToCents } from '../utils/money.js';

// Seller-side customer directory. Customer passwords and other private fields
// are never selected or returned.

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function money(value) {
  return centsToNumber(decimalToCents(value));
}

function formatCustomerSummary(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    orderCount: row.order_count,
    totalSpent: money(row.total_spent),
  };
}

export async function listAdminCustomers({ page, limit, search }) {
  const params = [];
  let whereClause = '';
  if (search) {
    params.push(`%${escapeLike(search)}%`);
    const name = params.length;
    params.push(`%${escapeLike(search)}%`);
    const email = params.length;
    params.push(`%${escapeLike(search)}%`);
    const phone = params.length;
    whereClause = `WHERE (
      c.full_name ILIKE $${name} ESCAPE '\\'
      OR c.email ILIKE $${email} ESCAPE '\\'
      OR COALESCE(c.phone, '') ILIKE $${phone} ESCAPE '\\'
    )`;
  }

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total FROM customers c ${whereClause}`,
    params
  );
  const total = countResult.rows[0].total;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;
  const result = await pool.query(
    `SELECT
       c.id,
       c.full_name,
       c.email,
       c.phone,
       c.created_at,
       c.updated_at,
       (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = c.id) AS order_count,
       (
         SELECT COALESCE(SUM(o.total_amount), 0)::text
         FROM orders o
         WHERE o.customer_id = c.id AND o.status <> 'cancelled'
       ) AS total_spent
     FROM customers c
     ${whereClause}
     ORDER BY c.created_at DESC, c.id DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...params, limit, (page - 1) * limit]
  );

  return {
    customers: result.rows.map(formatCustomerSummary),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getAdminCustomerById(id) {
  const customerResult = await pool.query(
    `SELECT
       c.id,
       c.full_name,
       c.email,
       c.phone,
       c.created_at,
       c.updated_at,
       (SELECT COUNT(*)::int FROM orders o WHERE o.customer_id = c.id) AS order_count,
       (
         SELECT COALESCE(SUM(o.total_amount), 0)::text
         FROM orders o
         WHERE o.customer_id = c.id AND o.status <> 'cancelled'
       ) AS total_spent
     FROM customers c
     WHERE c.id = $1`,
    [id]
  );
  if (customerResult.rows.length === 0) {
    return null;
  }

  const addressesResult = await pool.query(
    `SELECT id, label, recipient_name, phone, region, city, subcity, woreda,
            address, instructions, is_default, created_at, updated_at
     FROM customer_addresses
     WHERE customer_id = $1
     ORDER BY is_default DESC, id DESC`,
    [id]
  );

  const ordersResult = await pool.query(
    `SELECT
       o.id,
       o.order_reference,
       o.status,
       o.total_amount::text AS total_amount,
       o.created_at,
       lp.id AS payment_id,
       lp.payment_method,
       lp.status AS payment_status,
       lp.provider
     FROM orders o
     LEFT JOIN LATERAL (
       SELECT p.id, p.payment_method, p.status, p.provider
       FROM payments p
       WHERE p.order_id = o.id
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT 1
     ) lp ON TRUE
     WHERE o.customer_id = $1
     ORDER BY o.created_at DESC, o.id DESC`,
    [id]
  );

  return {
    customer: formatCustomerSummary(customerResult.rows[0]),
    addresses: addressesResult.rows.map((row) => ({
      id: row.id,
      label: row.label ?? null,
      recipientName: row.recipient_name,
      phone: row.phone,
      region: row.region,
      city: row.city,
      subcity: row.subcity,
      woreda: row.woreda,
      address: row.address,
      instructions: row.instructions ?? null,
      isDefault: Boolean(row.is_default),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    orders: ordersResult.rows.map((row) => ({
      id: row.id,
      orderReference: row.order_reference,
      status: row.status,
      total: money(row.total_amount),
      currency: 'ETB',
      createdAt: row.created_at,
      payment: row.payment_id
        ? {
            id: row.payment_id,
            paymentMethod: row.payment_method,
            status: row.payment_status,
            provider: row.provider ?? null,
          }
        : null,
    })),
  };
}

export async function getAdminCustomerOrders(id) {
  const customer = await pool.query('SELECT id FROM customers WHERE id = $1', [id]);
  if (customer.rows.length === 0) {
    throw createHttpError(404, 'Customer not found.');
  }
  const result = await getAdminCustomerById(id);
  return {
    customer: result.customer,
    orders: result.orders,
  };
}
