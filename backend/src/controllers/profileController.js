import { createHttpError } from '../utils/httpError.js';
import {
  normalizeFullName,
  normalizePhone,
  requireObjectBody,
} from '../utils/validation.js';
import {
  findCustomerById,
  updateCustomerProfile,
} from '../services/customerService.js';

const ALLOWED_PROFILE_FIELDS = new Set(['fullName', 'phone']);

export async function getMe(req, res) {
  const customer = await findCustomerById(req.customer.id);

  if (!customer) {
    return res.status(401).json({
      error: { status: 401, message: 'Authentication required.' },
    });
  }

  return res.status(200).json({ customer });
}

export async function updateMe(req, res) {
  const body = requireObjectBody(req.body);

  // Reject any field other than fullName and phone (for example id, email,
  // password or role). Customers cannot change those through this endpoint.
  const keys = Object.keys(body);
  if (keys.length === 0) {
    throw createHttpError(400, 'Provide fullName or phone to update.');
  }
  if (keys.some((key) => !ALLOWED_PROFILE_FIELDS.has(key))) {
    throw createHttpError(400, 'Only fullName and phone can be updated.');
  }

  const updates = {};
  if (Object.prototype.hasOwnProperty.call(body, 'fullName')) {
    updates.fullName = normalizeFullName(body.fullName);
  }
  if (Object.prototype.hasOwnProperty.call(body, 'phone')) {
    updates.phone = normalizePhone(body.phone);
  }

  const customer = await updateCustomerProfile(req.customer.id, updates);

  if (!customer) {
    return res.status(401).json({
      error: { status: 401, message: 'Authentication required.' },
    });
  }

  return res.status(200).json({ customer });
}
