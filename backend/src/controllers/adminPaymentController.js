import { createHttpError } from '../utils/httpError.js';
import {
  normalizeRequiredText,
  parseId,
  parseIntegerQuery,
  requireObjectBody,
  singleQueryValue,
} from '../utils/validation.js';
import {
  getAdminPaymentById,
  getAdminReceiptFile,
  listAdminPayments,
  listPaymentsAwaitingReview,
} from '../services/adminPaymentService.js';
import {
  approveManualPayment,
  rejectManualPayment,
  verifyChapaPaymentForAdmin,
} from '../services/paymentService.js';

const PAYMENT_STATUSES = [
  'pending',
  'submitted',
  'under_review',
  'paid',
  'failed',
  'rejected',
  'refunded',
];
const PAYMENT_METHODS = ['bank_transfer', 'online_gateway'];
const PAYMENT_PROVIDERS = ['simulated', 'chapa'];

export async function listAdminPaymentsHandler(req, res) {
  const page = parseIntegerQuery(req.query.page, 'page', {
    fallback: 1,
    min: 1,
    max: 1000000,
  });
  const limit = parseIntegerQuery(req.query.limit, 'limit', {
    fallback: 20,
    min: 1,
    max: 100,
  });
  const statusRaw = singleQueryValue(req.query.status, 'status')?.trim().toLowerCase() || '';
  const methodRaw = singleQueryValue(req.query.paymentMethod, 'paymentMethod')?.trim().toLowerCase() || '';
  const providerRaw = singleQueryValue(req.query.provider, 'provider')?.trim().toLowerCase() || '';
  const search = singleQueryValue(req.query.search, 'search')?.trim() || undefined;

  if (statusRaw && !PAYMENT_STATUSES.includes(statusRaw)) {
    throw createHttpError(400, `Query parameter "status" must be one of: ${PAYMENT_STATUSES.join(', ')}.`);
  }
  if (methodRaw && !PAYMENT_METHODS.includes(methodRaw)) {
    throw createHttpError(400, `Query parameter "paymentMethod" must be one of: ${PAYMENT_METHODS.join(', ')}.`);
  }
  if (providerRaw && !PAYMENT_PROVIDERS.includes(providerRaw)) {
    throw createHttpError(400, `Query parameter "provider" must be one of: ${PAYMENT_PROVIDERS.join(', ')}.`);
  }

  const result = await listAdminPayments({
    page,
    limit,
    status: statusRaw || undefined,
    paymentMethod: methodRaw || undefined,
    provider: providerRaw || undefined,
    search,
  });
  res.status(200).json(result);
}

export async function listAwaitingReviewPaymentsHandler(req, res) {
  const page = parseIntegerQuery(req.query.page, 'page', {
    fallback: 1,
    min: 1,
    max: 1000000,
  });
  const limit = parseIntegerQuery(req.query.limit, 'limit', {
    fallback: 20,
    min: 1,
    max: 100,
  });

  const statusRaw = singleQueryValue(req.query.status, 'status');
  let status;
  if (statusRaw !== undefined && statusRaw.trim() !== '') {
    status = statusRaw.trim().toLowerCase();
    if (!['submitted', 'under_review'].includes(status)) {
      throw createHttpError(
        400,
        'Query parameter "status" must be "submitted" or "under_review".'
      );
    }
  }

  const result = await listPaymentsAwaitingReview({ page, limit, status });
  res.status(200).json(result);
}

export async function getAdminPaymentHandler(req, res) {
  const id = parseId(req.params.id, 'payment id');
  const payment = await getAdminPaymentById(id);
  if (!payment) {
    return res.status(404).json({
      error: { status: 404, message: 'Payment not found.' },
    });
  }
  return res.status(200).json({ payment });
}

export async function getAdminReceiptHandler(req, res) {
  const id = parseId(req.params.id, 'payment id');
  const file = await getAdminReceiptFile(id, req.admin.id, { ipAddress: req.ip });

  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `inline; filename="receipt-${id}.${file.extension}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).send(file.buffer);
}

export async function approveAdminPaymentHandler(req, res) {
  const id = parseId(req.params.id, 'payment id');
  const result = await approveManualPayment(id, req.admin.id, {
    ipAddress: req.ip,
  });
  const payment = await getAdminPaymentById(id);
  res.status(200).json({
    outcome: result.outcome,
    ...(result.issueType ? { issueType: result.issueType } : {}),
    payment,
  });
}

// Provider-backed verification for Chapa payments. Admins cannot mark a Chapa
// transaction paid manually: this endpoint asks Chapa's verify endpoint and
// applies the verified result through the same rules as webhooks.
export async function verifyChapaAdminPaymentHandler(req, res) {
  const id = parseId(req.params.id, 'payment id');
  const result = await verifyChapaPaymentForAdmin(id, req.admin.id, {
    ipAddress: req.ip,
  });
  const payment = await getAdminPaymentById(id);
  res.status(200).json({
    outcome: result.outcome,
    ...(result.issueType ? { issueType: result.issueType } : {}),
    ...(result.reason ? { reason: result.reason } : {}),
    payment,
  });
}

export async function rejectAdminPaymentHandler(req, res) {
  const id = parseId(req.params.id, 'payment id');
  const body = requireObjectBody(req.body);
  if (Object.keys(body).some((key) => key !== 'reason')) {
    throw createHttpError(400, 'Only reason can be provided.');
  }
  const reason = normalizeRequiredText(body.reason, 'reason', { min: 2, max: 500 });

  await rejectManualPayment(id, reason, req.admin.id, { ipAddress: req.ip });
  const payment = await getAdminPaymentById(id);
  res.status(200).json({ payment });
}
