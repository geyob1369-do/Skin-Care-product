import crypto from 'node:crypto';
import { config } from '../../config/env.js';
import { decimalToCents } from '../../utils/money.js';

// Chapa v2 adapter. Endpoints, request fields, response fields, verification
// rules and webhook signature calculation follow the official Chapa v2 docs:
//   https://docs.chapa.global/docs/v2/integrations/accept-payment
//   https://docs.chapa.global/docs/v2/integrations/verify-payment
//   https://docs.chapa.global/docs/v2/integrations/webhooks
//   https://docs.chapa.global/docs/v2/webhooks/payment
//
// Credentials are read from environment configuration only. This adapter has
// not been tested against the real Chapa service in this task because no
// merchant credentials exist. See backend/PAYMENTS.md.

const settings = config.payments.chapa;

function buildCustomer(customer) {
  const result = {};
  if (customer?.firstName) result.first_name = customer.firstName;
  if (customer?.lastName) result.last_name = customer.lastName;
  if (customer?.email) result.email = customer.email;
  if (customer?.phone) result.phone_number = customer.phone;
  return result;
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export const chapaProvider = {
  name: 'chapa',

  isConfigured() {
    return Boolean(settings.secretKey);
  },

  isWebhookConfigured() {
    return Boolean(settings.webhookSecret);
  },

  // POST /v2/payments/hosted
  async initializePayment({ payment, order, customer }) {
    const amountCents = decimalToCents(payment.amount);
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
        description: `Local Skincare Ethiopia payment for order #${order.id}`,
      },
    };
    if (settings.callbackUrl) body.callback_url = settings.callbackUrl;
    if (settings.returnUrl) body.return_url = settings.returnUrl;

    const response = await fetch(`${settings.baseUrl}/v2/payments/hosted`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.secretKey}`,
        'Content-Type': 'application/json',
        // Reuse the same key for retries of the same payment operation.
        'Idempotency-Key': `payment-${payment.id}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });

    const data = await readJson(response);
    const checkoutUrl = data?.data?.checkout_url;

    if (
      !response.ok ||
      data?.status !== 'success' ||
      typeof checkoutUrl !== 'string' ||
      !/^https?:\/\//i.test(checkoutUrl)
    ) {
      const err = new Error('Chapa payment initialization failed.');
      err.code = data?.error?.code || `HTTP_${response.status}`;
      throw err;
    }

    return { checkoutUrl };
  },

  // GET /v2/payments/{reference}/verify
  async verifyPayment({ transactionReference }) {
    const reference = encodeURIComponent(transactionReference);
    const response = await fetch(`${settings.baseUrl}/v2/payments/${reference}/verify`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${settings.secretKey}`,
        'Content-Type': 'application/json',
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
    const rawStatus = typeof payload.status === 'string' ? payload.status.toLowerCase() : '';
    const state =
      rawStatus === 'success'
        ? 'paid'
        : ['failed', 'cancelled', 'incomplete', 'blocked'].includes(rawStatus)
          ? 'failed'
          : 'pending';

    const amount = typeof payload.amount === 'number' ? payload.amount : Number(payload.amount);
    if (!Number.isInteger(amount)) {
      const err = new Error('Chapa verification returned an invalid amount.');
      err.code = 'INVALID_AMOUNT';
      throw err;
    }

    return {
      state,
      amountCents: amount,
      currency:
        typeof payload.currency === 'string' ? payload.currency.toUpperCase() : null,
      merchantReference:
        payload.merchant_reference ??
        payload.merchant_referece ??
        null,
      gatewayTransactionId:
        typeof payload.chapa_reference === 'string' ? payload.chapa_reference : null,
    };
  },

  // Chapa v2: x-chapa-signature is a lowercase hex HMAC-SHA256 of the exact
  // raw request body, keyed with the configured webhook secret.
  verifyWebhookSignature({ rawBody, headers }) {
    if (!settings.webhookSecret) {
      return false;
    }
    const received = headers?.['x-chapa-signature'];
    if (typeof received !== 'string' || !/^[a-f0-9]{64}$/i.test(received)) {
      return false;
    }
    if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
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
  },

  // Parse a verified Chapa v2 webhook payload. Amounts in v2 webhooks are
  // integer cents encoded as strings (for example "40000").
  parseWebhookEvent(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { supported: false, eventType: null, kind: 'ignored' };
    }

    const eventType = typeof payload.event === 'string' ? payload.event.slice(0, 100) : null;
    if (payload.webhook_type !== 'payment') {
      return { supported: false, eventType, kind: 'ignored' };
    }

    const status = typeof payload.status === 'string' ? payload.status.toLowerCase() : '';
    let kind = 'pending';
    if (eventType === 'payment.success' && status === 'success') {
      kind = 'success';
    } else if (
      ['payment.failed', 'payment.cancelled', 'payment.incomplete', 'payment.blocked'].includes(
        eventType
      )
    ) {
      kind = 'failed';
    } else if (eventType === 'payment.success' && status !== 'success') {
      kind = 'pending';
    }

    let amountCents = null;
    if (typeof payload.amount === 'string' && /^\d+$/.test(payload.amount.trim())) {
      amountCents = Number(payload.amount.trim());
    } else if (Number.isInteger(payload.amount)) {
      amountCents = payload.amount;
    }
    if (!Number.isSafeInteger(amountCents)) {
      amountCents = null;
    }

    return {
      supported: true,
      eventType,
      kind,
      status,
      currency:
        typeof payload.currency === 'string' ? payload.currency.toUpperCase() : null,
      amountCents,
      merchantReference:
        typeof payload.merchant_reference === 'string' ? payload.merchant_reference : null,
      gatewayReference:
        typeof payload.chapa_reference === 'string' ? payload.chapa_reference : null,
    };
  },
};
