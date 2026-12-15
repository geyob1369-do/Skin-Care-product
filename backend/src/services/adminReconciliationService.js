import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { centsToNumber, decimalToCents } from '../utils/money.js';
import { logAdminAction } from './auditService.js';

function formatIssue(row) {
  return {
    id: row.id,
    paymentId: row.payment_id,
    orderId: row.order_id,
    issueType: row.issue_type,
    details: row.details ?? null,
    status: row.status,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at ?? null,
    resolutionNote: row.resolution_note ?? null,
    resolvedBy: row.resolved_by_admin_id
      ? {
          id: row.resolved_by_admin_id,
          fullName: row.resolved_by_name,
          email: row.resolved_by_email,
        }
      : null,
    payment: {
      id: row.payment_id,
      method: row.payment_method,
      status: row.payment_status,
      amount: centsToNumber(decimalToCents(row.payment_amount)),
      currency: row.payment_currency,
      transactionReference: row.transaction_reference ?? null,
      gatewayTransactionId: row.gateway_transaction_id ?? null,
      provider: row.provider ?? null,
      hasReceipt: Boolean(row.payment_has_receipt),
      verifiedAt: row.payment_verified_at ?? null,
    },
    order: {
      id: row.order_id,
      status: row.order_status,
      subtotal: centsToNumber(decimalToCents(row.order_subtotal)),
      deliveryFee: centsToNumber(decimalToCents(row.order_delivery_fee)),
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

const ISSUE_SELECT = `
  SELECT
    ri.id,
    ri.payment_id,
    ri.order_id,
    ri.issue_type,
    ri.details,
    ri.status,
    ri.created_at,
    ri.resolved_at,
    ri.resolution_note,
    ri.resolved_by_admin_id,
    a.full_name AS resolved_by_name,
    a.email AS resolved_by_email,
    p.payment_method,
    p.status AS payment_status,
    p.amount::text AS payment_amount,
    p.currency AS payment_currency,
    p.transaction_reference,
    p.gateway_transaction_id,
    p.provider,
    (p.receipt_storage_key IS NOT NULL) AS payment_has_receipt,
    p.verified_at AS payment_verified_at,
    o.status AS order_status,
    o.subtotal::text AS order_subtotal,
    o.delivery_fee::text AS order_delivery_fee,
    o.total_amount::text AS order_total,
    o.created_at AS order_created_at,
    o.customer_id,
    c.full_name AS customer_name,
    c.email AS customer_email
  FROM payment_reconciliation_issues ri
  JOIN payments p ON p.id = ri.payment_id
  JOIN orders o ON o.id = ri.order_id
  JOIN customers c ON c.id = o.customer_id
  LEFT JOIN admins a ON a.id = ri.resolved_by_admin_id
`;

export async function listReconciliationIssues({ page, limit, status }) {
  const conditions = [];
  const params = [];

  if (status) {
    params.push(status);
    conditions.push(`ri.status = $${params.length}`);
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM payment_reconciliation_issues ri
     ${whereClause}`,
    params
  );
  const total = countResult.rows[0].total;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;
  const result = await pool.query(
    `${ISSUE_SELECT}
     ${whereClause}
     ORDER BY ri.created_at DESC, ri.id DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...params, limit, (page - 1) * limit]
  );

  return {
    issues: result.rows.map(formatIssue),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getReconciliationIssueById(id) {
  const result = await pool.query(
    `${ISSUE_SELECT}
     WHERE ri.id = $1`,
    [id]
  );
  return result.rows.length === 0 ? null : formatIssue(result.rows[0]);
}

export async function resolveReconciliationIssue(
  id,
  resolutionNote,
  adminId,
  { ipAddress = null } = {}
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const issueResult = await client.query(
      `SELECT id, payment_id, order_id, issue_type, status
       FROM payment_reconciliation_issues
       WHERE id = $1
       FOR UPDATE`,
      [id]
    );
    if (issueResult.rows.length === 0) {
      throw createHttpError(404, 'Reconciliation issue not found.');
    }
    const issue = issueResult.rows[0];
    if (issue.status !== 'open') {
      throw createHttpError(409, 'Reconciliation issue is already resolved.');
    }

    // Resolving an issue only records the administrative decision. It never
    // changes the payment or order status automatically.
    await client.query(
      `UPDATE payment_reconciliation_issues
       SET status = 'resolved',
           resolved_at = NOW(),
           resolved_by_admin_id = $2,
           resolution_note = $3
       WHERE id = $1`,
      [id, adminId, resolutionNote]
    );

    await logAdminAction(client, {
      adminId,
      action: 'reconciliation.resolve',
      entityType: 'reconciliation_issue',
      entityId: id,
      details: {
        paymentId: issue.payment_id,
        orderId: issue.order_id,
        issueType: issue.issue_type,
        resolutionNote,
      },
      ipAddress,
    });

    await client.query('COMMIT');
    const resolved = await getReconciliationIssueById(id);
    return { issue: resolved };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
