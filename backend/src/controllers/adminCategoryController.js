import { createHttpError } from '../utils/httpError.js';
import {
  normalizeOptionalText,
  normalizeRequiredText,
  parseId,
  requireObjectBody,
} from '../utils/validation.js';
import {
  createAdminCategory,
  deleteAdminCategory,
  getAdminCategoryById,
  listAdminCategories,
  updateAdminCategory,
} from '../services/adminCategoryService.js';

const FIELDS = new Set(['name', 'description', 'imageUrl']);

function normalizeImageUrl(value) {
  if (value === undefined || value === null) return null;
  const text = normalizeOptionalText(value, 'imageUrl', { max: 1000 });
  if (text === null) return null;
  if (!/^https?:\/\/[^\s]+$/i.test(text)) {
    throw createHttpError(400, 'imageUrl must be an http(s) URL.');
  }
  return text;
}

export async function listAdminCategoriesHandler(req, res) {
  const result = await listAdminCategories();
  res.status(200).json(result);
}

export async function getAdminCategoryHandler(req, res) {
  const id = parseId(req.params.id, 'category id');
  const category = await getAdminCategoryById(id);
  if (!category) {
    return res.status(404).json({ error: { status: 404, message: 'Category not found.' } });
  }
  return res.status(200).json({ category });
}

export async function createAdminCategoryHandler(req, res) {
  const body = requireObjectBody(req.body);
  const unknown = Object.keys(body).filter((key) => !FIELDS.has(key));
  if (unknown.length > 0) {
    throw createHttpError(400, `Unknown field(s): ${unknown.join(', ')}.`);
  }
  const input = {
    name: normalizeRequiredText(body.name, 'name', { min: 2, max: 100 }),
    description:
      body.description === undefined
        ? null
        : normalizeOptionalText(body.description, 'description', { max: 1000 }),
    imageUrl: normalizeImageUrl(body.imageUrl),
  };
  const result = await createAdminCategory(input, req.admin.id, { ipAddress: req.ip });
  res.status(201).json(result);
}

export async function updateAdminCategoryHandler(req, res) {
  const id = parseId(req.params.id, 'category id');
  const body = requireObjectBody(req.body);
  const keys = Object.keys(body);
  if (keys.length === 0) {
    throw createHttpError(400, 'Provide at least one field to update.');
  }
  const unknown = keys.filter((key) => !FIELDS.has(key));
  if (unknown.length > 0) {
    throw createHttpError(400, `Only name, description and imageUrl can be updated.`);
  }
  const updates = {};
  if (body.name !== undefined) {
    updates.name = normalizeRequiredText(body.name, 'name', { min: 2, max: 100 });
  }
  if (body.description !== undefined) {
    updates.description = normalizeOptionalText(body.description, 'description', { max: 1000 });
  }
  if (body.imageUrl !== undefined) {
    updates.imageUrl = normalizeImageUrl(body.imageUrl);
  }
  const result = await updateAdminCategory(id, updates, req.admin.id, { ipAddress: req.ip });
  res.status(200).json(result);
}

export async function deleteAdminCategoryHandler(req, res) {
  const id = parseId(req.params.id, 'category id');
  const result = await deleteAdminCategory(id, req.admin.id, { ipAddress: req.ip });
  res.status(200).json(result);
}
