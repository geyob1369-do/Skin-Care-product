import { pool } from '../config/database.js';
import { centsToNumber, decimalToCents } from '../utils/money.js';

// Dashboard aggregates use SQL queries with counts and LIMIT clauses. No full
// table is loaded into Node.js. Verified revenue includes only orders that are
// paid and have a paid payment with a verification timestamp.
export async function getAdminDashboardSummary() {
  const countsResult = await pool.query(`
    SELECT
      (SELECT COUNT(*)::int FROM products) AS total_products,
      (SELECT COUNT(*)::int FROM products WHERE is_available = TRUE) AS active_products,
      (SELECT COUNT(*)::int FROM customers) AS total_customers,
      (SELECT COUNT(*)::int FROM orders) AS total_orders,
      (SELECT COUNT(*)::int FROM orders WHERE status IN ('pending', 'pending_payment')) AS orders_pending_payment,
      (SELECT COUNT(*)::int FROM orders WHERE status = 'pending') AS orders_pending,
      (SELECT COUNT(*)::int FROM orders WHERE status = 'confirmed') AS orders_confirmed,
      (SELECT COUNT(*)::int FROM orders WHERE status = 'processing') AS orders_processing,
      (SELECT COUNT(*)::int FROM orders WHERE status = 'ready_for_delivery') AS orders_ready_for_delivery,
      (SELECT COUNT(*)::int FROM orders WHERE status = 'shipped') AS orders_shipped,
      (SELECT COUNT(*)::int FROM orders WHERE status = 'out_for_delivery') AS orders_out_for_delivery,
      (SELECT COUNT(*)::int FROM orders WHERE status = 'delivered') AS orders_delivered,
      (SELECT COUNT(*)::int FROM orders WHERE status = 'cancelled') AS orders_cancelled,
      (SELECT COUNT(*)::int FROM payments WHERE status = 'pending') AS pending_payments,
      (
        SELECT COUNT(*)::int
        FROM payments
        WHERE payment_method = 'bank_transfer'
          AND status IN ('submitted', 'under_review')
      ) AS payments_awaiting_review,
      (
        SELECT COUNT(*)::int
        FROM payment_reconciliation_issues
        WHERE status = 'open'
      ) AS open_reconciliation_issues,
      (
        SELECT COUNT(*)::int
        FROM orders o
        WHERE o.status IN ('paid', 'confirmed', 'processing', 'ready_for_delivery', 'shipped', 'out_for_delivery', 'delivered')
          AND EXISTS (
            SELECT 1 FROM payments p
            WHERE p.order_id = o.id
              AND p.status = 'paid'
              AND p.verified_at IS NOT NULL
          )
      ) AS verified_paid_orders,
      (
        SELECT COALESCE(SUM(o.total_amount), 0)::text
        FROM orders o
        WHERE o.status IN ('paid', 'confirmed', 'processing', 'ready_for_delivery', 'shipped', 'out_for_delivery', 'delivered')
          AND EXISTS (
            SELECT 1 FROM payments p
            WHERE p.order_id = o.id
              AND p.status = 'paid'
              AND p.verified_at IS NOT NULL
          )
      ) AS verified_revenue
  `);

  const counts = countsResult.rows[0];

  const recentOrdersResult = await pool.query(
    `SELECT
       o.id,
       o.order_reference,
       o.status,
       o.total_amount::text AS total_amount,
       o.created_at,
       o.updated_at,
       c.id AS customer_id,
       c.full_name AS customer_name,
       c.email AS customer_email,
       c.phone AS customer_phone,
       (SELECT COALESCE(SUM(oi.quantity), 0)::int FROM order_items oi WHERE oi.order_id = o.id) AS item_count,
       lp.payment_method AS latest_payment_method,
       lp.status AS latest_payment_status
     FROM orders o
     JOIN customers c ON c.id = o.customer_id
     LEFT JOIN LATERAL (
       SELECT p.payment_method, p.status
       FROM payments p
       WHERE p.order_id = o.id
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT 1
     ) lp ON TRUE
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT 10`
  );

  const recentPaymentsResult = await pool.query(
    `SELECT
       p.id,
       p.order_id,
       p.customer_id,
       p.payment_method,
       p.status,
       p.amount::text AS amount,
       p.currency,
       p.transaction_reference,
       p.created_at,
       p.updated_at,
       p.verified_at,
       c.full_name AS customer_name,
       c.email AS customer_email
     FROM payments p
     JOIN customers c ON c.id = p.customer_id
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT 10`
  );

  return {
    summary: {
      totalProducts: counts.total_products,
      activeProducts: counts.active_products,
      totalCustomers: counts.total_customers,
      totalOrders: counts.total_orders,
      ordersPendingPayment: counts.orders_pending_payment,
      ordersPending: counts.orders_pending,
      ordersConfirmed: counts.orders_confirmed,
      ordersProcessing: counts.orders_processing,
      ordersReadyForDelivery: counts.orders_ready_for_delivery,
      ordersShipped: counts.orders_shipped,
      ordersOutForDelivery: counts.orders_out_for_delivery,
      ordersDelivered: counts.orders_delivered,
      ordersCancelled: counts.orders_cancelled,
      pendingPayments: counts.pending_payments,
      paymentsAwaitingReview: counts.payments_awaiting_review,
      openReconciliationIssues: counts.open_reconciliation_issues,
      verifiedPaidOrders: counts.verified_paid_orders,
      verifiedRevenue: centsToNumber(decimalToCents(counts.verified_revenue)),
      currency: 'ETB',
    },
    recentOrders: recentOrdersResult.rows.map((row) => ({
      id: row.id,
      orderReference: row.order_reference,
      status: row.status,
      total: centsToNumber(decimalToCents(row.total_amount)),
      currency: 'ETB',
      itemCount: row.item_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      payment: row.latest_payment_status
        ? {
            paymentMethod: row.latest_payment_method,
            status: row.latest_payment_status,
          }
        : null,
      customer: {
        id: row.customer_id,
        fullName: row.customer_name,
        email: row.customer_email,
        phone: row.customer_phone ?? null,
      },
    })),
    recentPaymentActivity: recentPaymentsResult.rows.map((row) => ({
      id: row.id,
      orderId: row.order_id,
      customerId: row.customer_id,
      paymentMethod: row.payment_method,
      status: row.status,
      amount: centsToNumber(decimalToCents(row.amount)),
      currency: row.currency,
      transactionReference: row.transaction_reference ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      verifiedAt: row.verified_at ?? null,
      customer: {
        id: row.customer_id,
        fullName: row.customer_name,
        email: row.customer_email,
      },
    })),
  };
}
