import { createHttpError } from '../utils/httpError.js';
import {
  normalizeRequiredText,
  parseId,
  parseIntegerQuery,
  requireInteger,
  requireObjectBody,
} from '../utils/validation.js';
import {
  cancelPendingChapaAttempt,
  getPaymentForCustomer,
  getReceiptFile,
  initOnlinePayment,
  listActiveBankAccounts,
  listPayments,
  processPaymentWebhook,
  submitBankTransfer,
  uploadReceipt,
  verifyChapaPaymentForCustomer,
} from '../services/paymentService.js';
import { getPaymentProviderByName } from '../services/gateway/index.js';
import {
  completeSimulatedPayment,
  initiateSimulatedPayment,
} from '../services/simulatedPaymentService.js';

function normalizeBankTransferInput(body) {
  const input = requireObjectBody(body);
  const orderId = requireInteger(input.orderId, 'orderId');
  const bankName = normalizeRequiredText(input.bankName, 'bankName', { min: 2, max: 150 });
  const transactionReference = normalizeRequiredText(
    input.transactionReference,
    'transactionReference',
    { min: 3, max: 100 }
  );
  // amount and currency are never read from the request body.
  return { orderId, bankName, transactionReference };
}

export async function listBankAccountsHandler(req, res) {
  const result = await listActiveBankAccounts();
  res.status(200).json(result);
}

export async function submitBankTransferHandler(req, res) {
  const input = normalizeBankTransferInput(req.body);
  const result = await submitBankTransfer(req.customer.id, input);
  res.status(201).json(result);
}

export async function initOnlinePaymentHandler(req, res) {
  const body = requireObjectBody(req.body);
  const orderId = requireInteger(body.orderId, 'orderId');
  // amount and currency are never read from the request body. Only an
  // optional list of preferred payment method slugs is accepted.
  const preferredPaymentMethods = body.preferredPaymentMethods;
  const result = await initOnlinePayment(req.customer.id, orderId, {
    preferredPaymentMethods,
  });
  res.status(201).json(result);
}

// Chapa hosted checkout (test mode). Enabled payment methods come from the
// merchant's Chapa account (GET /v2/payments/methods) and are filtered to
// methods that can process ETB payments.
export async function getChapaMethodsHandler(req, res) {
  const provider = getPaymentProviderByName('chapa');
  if (!provider || !provider.isConfigured()) {
    return res.status(200).json({
      provider: 'chapa',
      configured: false,
      mode: 'test',
      methods: [],
    });
  }
  let methods;
  try {
    methods = await provider.fetchEnabledPaymentMethods();
  } catch (err) {
    console.error(`Chapa payment methods could not be loaded (${err?.code || 'unknown'}).`);
    throw createHttpError(502, 'Could not load Chapa payment methods. Please try again.');
  }
  return res.status(200).json({
    provider: 'chapa',
    configured: true,
    mode: 'test',
    currency: 'ETB',
    methods: methods.map((method) => ({
      slug: method.slug,
      name: method.name,
      logo: method.logo,
      isMobileMoney: method.isMobileMoney,
      minAmount: method.minAmountCents === null ? null : method.minAmountCents / 100,
      maxAmount: method.maxAmountCents === null ? null : method.maxAmountCents / 100,
    })),
  });
}

// Customer return flow: asks the server to verify the Chapa payment with
// Chapa. The payment becomes paid only when Chapa confirms amount, currency
// and reference. The app calls this after returning from the browser.
export async function verifyChapaPaymentHandler(req, res) {
  const paymentId = parseId(req.params.paymentId, 'payment id');
  const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (Object.keys(body).length > 0) {
    throw createHttpError(400, 'This endpoint does not accept a request body. Payment status is always verified with Chapa.');
  }
  const result = await verifyChapaPaymentForCustomer(req.customer.id, paymentId);
  res.status(200).json(result);
}

// Customer cancels a pending Chapa attempt (for example after closing the
// browser) so a new attempt can be started for the same order.
export async function cancelChapaPaymentHandler(req, res) {
  const paymentId = parseId(req.params.paymentId, 'payment id');
  const result = await cancelPendingChapaAttempt(req.customer.id, paymentId);
  res.status(200).json(result);
}

// SIMULATED PAYMENT (academic demonstration only). These endpoints never
// contact a bank or move real money.
export async function initiateSimulatedPaymentHandler(req, res) {
  const body = requireObjectBody(req.body);
  const orderId = requireInteger(body.orderId, 'orderId');
  const result = await initiateSimulatedPayment(req.customer.id, orderId);
  res.status(201).json(result);
}

export async function completeSimulatedPaymentHandler(req, res) {
  const paymentId = parseId(req.params.paymentId, 'payment id');
  const body = requireObjectBody(req.body);
  const unknown = Object.keys(body).filter((key) => key !== 'result');
  if (unknown.length > 0) {
    throw createHttpError(400, 'Only result can be provided.');
  }
  if (body.result !== 'success' && body.result !== 'failure') {
    throw createHttpError(400, 'result must be "success" or "failure".');
  }
  const result = await completeSimulatedPayment(req.customer.id, paymentId, {
    result: body.result,
  });
  res.status(200).json(result);
}

export async function uploadReceiptHandler(req, res) {
  const paymentId = parseId(req.params.paymentId, 'payment id');
  if (!req.file) {
    throw createHttpError(400, 'Receipt image is required (multipart field "receipt").');
  }
  const result = await uploadReceipt(req.customer.id, paymentId, req.file);
  res.status(200).json(result);
}

export async function getReceiptHandler(req, res) {
  const paymentId = parseId(req.params.paymentId, 'payment id');
  const file = await getReceiptFile(req.customer.id, paymentId);

  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="receipt-${paymentId}.${file.extension}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).send(file.buffer);
}

export async function getPaymentHandler(req, res) {
  const paymentId = parseId(req.params.paymentId, 'payment id');
  const payment = await getPaymentForCustomer(req.customer.id, paymentId);
  if (!payment) {
    return res.status(404).json({
      error: { status: 404, message: 'Payment not found.' },
    });
  }
  return res.status(200).json({ payment });
}

export async function listPaymentsHandler(req, res) {
  const page = parseIntegerQuery(req.query.page, 'page', {
    fallback: 1,
    min: 1,
    max: 1000000,
  });
  const limit = parseIntegerQuery(req.query.limit, 'limit', {
    fallback: 10,
    min: 1,
    max: 100,
  });
  const result = await listPayments(req.customer.id, { page, limit });
  res.status(200).json(result);
}

// Public webhook endpoint: no JWT. Authenticity is proven only by the
// provider-specific signature over the exact raw request body.
export async function webhookHandler(req, res) {
  const result = await processPaymentWebhook(req.params.provider, {
    rawBody: req.rawBody,
    headers: req.headers,
  });
  res.status(200).json(result);
}
