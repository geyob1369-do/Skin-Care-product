import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';

const PUBLIC_COLUMNS =
  'id, full_name, email, phone, email_verified, email_verified_at, created_at, updated_at';

function formatCustomer(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    emailVerified: Boolean(row.email_verified),
    emailVerifiedAt: row.email_verified_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function createCustomer({ fullName, email, phone, passwordHash }) {
  try {
    const result = await pool.query(
      `INSERT INTO customers (full_name, email, phone, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING ${PUBLIC_COLUMNS}`,
      [fullName, email, phone, passwordHash]
    );
    return formatCustomer(result.rows[0]);
  } catch (err) {
    // Unique violation on email (two requests can pass at the same time).
    if (err?.code === '23505') {
      throw createHttpError(409, 'An account with this email already exists.');
    }
    throw err;
  }
}

export async function findCustomerWithPasswordByEmail(email) {
  const result = await pool.query(
    `SELECT ${PUBLIC_COLUMNS}, password_hash
     FROM customers
     WHERE email = $1`,
    [email]
  );
  if (result.rows.length === 0) {
    return null;
  }
  const row = result.rows[0];
  return { ...formatCustomer(row), passwordHash: row.password_hash };
}

export async function findCustomerById(id) {
  const result = await pool.query(
    `SELECT ${PUBLIC_COLUMNS}
     FROM customers
     WHERE id = $1`,
    [id]
  );
  return result.rows.length === 0 ? null : formatCustomer(result.rows[0]);
}

export async function updateCustomerProfile(id, updates) {
  const assignments = [];
  const params = [];

  if (updates.fullName !== undefined) {
    params.push(updates.fullName);
    assignments.push(`full_name = $${params.length}`);
  }
  if (updates.phone !== undefined) {
    params.push(updates.phone);
    assignments.push(`phone = $${params.length}`);
  }

  if (assignments.length === 0) {
    throw createHttpError(400, 'No profile fields to update.');
  }

  params.push(id);
  const result = await pool.query(
    `UPDATE customers
     SET ${assignments.join(', ')}
     WHERE id = $${params.length}
     RETURNING ${PUBLIC_COLUMNS}`,
    params
  );

  return result.rows.length === 0 ? null : formatCustomer(result.rows[0]);
}
