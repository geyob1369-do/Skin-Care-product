import { createHttpError } from '../utils/httpError.js';
import {
  normalizeOptionalText,
  normalizePhone,
  normalizeRequiredText,
  parseId,
  requireBoolean,
  requireObjectBody,
} from '../utils/validation.js';
import {
  createAddress,
  deleteAddress,
  listAddresses,
  updateAddress,
} from '../services/addressService.js';

const CREATE_FIELDS = new Set([
  'label',
  'recipientName',
  'phone',
  'region',
  'city',
  'subcity',
  'woreda',
  'address',
  'instructions',
  'isDefault',
]);

const UPDATE_FIELDS = new Set([...CREATE_FIELDS]);

function normalizeDeliveryText(input, field, label, min, max) {
  return normalizeRequiredText(input[field], label, { min, max });
}

function normalizePhoneField(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw createHttpError(400, 'phone is required.');
  }
  const phone = normalizePhone(value);
  if (!phone) {
    throw createHttpError(400, 'phone is required.');
  }
  return phone;
}

function normalizeLabel(value) {
  if (value === undefined || value === null) return null;
  const text = normalizeOptionalText(value, 'label', { max: 50 });
  return text;
}

function normalizeCreateInput(body) {
  const input = requireObjectBody(body);
  const unknown = Object.keys(input).filter((key) => !CREATE_FIELDS.has(key));
  if (unknown.length > 0) {
    throw createHttpError(400, `Unknown field(s): ${unknown.join(', ')}.`);
  }
  return {
    label: normalizeLabel(input.label),
    recipientName: normalizeDeliveryText(input, 'recipientName', 'recipientName', 2, 150),
    phone: normalizePhoneField(input.phone),
    region: normalizeDeliveryText(input, 'region', 'region', 2, 100),
    city: normalizeDeliveryText(input, 'city', 'city', 2, 100),
    subcity: normalizeDeliveryText(input, 'subcity', 'subcity', 2, 100),
    woreda: normalizeDeliveryText(input, 'woreda', 'woreda', 2, 100),
    address: normalizeDeliveryText(input, 'address', 'address', 5, 500),
    instructions:
      input.instructions === undefined
        ? null
        : normalizeOptionalText(input.instructions, 'instructions', { max: 500 }),
    isDefault: input.isDefault === undefined ? false : requireBoolean(input.isDefault, 'isDefault'),
  };
}

function normalizeUpdateInput(body) {
  const input = requireObjectBody(body);
  const keys = Object.keys(input);
  if (keys.length === 0) {
    throw createHttpError(400, 'Provide at least one field to update.');
  }
  const unknown = keys.filter((key) => !UPDATE_FIELDS.has(key));
  if (unknown.length > 0) {
    throw createHttpError(400, `Unknown field(s): ${unknown.join(', ')}.`);
  }

  const updates = {};
  if (input.label !== undefined) updates.label = normalizeLabel(input.label);
  if (input.recipientName !== undefined) {
    updates.recipientName = normalizeDeliveryText(input, 'recipientName', 'recipientName', 2, 150);
  }
  if (input.phone !== undefined) updates.phone = normalizePhoneField(input.phone);
  if (input.region !== undefined) {
    updates.region = normalizeDeliveryText(input, 'region', 'region', 2, 100);
  }
  if (input.city !== undefined) {
    updates.city = normalizeDeliveryText(input, 'city', 'city', 2, 100);
  }
  if (input.subcity !== undefined) {
    updates.subcity = normalizeDeliveryText(input, 'subcity', 'subcity', 2, 100);
  }
  if (input.woreda !== undefined) {
    updates.woreda = normalizeDeliveryText(input, 'woreda', 'woreda', 2, 100);
  }
  if (input.address !== undefined) {
    updates.address = normalizeDeliveryText(input, 'address', 'address', 5, 500);
  }
  if (input.instructions !== undefined) {
    updates.instructions = normalizeOptionalText(input.instructions, 'instructions', { max: 500 });
  }
  if (input.isDefault !== undefined) {
    updates.isDefault = requireBoolean(input.isDefault, 'isDefault');
  }
  return updates;
}

export async function listAddressesHandler(req, res) {
  const result = await listAddresses(req.customer.id);
  res.status(200).json(result);
}

export async function createAddressHandler(req, res) {
  const input = normalizeCreateInput(req.body);
  const result = await createAddress(req.customer.id, input);
  res.status(201).json(result);
}

export async function updateAddressHandler(req, res) {
  const addressId = parseId(req.params.addressId, 'address id');
  const updates = normalizeUpdateInput(req.body);
  const result = await updateAddress(req.customer.id, addressId, updates);
  res.status(200).json(result);
}

export async function deleteAddressHandler(req, res) {
  const addressId = parseId(req.params.addressId, 'address id');
  const result = await deleteAddress(req.customer.id, addressId);
  res.status(200).json(result);
}
