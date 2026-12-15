import bcrypt from 'bcryptjs';
import { pool, closePool } from '../config/database.js';
import {
  normalizeEmail,
  normalizeFullName,
  validatePassword,
} from '../utils/validation.js';

// Protected CLI setup script: `npm run admin:create`
// Creates an administrator from environment variables. No credentials are
// hardcoded and no password/hash is printed.
//
// Required environment variables:
//   ADMIN_FULL_NAME
//   ADMIN_EMAIL
//   ADMIN_PASSWORD
// Optional:
//   ADMIN_IS_ACTIVE=true|false (default true)

const BCRYPT_ROUNDS = 12;

function parseIsActive(raw) {
  const text = (raw ?? 'true').trim().toLowerCase();
  if (text === 'true' || text === '1') return true;
  if (text === 'false' || text === '0') return false;
  throw new Error('ADMIN_IS_ACTIVE must be true or false.');
}

async function createAdmin() {
  try {
    const rawFullName = process.env.ADMIN_FULL_NAME;
    const rawEmail = process.env.ADMIN_EMAIL;
    const rawPassword = process.env.ADMIN_PASSWORD;

    if (!rawFullName || !rawEmail || !rawPassword) {
      throw new Error(
        'ADMIN_FULL_NAME, ADMIN_EMAIL and ADMIN_PASSWORD environment variables are required.'
      );
    }

    const fullName = normalizeFullName(rawFullName);
    const email = normalizeEmail(rawEmail);
    const password = validatePassword(rawPassword);
    const isActive = parseIsActive(process.env.ADMIN_IS_ACTIVE);

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const result = await pool.query(
      `INSERT INTO admins (full_name, email, password_hash, is_active)
       VALUES ($1, $2, $3, $4)
       RETURNING id, full_name, email, is_active, created_at`,
      [fullName, email, passwordHash, isActive]
    );
    const admin = result.rows[0];

    console.log(
      `Admin created: id=${admin.id}, email=${admin.email}, active=${admin.is_active}`
    );
  } catch (err) {
    if (err?.code === '23505') {
      console.error('Admin creation failed: an admin with this email already exists.');
    } else {
      console.error(`Admin creation failed: ${err?.message || err?.code || 'unknown error'}`);
    }
    process.exitCode = 1;
  }
}

try {
  await createAdmin();
} finally {
  await closePool();
}
