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

// Chapa integration starts in TEST mode only. The environment is selected by
// the API key prefix: CHAPA_TEST_... is accepted, CHAPA_LIVE_... is rejected.
// An empty value disables the Chapa integration without blocking the server.
function parseChapaSecretKey(value) {
  const key = (value ?? '').trim();
  if (!key) {
    return '';
  }
  if (key.startsWith('CHAPA_LIVE_')) {
    throw new Error(
      'CHAPA_SECRET_KEY is a live key. Live mode is disabled for this project; use a CHAPA_TEST_ test key.'
    );
  }
  if (!key.startsWith('CHAPA_TEST_')) {
    throw new Error(
      'CHAPA_SECRET_KEY must be a Chapa test key that starts with CHAPA_TEST_. Do not use a real production key.'
    );
  }
  return key;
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

const chapaSecretKey = parseChapaSecretKey(process.env.CHAPA_SECRET_KEY);
const explicitGateway = (process.env.PAYMENT_GATEWAY ?? '').trim().toLowerCase();

const storageProvider = (process.env.STORAGE_PROVIDER ?? 'local').trim().toLowerCase();
const supabaseUrl = parseOptionalText(
  process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
)?.replace(/\/+$/, '') ?? null;
const supabaseSecretKey = parseOptionalText(process.env.SUPABASE_SECRET_KEY);
if (!['local', 'supabase'].includes(storageProvider)) {
  throw new Error('STORAGE_PROVIDER must be either local or supabase.');
}
if (storageProvider === 'supabase' && (!supabaseUrl?.startsWith('https://') || !supabaseSecretKey)) {
  throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required when STORAGE_PROVIDER=supabase.');
}

export const config = Object.freeze({
  port: parsePort(process.env.PORT, 5000, 'PORT'),
  db: Object.freeze({
    // Render + Supabase use DATABASE_URL (Session Pooler). Local development
    // keeps using the split DB_* settings when DATABASE_URL is empty.
    connectionString: parseOptionalText(process.env.DATABASE_URL),
    ssl: (process.env.DB_SSL ?? '').trim().toLowerCase() === 'true',
    host: process.env.DB_HOST ?? 'localhost',
    port: parsePort(process.env.DB_PORT, 5432, 'DB_PORT'),
    name: process.env.DB_NAME ?? 'local_skincare',
    user: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? '',
  }),
  storage: Object.freeze({
    provider: storageProvider,
    supabaseUrl,
    supabaseSecretKey,
    productImagesBucket: 'product-images',
    paymentReceiptsBucket: 'payment-receipts',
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
    // When PAYMENT_GATEWAY is empty but a Chapa test key is configured, Chapa
    // is selected automatically.
    gatewayProvider: explicitGateway || (chapaSecretKey ? 'chapa' : ''),
    // Private receipt storage folder, outside any public/static folder.
    receiptStorageDir: path.resolve(
      parseOptionalText(process.env.RECEIPT_STORAGE_DIR) ||
        path.join(backendRoot, 'storage', 'receipts')
    ),
    // Chapa v2 credentials. Never commit real values to source control.
    chapa: Object.freeze({
      // Chapa test mode only. The key prefix is validated above.
      mode: 'test',
      secretKey: chapaSecretKey,
      webhookSecret: parseOptionalText(process.env.CHAPA_WEBHOOK_SECRET) ?? '',
      // Optional Basic Auth webhook authentication (alternative to the
      // x-chapa-signature HMAC mechanism).
      webhookUsername: parseOptionalText(process.env.CHAPA_WEBHOOK_USERNAME) ?? '',
      webhookPassword: parseOptionalText(process.env.CHAPA_WEBHOOK_PASSWORD) ?? '',
      baseUrl: parseHttpUrl(process.env.CHAPA_BASE_URL, 'https://api.chapa.global', 'CHAPA_BASE_URL'),
      callbackUrl: parseOptionalHttpsUrl(process.env.CHAPA_CALLBACK_URL, 'CHAPA_CALLBACK_URL'),
      returnUrl: parseOptionalHttpsUrl(process.env.CHAPA_RETURN_URL, 'CHAPA_RETURN_URL'),
    }),
  }),
});
