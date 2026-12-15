import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../config/database.js';
import { config } from '../config/env.js';
import { createHttpError } from '../utils/httpError.js';
import { requireObjectBody } from '../utils/validation.js';
import { logAdminAction } from './auditService.js';

const BCRYPT_ROUNDS = 12;

// A valid hash used for unknown emails so failed logins take about the same
// time for known and unknown accounts.
const DUMMY_HASH = bcrypt.hashSync('local-skincare-admin-dummy-password', BCRYPT_ROUNDS);

const ADMIN_PUBLIC_COLUMNS = `
  id,
  full_name,
  email,
  is_active,
  last_login_at,
  created_at,
  updated_at
`;

function formatAdmin(row) {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    isActive: row.is_active,
    lastLoginAt: row.last_login_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function signAdminToken(admin) {
  return jwt.sign(
    { tokenType: 'admin', email: admin.email },
    config.admin.jwtSecret,
    {
      algorithm: 'HS256',
      subject: String(admin.id),
      issuer: config.admin.issuer,
      audience: config.admin.audience,
      expiresIn: config.admin.jwtExpiresIn,
    }
  );
}

export async function loginAdmin(body, { ipAddress = null } = {}) {
  const input = requireObjectBody(body);
  const rawEmail = input.email;
  const password = input.password;

  if (
    typeof rawEmail !== 'string' ||
    rawEmail.trim() === '' ||
    typeof password !== 'string' ||
    password.length === 0
  ) {
    throw createHttpError(400, 'email and password are required.');
  }

  const email = rawEmail.trim().toLowerCase();
  const result = await pool.query(
    `SELECT ${ADMIN_PUBLIC_COLUMNS}, password_hash
     FROM admins
     WHERE email = $1`,
    [email]
  );

  if (result.rows.length === 0) {
    await bcrypt.compare(password, DUMMY_HASH);
    throw createHttpError(401, 'Invalid email or password.');
  }

  const row = result.rows[0];
  const passwordMatches = await bcrypt.compare(password, row.password_hash);
  if (!passwordMatches) {
    throw createHttpError(401, 'Invalid email or password.');
  }
  if (!row.is_active) {
    throw createHttpError(403, 'Admin account is inactive.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const updateResult = await client.query(
      `UPDATE admins
       SET last_login_at = NOW()
       WHERE id = $1
       RETURNING ${ADMIN_PUBLIC_COLUMNS}`,
      [row.id]
    );
    await logAdminAction(client, {
      adminId: row.id,
      action: 'admin.login',
      entityType: 'admin',
      entityId: row.id,
      details: null,
      ipAddress,
    });
    await client.query('COMMIT');

    const admin = formatAdmin(updateResult.rows[0]);
    return {
      admin,
      token: signAdminToken(admin),
      tokenType: 'Bearer',
      expiresIn: config.admin.jwtExpiresIn,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function findAdminById(id) {
  const result = await pool.query(
    `SELECT ${ADMIN_PUBLIC_COLUMNS}
     FROM admins
     WHERE id = $1`,
    [id]
  );
  return result.rows.length === 0 ? null : formatAdmin(result.rows[0]);
}

export async function listAdmins() {
  const result = await pool.query(
    `SELECT ${ADMIN_PUBLIC_COLUMNS}
     FROM admins
     ORDER BY id ASC`
  );
  return { admins: result.rows.map(formatAdmin) };
}

export async function setAdminActiveStatus(
  targetId,
  isActive,
  actingAdminId,
  { ipAddress = null } = {}
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const targetResult = await client.query(
      `SELECT ${ADMIN_PUBLIC_COLUMNS}
       FROM admins
       WHERE id = $1
       FOR UPDATE`,
      [targetId]
    );
    if (targetResult.rows.length === 0) {
      throw createHttpError(404, 'Admin not found.');
    }
    const target = targetResult.rows[0];

    if (target.id === actingAdminId && !isActive) {
      throw createHttpError(409, 'You cannot deactivate your own admin account.');
    }

    if (target.is_active === isActive) {
      await client.query('COMMIT');
      return { admin: formatAdmin(target) };
    }

    if (!isActive) {
      const activeCount = await client.query(
        'SELECT COUNT(*)::int AS total FROM admins WHERE is_active = TRUE'
      );
      if (activeCount.rows[0].total <= 1) {
        throw createHttpError(409, 'At least one active administrator is required.');
      }
    }

    const updateResult = await client.query(
      `UPDATE admins
       SET is_active = $2
       WHERE id = $1
       RETURNING ${ADMIN_PUBLIC_COLUMNS}`,
      [targetId, isActive]
    );

    await logAdminAction(client, {
      adminId: actingAdminId,
      action: isActive ? 'admin.activate' : 'admin.deactivate',
      entityType: 'admin',
      entityId: targetId,
      details: { isActive },
      ipAddress,
    });

    await client.query('COMMIT');
    return { admin: formatAdmin(updateResult.rows[0]) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
