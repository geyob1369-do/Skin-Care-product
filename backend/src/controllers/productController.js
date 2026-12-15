import {
  ALLOWED_SORTS,
  findProduct,
  listFeaturedProducts,
  listProducts,
} from '../services/productService.js';

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function singleQueryValue(value, name) {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw badRequest(`Query parameter "${name}" must be a single value.`);
  }
  return value;
}

function parseIntegerQuery(value, name, { fallback, min, max }) {
  const raw = singleQueryValue(value, name);
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  if (!/^\d+$/.test(raw.trim())) {
    throw badRequest(`Query parameter "${name}" must be an integer.`);
  }
  const parsed = Number(raw.trim());
  if (parsed < min || parsed > max) {
    throw badRequest(
      `Query parameter "${name}" must be between ${min} and ${max}.`
    );
  }
  return parsed;
}

export async function getProducts(req, res) {
  const page = parseIntegerQuery(req.query.page, 'page', {
    fallback: 1,
    min: 1,
    max: 1000000,
  });
  const limit = parseIntegerQuery(req.query.limit, 'limit', {
    fallback: 12,
    min: 1,
    max: 100,
  });

  const categoryRaw = singleQueryValue(req.query.category, 'category');
  const category = categoryRaw?.trim() || undefined;

  const searchRaw = singleQueryValue(req.query.search, 'search');
  const search = searchRaw?.trim() || undefined;

  const sortRaw = singleQueryValue(req.query.sort, 'sort');
  const sort = sortRaw?.trim().toLowerCase() || 'newest';
  if (!ALLOWED_SORTS.includes(sort)) {
    throw badRequest(
      `Query parameter "sort" must be one of: ${ALLOWED_SORTS.join(', ')}.`
    );
  }

  const result = await listProducts({ page, limit, category, search, sort });
  res.status(200).json(result);
}

export async function getProductById(req, res) {
  const product = await findProduct(req.params.id);

  if (!product) {
    return res.status(404).json({
      error: {
        status: 404,
        message: 'Product not found.',
      },
    });
  }

  return res.status(200).json({ product });
}

export async function getFeaturedProducts(req, res) {
  const limit = parseIntegerQuery(req.query.limit, 'limit', {
    fallback: 4,
    min: 1,
    max: 50,
  });

  const products = await listFeaturedProducts(limit);
  res.status(200).json({ products });
}
