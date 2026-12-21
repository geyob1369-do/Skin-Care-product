import { createHttpError } from '../utils/httpError.js';
import {
  normalizeOptionalText,
  normalizePrice,
  normalizeRating,
  normalizeRequiredText,
  normalizeSlug,
  parseId,
  parseIntegerQuery,
  requireBoolean,
  requireInteger,
  requireObjectBody,
  singleQueryValue,
} from '../utils/validation.js';
import { parseBooleanQuery } from '../utils/adminValidation.js';
import {
  adjustAdminProductStock,
  createAdminProduct,
  deleteAdminProduct,
  getAdminProductById,
  listAdminProducts,
  listInventoryAdjustments,
  setAdminProductAvailability,
  updateAdminProduct,
} from '../services/adminProductService.js';

const CREATE_FIELDS = new Set([
  'name',
  'slug',
  'description',
  'price',
  'stockQuantity',
  'categoryId',
  'rating',
  'isAvailable',
]);
const UPDATE_FIELDS = new Set(['name', 'slug', 'description', 'price', 'categoryId', 'rating']);

export async function listAdminProductsHandler(req, res) {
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
  const categoryId = parseIntegerQuery(req.query.categoryId, 'categoryId', {
    fallback: undefined,
    min: 1,
    max: 2147483647,
  });
  const isAvailable = parseBooleanQuery(
    singleQueryValue(req.query.isAvailable, 'isAvailable'),
    'isAvailable'
  );

  const result = await listAdminProducts({ page, limit, search, categoryId, isAvailable });
  res.status(200).json(result);
}

export async function getAdminProductHandler(req, res) {
  const id = parseId(req.params.id, 'product id');
  const product = await getAdminProductById(id);
  if (!product) {
    return res.status(404).json({
      error: { status: 404, message: 'Product not found.' },
    });
  }
  return res.status(200).json({ product });
}

export async function createAdminProductHandler(req, res) {
  const body = requireObjectBody(req.body);
  const unknown = Object.keys(body).filter((key) => !CREATE_FIELDS.has(key));
  if (unknown.length > 0) {
    throw createHttpError(400, `Unknown field(s): ${unknown.join(', ')}.`);
  }

  const input = {
    name: normalizeRequiredText(body.name, 'name', { min: 2, max: 150 }),
    slug: body.slug === undefined ? undefined : normalizeSlug(body.slug, 'slug'),
    description:
      body.description === undefined
        ? null
        : normalizeOptionalText(body.description, 'description', { max: 5000 }),
    price: normalizePrice(body.price, 'price'),
    stockQuantity: requireInteger(body.stockQuantity, 'stockQuantity', { min: 0 }),
    categoryId: requireInteger(body.categoryId, 'categoryId'),
    rating:
      body.rating === undefined ? undefined : normalizeRating(body.rating, 'rating'),
    isAvailable:
      body.isAvailable === undefined
        ? undefined
        : requireBoolean(body.isAvailable, 'isAvailable'),
  };

  const result = await createAdminProduct(input, req.admin.id, { ipAddress: req.ip });
  res.status(201).json(result);
}

export async function updateAdminProductHandler(req, res) {
  const id = parseId(req.params.id, 'product id');
  const body = requireObjectBody(req.body);
  const keys = Object.keys(body);
  if (keys.length === 0) {
    throw createHttpError(400, 'Provide at least one field to update.');
  }
  if (Object.prototype.hasOwnProperty.call(body, 'stockQuantity')) {
    throw createHttpError(400, 'Stock quantity must be updated through the stock endpoint.');
  }
  if (Object.prototype.hasOwnProperty.call(body, 'isAvailable')) {
    throw createHttpError(
      400,
      'Product availability must be changed through the status endpoint.'
    );
  }
  if (keys.some((key) => !UPDATE_FIELDS.has(key))) {
    throw createHttpError(
      400,
      'Only name, slug, description, price, categoryId and rating can be updated.'
    );
  }

  const updates = {};
  if (body.name !== undefined) {
    updates.name = normalizeRequiredText(body.name, 'name', { min: 2, max: 150 });
  }
  if (body.slug !== undefined) {
    updates.slug = normalizeSlug(body.slug, 'slug');
  }
  if (body.description !== undefined) {
    updates.description = normalizeOptionalText(body.description, 'description', {
      max: 5000,
    });
  }
  if (body.price !== undefined) {
    updates.price = normalizePrice(body.price, 'price');
  }
  if (body.categoryId !== undefined) {
    updates.categoryId = requireInteger(body.categoryId, 'categoryId');
  }
  if (body.rating !== undefined) {
    updates.rating = normalizeRating(body.rating, 'rating');
  }

  const result = await updateAdminProduct(id, updates, req.admin.id, {
    ipAddress: req.ip,
  });
  res.status(200).json(result);
}

export async function deleteAdminProductHandler(req, res) {
  const id = parseId(req.params.id, 'product id');
  const result = await deleteAdminProduct(id, req.admin.id, { ipAddress: req.ip });
  res.status(200).json(result);
}

export async function setAdminProductStatusHandler(req, res) {
  const id = parseId(req.params.id, 'product id');
  const body = requireObjectBody(req.body);
  if (Object.keys(body).some((key) => key !== 'isAvailable')) {
    throw createHttpError(400, 'Only isAvailable can be updated.');
  }
  const isAvailable = requireBoolean(body.isAvailable, 'isAvailable');

  const result = await setAdminProductAvailability(id, isAvailable, req.admin.id, {
    ipAddress: req.ip,
  });
  res.status(200).json(result);
}

export async function adjustAdminProductStockHandler(req, res) {
  const id = parseId(req.params.id, 'product id');
  const body = requireObjectBody(req.body);
  const allowed = new Set(['newQuantity', 'reason']);
  if (Object.keys(body).some((key) => !allowed.has(key))) {
    throw createHttpError(400, 'Only newQuantity and reason can be provided.');
  }
  const newQuantity = requireInteger(body.newQuantity, 'newQuantity', { min: 0 });
  const reason = normalizeRequiredText(body.reason, 'reason', { min: 2, max: 500 });

  const result = await adjustAdminProductStock(
    id,
    { newQuantity, reason },
    req.admin.id,
    { ipAddress: req.ip }
  );
  res.status(200).json(result);
}

export async function listInventoryAdjustmentsHandler(req, res) {
  const id = parseId(req.params.id, 'product id');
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

  const result = await listInventoryAdjustments(id, { page, limit });
  res.status(200).json(result);
}
