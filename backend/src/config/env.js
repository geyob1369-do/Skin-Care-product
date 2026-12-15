import dotenv from 'dotenv';

// Let the project .env define the local configuration, even if the host
// shell has an unrelated PORT variable set.
dotenv.config({ override: true });

function parsePort(value, fallback, name) {
  const parsed = Number.parseInt(value ?? String(fallback), 10);
  if (Number.isNaN(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`${name} must be a number between 1 and 65535.`);
  }
  return parsed;
}

function parseJwtSecret(value) {
  const secret = value ?? '';
  if (secret.length < 32) {
    throw new Error('JWT_SECRET must be set in .env and must be at least 32 characters long.');
  }
  return secret;
}

// Delivery fee in ETB. Configurable with DELIVERY_FEE.
// The default is 100.00 ETB when DELIVERY_FEE is not set.
function parseDeliveryFee(value) {
  const raw = (value ?? '100').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error('DELIVERY_FEE must be a non-negative amount with at most 2 decimal places.');
  }
  return raw;
}

export const config = Object.freeze({
  port: parsePort(process.env.PORT, 5000, 'PORT'),
  db: Object.freeze({
    host: process.env.DB_HOST ?? 'localhost',
    port: parsePort(process.env.DB_PORT, 5432, 'DB_PORT'),
    name: process.env.DB_NAME ?? 'local_skincare',
    user: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? '',
  }),
  jwt: Object.freeze({
    secret: parseJwtSecret(process.env.JWT_SECRET),
    expiresIn: process.env.JWT_EXPIRES_IN?.trim() || '1d',
  }),
  deliveryFee: parseDeliveryFee(process.env.DELIVERY_FEE),
});
