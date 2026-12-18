import { createHttpError } from '../utils/httpError.js';
import {
  normalizeOptionalText,
  parseId,
  parseIntegerQuery,
  requireObjectBody,
  singleQueryValue,
} from '../utils/validation.js';
import {
  ORDER_SORTS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  getAdminOrderById,
  getAdminOrderPaymentsForOrder,
  listAdminOrders,
  updateAdminOrderStatus,
} from '../services/adminOrderService.js';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function parseDateQuery(value, name) {
  const raw = singleQueryValue(value, name);
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const text = raw.trim();
  if (!DATE_PATTERN.test(text)) {
    throw createHttpError(
      400,
      `Query parameter "${name}" must be a date in YYYY-MM-DD format.`
    );
  }
  const parsed = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw createHttpError(400, `Query parameter "${name}" must be a valid date.`);
  }
  return text;
}

function parseEnumQuery(value, name, allowed, hint) {
  const raw = singleQueryValue(value, name);
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  if (!allowed.includes(normalized)) {
    throw createHttpError(400, `Query parameter "${name}" must be ${hint}.`);
  }
  return normalized;
}

export async function listAdminOrdersHandler(req, res) {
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
  const searchRaw = singleQueryValue(req.query.search, 'search');
  const search = searchRaw?.trim() || undefined;
  const status = parseEnumQuery(
    req.query.status,
    'status',
    ORDER_STATUSES,
    `one of ${ORDER_STATUSES.join(', ')}`
  );
  const paymentStatus = parseEnumQuery(
    req.query.paymentStatus,
    'paymentStatus',
    PAYMENT_STATUSES,
    `one of ${PAYMENT_STATUSES.join(', ')}`
  );
  const paymentMethod = parseEnumQuery(
    req.query.paymentMethod,
    'paymentMethod',
    PAYMENT_METHODS,
    `one of ${PAYMENT_METHODS.join(', ')}`
  );
  const dateFrom = parseDateQuery(req.query.dateFrom, 'dateFrom');
  const dateTo = parseDateQuery(req.query.dateTo, 'dateTo');
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw createHttpError(400, 'dateFrom must not be after dateTo.');
  }
  const sort = parseEnumQuery(
    req.query.sort,
    'sort',
    ORDER_SORTS,
    '"newest" or "oldest"'
  ) ?? 'newest';

  const result = await listAdminOrders({
    page,
    limit,
    search,
    status,
    paymentStatus,
    paymentMethod,
    dateFrom,
    dateTo,
    sort,
  });
  res.status(200).json(result);
}

export async function getAdminOrderHandler(req, res) {
  const orderId = parseId(req.params.orderId, 'order id');
  const order = await getAdminOrderById(orderId);
  if (!order) {
    return res.status(404).json({
      error: { status: 404, message: 'Order not found.' },
    });
  }
  return res.status(200).json({ order });
}

export async function getAdminOrderPaymentsHandler(req, res) {
  const orderId = parseId(req.params.orderId, 'order id');
  const result = await getAdminOrderPaymentsForOrder(orderId);
  res.status(200).json(result);
}

export async function updateAdminOrderStatusHandler(req, res) {
  const orderId = parseId(req.params.orderId, 'order id');
  const body = requireObjectBody(req.body);
  const allowedFields = new Set(['status', 'reason']);
  const unknown = Object.keys(body).filter((key) => !allowedFields.has(key));
  if (unknown.length > 0) {
    throw createHttpError(400, `Unknown field(s): ${unknown.join(', ')}.`);
  }
  if (typeof body.status !== 'string' || body.status.trim() === '') {
    throw createHttpError(400, 'status is required.');
  }
  const status = body.status.trim().toLowerCase();
  if (!ORDER_STATUSES.includes(status)) {
    throw createHttpError(
      400,
      `status must be one of ${ORDER_STATUSES.join(', ')}.`
    );
  }
  const reason =
    body.reason === undefined
      ? null
      : normalizeOptionalText(body.reason, 'reason', { max: 500 });

  const order = await updateAdminOrderStatus(
    orderId,
    { status, reason },
    req.admin.id,
    { ipAddress: req.ip }
  );
  res.status(200).json({ order });
}
