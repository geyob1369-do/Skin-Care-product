import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

// Reusable bearer-token check. On success, req.customer = { id, email }.
export function requireAuth(req, res, next) {
  const header = req.headers.authorization;

  if (!header || typeof header !== 'string') {
    return res.status(401).json({
      error: { status: 401, message: 'Authentication required.' },
    });
  }

  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
    return res.status(401).json({
      error: { status: 401, message: 'Authentication required.' },
    });
  }

  try {
    const payload = jwt.verify(parts[1], config.jwt.secret, {
      algorithms: ['HS256'],
    });

    // Admin tokens are a separate token type and must never authenticate as a
    // customer, even if both secrets were configured to the same value.
    if (payload?.tokenType === 'admin') {
      return res.status(401).json({
        error: { status: 401, message: 'Invalid token.' },
      });
    }

    const customerId = Number(payload?.sub);
    if (!Number.isInteger(customerId) || customerId < 1) {
      return res.status(401).json({
        error: { status: 401, message: 'Invalid token.' },
      });
    }

    req.customer = {
      id: customerId,
      email: typeof payload.email === 'string' ? payload.email : undefined,
    };
    return next();
  } catch (err) {
    const message =
      err?.name === 'TokenExpiredError' ? 'Token has expired.' : 'Invalid token.';
    return res.status(401).json({
      error: { status: 401, message },
    });
  }
}
