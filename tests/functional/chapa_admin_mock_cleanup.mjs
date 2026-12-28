// Removes the order and Chapa payment created by chapa_admin_mock_seed.mjs.
// Reads test-evidence/chapa-ui-context.json (MOCK Chapa run only).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
await import(pathToFileURL(path.join(ROOT, 'backend', 'src', 'config', 'env.js')).href);
const dbModule = await import(pathToFileURL(path.join(ROOT, 'backend', 'src', 'config', 'database.js')).href);
const pool = dbModule.pool || dbModule.default;

const contextFile = path.join(ROOT, 'test-evidence', 'chapa-ui-context.json');
if (!fs.existsSync(contextFile)) {
  console.log('No chapa-ui-context.json found; nothing to clean.');
  process.exit(0);
}
const ctx = JSON.parse(fs.readFileSync(contextFile, 'utf8'));
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const order = (await client.query('SELECT id, order_reference, stock_reserved FROM orders WHERE id = $1', [ctx.orderId])).rows[0];
  if (!order || order.order_reference !== ctx.orderReference) {
    console.log('Seeded order not found (already removed?).');
    await client.query('ROLLBACK');
  } else {
    const items = (await client.query('SELECT product_id, quantity FROM order_items WHERE order_id = $1', [ctx.orderId])).rows;
    const payments = (await client.query("SELECT id FROM payments WHERE order_id = $1 AND provider = 'chapa'", [ctx.orderId])).rows.map((r) => r.id);
    for (const paymentId of payments) {
      await client.query('DELETE FROM admin_audit_logs WHERE entity_type = $1 AND entity_id = $2', ['payment', paymentId]);
      await client.query('DELETE FROM payment_webhook_events WHERE payment_id = $1', [paymentId]);
    }
    await client.query('DELETE FROM payments WHERE order_id = $1', [ctx.orderId]);
    await client.query('DELETE FROM order_status_history WHERE order_id = $1', [ctx.orderId]);
    await client.query('DELETE FROM order_items WHERE order_id = $1', [ctx.orderId]);
    await client.query('DELETE FROM orders WHERE id = $1', [ctx.orderId]);
    if (order.stock_reserved) {
      for (const item of items) {
        await client.query('UPDATE products SET stock_quantity = stock_quantity + $1 WHERE id = $2', [item.quantity, item.product_id]);
      }
    }
    await client.query('DELETE FROM admin_audit_logs WHERE entity_type = $1 AND entity_id = $2', ['order', ctx.orderId]);
    await client.query('COMMIT');
    console.log(`Removed mock Chapa order #${ctx.orderId}, payments ${payments.join(', ') || '(none)'}, restored stock for ${items.length} item(s).`);
  }
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Cleanup failed:', err.message);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
