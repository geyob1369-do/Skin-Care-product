import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { pool } from '../config/database.js';

// Dedicated admin bearer-token check. Admin tokens use a separate signing key,
// issuer, audience and tokenType claim. Customer tokens are rejected.
// On success, req.admin = { id, email, fullName }.
export async function requireAdmin(req, res, next) {
  const header = req.headers.authorization;

  if (!header || typeof header !== 'string') {
    return res.status(401).json({
      error: { status: 401, message: 'Admin authentication required.' },
    });
  }

  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return res.status(401).json({
      error: { status: 401, message: 'Admin authentication required.' },
    });
  }

  let payload;
  try {
    payload = jwt.verify(parts[1], config.admin.jwtSecret, {
      algorithms: ['HS256'],
      issuer: config.admin.issuer,
      audience: config.admin.audience,
    });
  } catch (err) {
    const message =
      err?.name === 'TokenExpiredError' ? 'Admin token has expired.' : 'Invalid admin token.';
    return res.status(401).json({
      error: { status: 401, message },
    });
  }

  if (payload?.tokenType !== 'admin') {
    return res.status(401).json({
      error: { status: 401, message: 'Invalid admin token.' },
    });
  }

  const adminId = Number(payload?.sub);
  if (!Number.isInteger(adminId) || adminId < 1) {
    return res.status(401).json({
      error: { status: 401, message: 'Invalid admin token.' },
    });
  }

  try {
    // Check the current account on each request so deactivation takes effect
    // immediately, even for tokens issued earlier.
    const result = await pool.query(
      'SELECT id, full_name, email, is_active FROM admins WHERE id = $1',
      [adminId]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({
        error: { status: 401, message: 'Invalid admin token.' },
      });
    }
    const admin = result.rows[0];
    if (!admin.is_active) {
      return res.status(403).json({
        error: { status: 403, message: 'Admin account is inactive.' },
      });
    }

    req.admin = {
      id: admin.id,
      email: admin.email,
      fullName: admin.full_name,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}
