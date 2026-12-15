import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Let the project .env define the local configuration, even if the host
// shell has an unrelated PORT variable set.
dotenv.config({ override: true });

// Backend project root (the folder that contains src/ and package.json).
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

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

function parseOptionalText(value) {
  const trimmed = (value ?? '').trim();
  return trimmed || null;
}

function parseHttpUrl(value, fallback, name) {
  const raw = (value ?? '').trim() || fallback;
  if (!/^https?:\/\/[^\s]+$/i.test(raw)) {
    throw new Error(`${name} must be an http(s) URL.`);
  }
  return raw.replace(/\/+$/, '');
}

function parseOptionalHttpsUrl(value, name) {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return null;
  }
  if (!/^https:\/\/[^\s]+$/i.test(trimmed)) {
    throw new Error(`${name} must be an https URL.`);
  }
  return trimmed;
}

// Admin tokens always use a different signing key than customer tokens.
// ADMIN_JWT_SECRET is recommended in production. When it is not set, derive a
// domain-separated admin key from JWT_SECRET so the two token types never
// validate with each other's key.
function resolveAdminJwtSecret() {
  const customerSecret = parseJwtSecret(process.env.JWT_SECRET);
  const explicit = (process.env.ADMIN_JWT_SECRET ?? '').trim();
  if (explicit) {
    if (explicit.length < 32) {
      throw new Error('ADMIN_JWT_SECRET must be at least 32 characters long.');
    }
    return explicit;
  }
  return crypto
    .createHmac('sha256', customerSecret)
    .update('local-skincare-admin-jwt-v1')
    .digest('hex');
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
  admin: Object.freeze({
    jwtSecret: resolveAdminJwtSecret(),
    jwtExpiresIn: (process.env.ADMIN_JWT_EXPIRES_IN ?? '').trim() || '12h',
    issuer: 'local-skincare-admin',
    audience: 'local-skincare-admin-api',
  }),
  payments: Object.freeze({
    // Empty means no online gateway is selected; online payment returns 503.
    gatewayProvider: (process.env.PAYMENT_GATEWAY ?? '').trim().toLowerCase(),
    // Private receipt storage folder, outside any public/static folder.
    receiptStorageDir: path.resolve(
      parseOptionalText(process.env.RECEIPT_STORAGE_DIR) ||
        path.join(backendRoot, 'storage', 'receipts')
    ),
    // Chapa v2 credentials. Never commit real values to source control.
    chapa: Object.freeze({
      secretKey: parseOptionalText(process.env.CHAPA_SECRET_KEY) ?? '',
      webhookSecret: parseOptionalText(process.env.CHAPA_WEBHOOK_SECRET) ?? '',
      baseUrl: parseHttpUrl(process.env.CHAPA_BASE_URL, 'https://api.chapa.global', 'CHAPA_BASE_URL'),
      callbackUrl: parseOptionalHttpsUrl(process.env.CHAPA_CALLBACK_URL, 'CHAPA_CALLBACK_URL'),
      returnUrl: parseOptionalHttpsUrl(process.env.CHAPA_RETURN_URL, 'CHAPA_RETURN_URL'),
    }),
  }),
});
