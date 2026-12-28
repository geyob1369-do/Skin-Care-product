import crypto from 'node:crypto';
import { config } from '../../config/env.js';
import { decimalToCents } from '../../utils/money.js';

// Chapa API v2 adapter (hosted checkout, TEST MODE ONLY).
//
// Official documentation used:
//   https://docs.chapa.global/docs/v2/getting-started
//   https://docs.chapa.global/docs/v2/integrations/accept-payment
//   https://docs.chapa.global/docs/v2/integrations/payment-methods
//   https://docs.chapa.global/docs/v2/integrations/verify-payment
//   https://docs.chapa.global/docs/v2/integrations/webhooks
//   https://docs.chapa.global/docs/v2/webhooks/payment
//   https://docs.chapa.global/docs/v2/integrations/test-live-mode
//
// Credentials are read from environment configuration only and are never sent
// to clients. config/env.js rejects live keys, so this adapter only runs with
// a CHAPA_TEST_ key. Amounts are integer cents (ETB).

const settings = config.payments.chapa;
const METHODS_CACHE_TTL_MS = 5 * 60 * 1000;
let methodsCache = null; // { fetchedAt, methods }

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function toIntegerCents(value) {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  return null;
}

function toNonNegativeInteger(value) {
  const parsed = toIntegerCents(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
}

function buildCustomer(customer) {
  const result = {};
  if (customer?.firstName) result.first_name = customer.firstName;
  if (customer?.lastName) result.last_name = customer.lastName;
  if (customer?.email) result.email = customer.email;
  if (customer?.phone) result.phone_number = customer.phone;
  return result;
}

function normalizeMethod(method) {
  const currencies = method?.supported_currencies;
  const etb = currencies && typeof currencies === 'object' ? currencies.ETB : null;
  if (!etb || typeof etb !== 'object') {
    return null;
  }
  const countryLimits = Object.values(etb.countries ?? {})
    .filter((entry) => entry && entry.is_enabled !== false)
    .map((entry) => ({
      min: toIntegerCents(entry.min_amount),
      max: toIntegerCents(entry.max_amount),
    }));
  const mins = [etb.default_min, ...countryLimits.map((limit) => limit.min)].filter(
    (value) => Number.isInteger(value)
  );
  const maxes = [etb.default_max, ...countryLimits.map((limit) => limit.max)].filter(
    (value) => Number.isInteger(value)
  );
  return {
    slug: typeof method.slug === 'string' ? method.slug : null,
    name: typeof method.name === 'string' ? method.name : null,
    logo: typeof method.logo === 'string' ? method.logo : null,
    isMobileMoney: Boolean(method.is_mobile_money),
    canProcessPayments: Boolean(method.can_process_payments),
    isDirectCharge: Boolean(method.can_process_direct_charge),
    minAmountCents: mins.length > 0 ? Math.min(...mins) : null,
    maxAmountCents: maxes.length > 0 ? Math.max(...maxes) : null,
    currencies: ['ETB'],
  };
}

export const chapaProvider = {
  name: 'chapa',
  mode: 'test',

  isConfigured() {
    // config/env.js guarantees a CHAPA_TEST_ key when a key is present.
    return Boolean(settings.secretKey) && settings.mode === 'test';
  },

  isWebhookConfigured() {
    return Boolean(
      settings.webhookSecret ||
        (settings.webhookUsername && settings.webhookPassword)
    );
  },

  getMode() {
    return settings.mode;
  },

  /**
   * GET /v2/payments/methods — payment methods enabled for the merchant
   * account that can process ETB payments. Cached briefly in memory.
   */
  async fetchEnabledPaymentMethods({ force = false } = {}) {
    if (!this.isConfigured()) {
      return [];
    }
    const now = Date.now();
    if (!force && methodsCache && now - methodsCache.fetchedAt < METHODS_CACHE_TTL_MS) {
      return methodsCache.methods;
    }
    const response = await fetch(`${settings.baseUrl}/v2/payments/methods`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${settings.secretKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(20000),
    });
    const data = await readJson(response);
    if (!response.ok || data?.status !== 'success' || !Array.isArray(data?.data)) {
      const err = new Error('Could not load Chapa payment methods.');
      err.code = data?.error?.code || `HTTP_${response.status}`;
      throw err;
    }
    const methods = data.data
      .map(normalizeMethod)
      .filter((method) => method && method.slug && method.name && method.canProcessPayments);
    methodsCache = { fetchedAt: now, methods };
    return methods;
  },

  /**
   * POST /v2/payments/hosted
   * A retry of the same attempt reuses the same Idempotency-Key.
   */
  async initializePayment({ payment, order, customer, preferredPaymentMethods = [] }) {
    const amountCents = decimalToCents(payment.amount);
    if (!Number.isInteger(amountCents) || amountCents < 100) {
      const err = new Error('The order total is below the minimum Chapa amount.');
      err.code = 'INVALID_AMOUNT';
      throw err;
    }

    const body = {
      amount: amountCents,
      currency: payment.currency,
      merchant_reference: payment.transaction_reference,
      customer: buildCustomer(customer),
      meta: {
        payment_id: String(payment.id),
        order_id: String(order.id),
      },
      customization: {
        title: `Order #${order.id}`,
        description: `Luma Skin Care payment for order #${order.id} (ETB, test mode)`,
      },
    };
    if (Array.isArray(preferredPaymentMethods) && preferredPaymentMethods.length > 0) {
      body.preferred_payment_methods = preferredPaymentMethods;
    }
    if (settings.callbackUrl) body.callback_url = settings.callbackUrl;
    if (settings.returnUrl) body.return_url = settings.returnUrl;

    // One stable key per payment attempt. Reused when this request is retried.
    const idempotencyKey = payment.idempotency_key || `payment-${payment.id}`;
    const payload = JSON.stringify(body);

    let response = null;
    let data = null;
    let lastErrorCode = 'NETWORK_ERROR';

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        response = await fetch(`${settings.baseUrl}/v2/payments/hosted`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${settings.secretKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: payload,
          signal: AbortSignal.timeout(20000),
        });
        data = await readJson(response);
      } catch {
        lastErrorCode = 'NETWORK_ERROR';
        if (attempt < 2) continue;
        const err = new Error('Chapa payment initialization failed.');
        err.code = lastErrorCode;
        throw err;
      }

      // Retry once with the SAME Idempotency-Key on server errors.
      if (response.status >= 500 && attempt < 2) {
        continue;
      }
      break;
    }

    const checkoutUrl = data?.data?.checkout_url;
    if (
      !response || !response.ok ||
      data?.status !== 'success' ||
      typeof checkoutUrl !== 'string' ||
      !/^https?:\/\//i.test(checkoutUrl)
    ) {
      const err = new Error('Chapa payment initialization failed.');
      err.code = data?.error?.code || `HTTP_${response?.status ?? 0}`;
      throw err;
    }

    // The last path segment of checkout_url is the Chapa payment reference.
    let providerReference = null;
    try {
      const segments = new URL(checkoutUrl).pathname.split('/').filter(Boolean);
      providerReference = segments.length > 0 ? decodeURIComponent(segments[segments.length - 1]) : null;
    } catch {
      providerReference = null;
    }

    return {
      checkoutUrl,
      providerReference,
      createdAt: typeof data.data.created_at === 'string' ? data.data.created_at : null,
      expiresAt: typeof data.data.expires_at === 'string' ? data.data.expires_at : null,
      mode: settings.mode,
    };
  },

  /**
   * GET /v2/payments/{reference}/verify
   * Accepts either the Chapa reference or the merchant reference.
   */
  async verifyPayment({ transactionReference, providerReference = null }) {
    const reference = encodeURIComponent(providerReference || transactionReference);
    const response = await fetch(`${settings.baseUrl}/v2/payments/${reference}/verify`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${settings.secretKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(20000),
    });

    const data = await readJson(response);
    if (!response.ok || data?.status !== 'success' || !data?.data) {
      const err = new Error('Chapa payment verification failed.');
      err.code = data?.error?.code || `HTTP_${response.status}`;
      throw err;
    }

    const payload = data.data;
    const rawStatus = typeof payload.status === 'string' ? payload.status.trim().toLowerCase() : '';
    let state = 'pending';
    if (rawStatus === 'success') state = 'paid';
    else if (rawStatus === 'failed') state = 'failed';
    else if (rawStatus === 'cancelled') state = 'cancelled';
    else if (rawStatus === 'incomplete') state = 'incomplete';
    else if (rawStatus === 'blocked') state = 'blocked';

    const amountCents = toIntegerCents(payload.amount);
    if (amountCents === null) {
      const err = new Error('Chapa verification returned an invalid amount.');
      err.code = 'INVALID_AMOUNT';
      throw err;
    }

    const serviceFeeCents = toNonNegativeInteger(payload.service_fee);

    return {
      state,
      rawStatus,
      amountCents,
      currency:
        typeof payload.currency === 'string' ? payload.currency.trim().toUpperCase() : null,
      merchantReference:
        payload.merchant_reference ?? payload.merchant_referece ?? null,
      gatewayTransactionId:
        typeof payload.chapa_reference === 'string' ? payload.chapa_reference : null,
      paymentMethod:
        typeof payload.payment_method === 'string' ? payload.payment_method : null,
      serviceFeeCents,
      createdAt: typeof payload.created_at === 'string' ? payload.created_at : null,
      updatedAt: typeof payload.updated_at === 'string' ? payload.updated_at : null,
    };
  },

  /**
   * Webhook authenticity.
   * - Chapa Signature (preferred): x-chapa-signature is a lowercase hex
   *   HMAC-SHA256 of the exact raw request body keyed with the webhook secret.
   * - Basic Auth (alternative configured in the Chapa dashboard): constant-time
   *   comparison of the Authorization header.
   */
  verifyWebhookSignature({ rawBody, headers }) {
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
      return false;
    }
    if (settings.webhookSecret) {
      const received = headers?.['x-chapa-signature'];
      if (typeof received !== 'string' || !/^[a-f0-9]{64}$/i.test(received)) {
        return false;
      }
      const expected = crypto
        .createHmac('sha256', settings.webhookSecret)
        .update(rawBody)
        .digest();
      const receivedBuffer = Buffer.from(received, 'hex');
      return (
        receivedBuffer.length === expected.length &&
        crypto.timingSafeEqual(receivedBuffer, expected)
      );
    }
    if (settings.webhookUsername && settings.webhookPassword) {
      const received = headers?.authorization;
      if (typeof received !== 'string') {
        return false;
      }
      const expected = Buffer.from(
        `Basic ${Buffer.from(`${settings.webhookUsername}:${settings.webhookPassword}`).toString('base64')}`
      );
      const receivedBuffer = Buffer.from(received);
      return (
        receivedBuffer.length === expected.length &&
        crypto.timingSafeEqual(receivedBuffer, expected)
      );
    }
    return false;
  },

  /**
   * Parse a verified Chapa v2 payment webhook payload. Amounts are integer
   * cents encoded as strings (for example "22000").
   */
  parseWebhookEvent(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { supported: false, eventType: null, kind: 'ignored' };
    }
    const eventType = typeof payload.event === 'string' ? payload.event.slice(0, 100) : null;
    if (payload.webhook_type !== 'payment') {
      return { supported: false, eventType, kind: 'ignored' };
    }

    const status = typeof payload.status === 'string' ? payload.status.trim().toLowerCase() : '';
    let kind = 'ignored';
    if (eventType === 'payment.success' && status === 'success') kind = 'success';
    else if (eventType === 'payment.success') kind = 'pending';
    else if (eventType === 'payment.failed') kind = 'failed';
    else if (eventType === 'payment.cancelled') kind = 'cancelled';
    else if (eventType === 'payment.incomplete') kind = 'incomplete';
    else if (eventType === 'payment.blocked') kind = 'blocked';
    else if (eventType === 'payment.auth_needed') kind = 'auth_needed';

    const amountCents = toIntegerCents(payload.amount);
    if (!Number.isSafeInteger(amountCents)) {
      // Keep null so callers reject the mismatch.
    }

    return {
      supported: kind !== 'ignored',
      eventType,
      kind,
      status,
      mode: typeof payload.mode === 'string' ? payload.mode.trim().toLowerCase() : null,
      currency:
        typeof payload.currency === 'string' ? payload.currency.trim().toUpperCase() : null,
      amountCents: Number.isSafeInteger(amountCents) ? amountCents : null,
      serviceFeeCents: toNonNegativeInteger(payload.service_fee),
      merchantReference:
        typeof payload.merchant_reference === 'string' ? payload.merchant_reference : null,
      gatewayReference:
        typeof payload.chapa_reference === 'string' ? payload.chapa_reference : null,
      paymentMethod:
        typeof payload.payment_method === 'string' ? payload.payment_method : null,
      reason: typeof payload.reason === 'string' ? payload.reason.slice(0, 200) : null,
    };
  },
};

/** Test hook: clear the in-memory payment-methods cache. */
export function clearChapaMethodsCacheForTests() {
  methodsCache = null;
}
