import { createHttpError } from '../utils/httpError.js';
import {
  normalizePhone,
  normalizeRequiredText,
  parseId,
  parseIntegerQuery,
  requireObjectBody,
} from '../utils/validation.js';
import {
  createOrder,
  findOrderById,
  listOrders,
} from '../services/orderService.js';

function normalizeDeliveryInput(delivery) {
  if (!delivery || typeof delivery !== 'object' || Array.isArray(delivery)) {
    throw createHttpError(400, 'delivery is required and must be an object.');
  }

  const recipientName = normalizeRequiredText(
    delivery.recipientName,
    'delivery.recipientName',
    { min: 2, max: 150 }
  );

  if (typeof delivery.phone !== 'string' || delivery.phone.trim() === '') {
    throw createHttpError(400, 'delivery.phone is required.');
  }
  const phone = normalizePhone(delivery.phone);

  const address = normalizeRequiredText(delivery.address, 'delivery.address', {
    min: 5,
    max: 500,
  });

  let instructions = null;
  if (delivery.instructions !== undefined && delivery.instructions !== null) {
    if (typeof delivery.instructions !== 'string') {
      throw createHttpError(400, 'delivery.instructions must be a string.');
    }
    const trimmed = delivery.instructions.trim();
    if (trimmed.length > 500) {
      throw createHttpError(
        400,
        'delivery.instructions must not be longer than 500 characters.'
      );
    }
    instructions = trimmed === '' ? null : trimmed;
  }

  return { recipientName, phone, address, instructions };
}

export async function createOrderHandler(req, res) {
  const body = requireObjectBody(req.body);
  const delivery = normalizeDeliveryInput(body.delivery);

  // Only delivery data is read from the body. Prices, totals and customer id
  // always come from the database and the authenticated token.
  const result = await createOrder(req.customer.id, delivery);
  res.status(201).json(result);
}

export async function listOrdersHandler(req, res) {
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

  const result = await listOrders(req.customer.id, { page, limit });
  res.status(200).json(result);
}

export async function getOrderHandler(req, res) {
  const orderId = parseId(req.params.id, 'order id');

  const order = await findOrderById(req.customer.id, orderId);
  if (!order) {
    return res.status(404).json({
      error: { status: 404, message: 'Order not found.' },
    });
  }

  return res.status(200).json({ order });
}
