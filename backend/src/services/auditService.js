// Append-only administrative audit logging. Pass a transaction client when the
// action must be recorded atomically with the database change, or the pool for
// standalone events such as viewing a receipt.

export async function logAdminAction(
  executor,
  { adminId, action, entityType, entityId = null, details = null, ipAddress = null }
) {
  await executor.query(
    `INSERT INTO admin_audit_logs
       (admin_id, action, entity_type, entity_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      adminId,
      action,
      entityType,
      entityId,
      details === null || details === undefined ? null : JSON.stringify(details),
      ipAddress ? String(ipAddress).slice(0, 64) : null,
    ]
  );
}
