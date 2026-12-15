// In-memory rate limit for admin login failures. It is intentionally small and
// dependency-free. In a multi-instance deployment a shared store (for example
// Redis) should replace this map.

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const MAX_TRACKED_KEYS = 5000;

const attempts = new Map();

function keyFor(req) {
  const email =
    req.body && typeof req.body.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  return `${ip}|${email}`;
}

function pruneIfNeeded(now) {
  if (attempts.size <= MAX_TRACKED_KEYS) return;
  for (const [key, entry] of attempts) {
    if (now - entry.firstAt > WINDOW_MS) {
      attempts.delete(key);
    }
  }
}

export function adminLoginRateLimit(req, res, next) {
  const now = Date.now();
  const key = keyFor(req);
  let entry = attempts.get(key);
  if (entry && now - entry.firstAt > WINDOW_MS) {
    attempts.delete(key);
    entry = undefined;
  }

  if (entry && entry.count >= MAX_FAILED_ATTEMPTS) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((WINDOW_MS - (now - entry.firstAt)) / 1000)
    );
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      error: {
        status: 429,
        message: 'Too many failed login attempts. Try again later.',
      },
    });
  }

  return next();
}

export function recordAdminLoginFailure(req) {
  const now = Date.now();
  const key = keyFor(req);
  const existing = attempts.get(key);
  if (!existing || now - existing.firstAt > WINDOW_MS) {
    attempts.set(key, { count: 1, firstAt: now });
  } else {
    existing.count += 1;
  }
  pruneIfNeeded(now);
}

export function clearAdminLoginFailures(req) {
  attempts.delete(keyFor(req));
}
