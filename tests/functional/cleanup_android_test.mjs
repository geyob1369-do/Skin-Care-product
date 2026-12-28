// Removes Android functional-test data (customers ft.android.*@example.test,
// products/categories "FT Mobile *") and any related orders, payments, receipts
// and audit logs. Run from the backend folder so the backend .env is loaded:
//   node ../tests/functional/cleanup_android_test.mjs
import { pool } from '../../backend/src/config/database.js';
import { removeReceiptFile } from '../../backend/src/services/receiptStorage.js';

function log(message) {
  console.log(message);
}

async function main() {
  const client = await pool.connect();
  const removedReceipts = [];
  try {
    await client.query('BEGIN');

    const customers = await client.query(
      `SELECT id, email FROM customers WHERE email LIKE 'ft.android.%@example.test'`
    );
    const customerIds = customers.rows.map((row) => row.id);
    const customerEmails = customers.rows.map((row) => row.email);

    let orderIds = [];
    let paymentIds = [];
    if (customerIds.length > 0) {
      const orders = await client.query(`SELECT id FROM orders WHERE customer_id = ANY($1::int[])`, [customerIds]);
      orderIds = orders.rows.map((row) => row.id);
    }
    if (orderIds.length > 0 || customerIds.length > 0) {
      const payments = await client.query(
        `SELECT id, receipt_storage_key FROM payments
         WHERE order_id = ANY($1::int[]) OR customer_id = ANY($2::int[])`,
        [orderIds, customerIds]
      );
      paymentIds = payments.rows.map((row) => row.id);
      for (const row of payments.rows) {
        if (row.receipt_storage_key) removedReceipts.push(row.receipt_storage_key);
      }
    }

    if (paymentIds.length > 0) {
      await client.query(`DELETE FROM payment_reconciliation_issues WHERE payment_id = ANY($1::int[])`, [paymentIds]);
      await client.query(`DELETE FROM simulated_payment_events WHERE payment_id = ANY($1::int[])`, [paymentIds]);
      await client.query(`DELETE FROM payment_webhook_events WHERE payment_id = ANY($1::int[])`, [paymentIds]);
      await client.query(
        `DELETE FROM admin_audit_logs WHERE entity_type = 'payment' AND entity_id = ANY($1::bigint[])`,
        [paymentIds]
      );
      await client.query(`DELETE FROM payments WHERE id = ANY($1::int[])`, [paymentIds]);
    }
    if (orderIds.length > 0) {
      await client.query(
        `DELETE FROM payment_reconciliation_issues WHERE order_id = ANY($1::int[]) AND payment_id NOT IN (SELECT id FROM payments)`,
        [orderIds]
      );
      await client.query(`DELETE FROM admin_audit_logs WHERE entity_type = 'order' AND entity_id = ANY($1::bigint[])`, [orderIds]);
      await client.query(`DELETE FROM orders WHERE id = ANY($1::int[])`, [orderIds]);
    }
    if (customerIds.length > 0) {
      await client.query(`DELETE FROM admin_audit_logs WHERE entity_type = 'customer' AND entity_id = ANY($1::bigint[])`, [customerIds]);
      await client.query(`DELETE FROM carts WHERE customer_id = ANY($1::int[])`, [customerIds]);
      await client.query(`DELETE FROM customers WHERE id = ANY($1::int[])`, [customerIds]);
    }

    // Browser-test bank accounts (FT Bank UI *) and categories (FT UI Cat *).
    const banks = await client.query(`SELECT id FROM bank_accounts WHERE bank_name LIKE 'FT Bank UI %'`);
    const bankIds = banks.rows.map((row) => row.id);
    if (bankIds.length > 0) {
      await client.query(`DELETE FROM admin_audit_logs WHERE entity_type = 'bank_account' AND entity_id = ANY($1::bigint[])`, [bankIds]);
      await client.query(`DELETE FROM bank_accounts WHERE id = ANY($1::int[])`, [bankIds]);
    }

    const products = await client.query(`SELECT id FROM products WHERE name LIKE 'FT Mobile %' OR name LIKE 'FT UI %'`);
    const productIds = products.rows.map((row) => row.id);
    if (productIds.length > 0) {
      await client.query(`DELETE FROM inventory_adjustments WHERE product_id = ANY($1::int[])`, [productIds]);
      await client.query(`DELETE FROM admin_audit_logs WHERE entity_type = 'product' AND entity_id = ANY($1::bigint[])`, [productIds]);
      await client.query(`DELETE FROM products WHERE id = ANY($1::int[])`, [productIds]);
    }
    const categories = await client.query(`SELECT id FROM categories WHERE name LIKE 'FT Mobile %' OR name LIKE 'FT UI Cat %'`);
    const categoryIds = categories.rows.map((row) => row.id);
    if (categoryIds.length > 0) {
      await client.query(`DELETE FROM admin_audit_logs WHERE entity_type = 'category' AND entity_id = ANY($1::bigint[])`, [categoryIds]);
      await client.query(`DELETE FROM categories WHERE id = ANY($1::int[])`, [categoryIds]);
    }

    await client.query('COMMIT');

    for (const key of removedReceipts) {
      await removeReceiptFile(key);
    }
    log(JSON.stringify({
      customersRemoved: customerIds.length,
      customerEmails,
      ordersRemoved: orderIds.length,
      paymentsRemoved: paymentIds.length,
      receiptFilesRemoved: removedReceipts.length,
      productsRemoved: productIds.length,
      categoriesRemoved: categoryIds.length,
      bankAccountsRemoved: bankIds.length,
    }, null, 2));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Cleanup failed:', error);
  process.exit(1);
});
