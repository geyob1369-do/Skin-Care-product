import bcrypt from 'bcryptjs';
import { pool, closePool } from '../config/database.js';

// Seeds local demonstration data for the academic project demo:
//   npm run demo:seed
//
// Creates (idempotently):
//   * one local admin account for the seller dashboard
//   * one local customer account for the Android app
//   * two clearly labelled DEMO bank accounts for manual bank transfer
//
// These are fake demonstration credentials for a local university demo only.
// They are not production credentials. Override them with environment
// variables if you want different demo values. No passwords or hashes are
// printed. Existing rows with the same email are kept unchanged.

const DEMO_ADMIN = {
  fullName: process.env.DEMO_ADMIN_FULL_NAME || 'Luma Store Owner (Demo)',
  email: (process.env.DEMO_ADMIN_EMAIL || 'owner@luma.demo').trim().toLowerCase(),
  password: process.env.DEMO_ADMIN_PASSWORD || 'LumaDemo2026',
};

const DEMO_CUSTOMER = {
  fullName: process.env.DEMO_CUSTOMER_FULL_NAME || 'Luma Demo Customer',
  email: (process.env.DEMO_CUSTOMER_EMAIL || 'customer@luma.demo').trim().toLowerCase(),
  phone: process.env.DEMO_CUSTOMER_PHONE || '+251911000100',
  password: process.env.DEMO_CUSTOMER_PASSWORD || 'LumaDemo2026',
};

const DEMO_BANK_ACCOUNTS = [
  {
    bankName: 'Commercial Bank of Ethiopia (DEMO)',
    accountHolderName: 'Luma Skin Care Demo Store',
    accountNumber: '1000000000000',
    instructions:
      'DEMO ACCOUNT for academic demonstration only. Do not send real money. Use your order reference as the transfer reference.',
  },
  {
    bankName: 'Dashen Bank (DEMO)',
    accountHolderName: 'Luma Skin Care Demo Store',
    accountNumber: '2000000000000',
    instructions:
      'DEMO ACCOUNT for academic demonstration only. Do not send real money. Use your order reference as the transfer reference.',
  },
];

const BCRYPT_ROUNDS = 12;

async function seedDemoData() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let adminStatus = 'exists';
    const existingAdmin = await client.query('SELECT id FROM admins WHERE email = $1', [
      DEMO_ADMIN.email,
    ]);
    if (existingAdmin.rows.length === 0) {
      const hash = await bcrypt.hash(DEMO_ADMIN.password, BCRYPT_ROUNDS);
      await client.query(
        `INSERT INTO admins (full_name, email, password_hash, is_active)
         VALUES ($1, $2, $3, TRUE)`,
        [DEMO_ADMIN.fullName, DEMO_ADMIN.email, hash]
      );
      adminStatus = 'created';
    }

    let customerStatus = 'exists';
    const existingCustomer = await client.query('SELECT id FROM customers WHERE email = $1', [
      DEMO_CUSTOMER.email,
    ]);
    if (existingCustomer.rows.length === 0) {
      const hash = await bcrypt.hash(DEMO_CUSTOMER.password, BCRYPT_ROUNDS);
      await client.query(
        `INSERT INTO customers (full_name, email, phone, password_hash, email_verified, email_verified_at)
         VALUES ($1, $2, $3, $4, TRUE, NOW())`,
        [DEMO_CUSTOMER.fullName, DEMO_CUSTOMER.email, DEMO_CUSTOMER.phone, hash]
      );
      customerStatus = 'created';
    }

    let bankAccountsCreated = 0;
    for (const bank of DEMO_BANK_ACCOUNTS) {
      const existing = await client.query(
        `SELECT id FROM bank_accounts
         WHERE lower(bank_name) = lower($1) AND account_number = $2`,
        [bank.bankName, bank.accountNumber]
      );
      if (existing.rows.length === 0) {
        await client.query(
          `INSERT INTO bank_accounts
             (bank_name, account_holder_name, account_number, instructions, is_active)
           VALUES ($1, $2, $3, $4, TRUE)`,
          [bank.bankName, bank.accountHolderName, bank.accountNumber, bank.instructions]
        );
        bankAccountsCreated += 1;
      }
    }

    await client.query('COMMIT');
    console.log('Demo data seed: OK');
    console.log(`Admin ${DEMO_ADMIN.email}: ${adminStatus}`);
    console.log(`Customer ${DEMO_CUSTOMER.email}: ${customerStatus}`);
    console.log(`Demo bank accounts created: ${bankAccountsCreated}`);
    console.log('Demo credentials are local-only and documented in README.md.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Demo data seed: FAILED. Transaction rolled back.');
    console.error(`Reason: ${err.message || err.code || 'unknown error'}`);
    process.exitCode = 1;
  } finally {
    client.release();
  }
}

try {
  await seedDemoData();
} finally {
  await closePool();
}
