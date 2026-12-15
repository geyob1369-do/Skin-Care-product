import { pool } from '../config/database.js';

// Public product queries return available products only.
const PRODUCT_SELECT = `
  SELECT
    p.id,
    p.slug,
    p.name,
    p.description,
    p.price::text AS price,
    p.stock_quantity,
    p.rating::text AS rating,
    p.is_available,
    c.id AS category_id,
    c.name AS category_name,
    COALESCE(
      json_agg(
        json_build_object(
          'id', i.id,
          'imageUrl', i.image_url,
          'isPrimary', i.is_primary
        )
        ORDER BY i.is_primary DESC, i.id ASC
      ) FILTER (WHERE i.id IS NOT NULL),
      '[]'::json
    ) AS images
  FROM products p
  JOIN categories c ON c.id = p.category_id
  LEFT JOIN product_images i ON i.product_id = p.id
`;

const SORT_OPTIONS = {
  newest: 'p.created_at DESC, p.id DESC',
  price_asc: 'p.price ASC, p.id ASC',
  price_desc: 'p.price DESC, p.id ASC',
  rating_desc: 'p.rating DESC, p.id ASC',
  name_asc: 'p.name ASC, p.id ASC',
};

export const ALLOWED_SORTS = Object.freeze(Object.keys(SORT_OPTIONS));

function formatProduct(row) {
  const images = Array.isArray(row.images) ? row.images : [];
  const primary = images.find((image) => image.isPrimary) ?? images[0] ?? null;

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    price: Number(row.price),
    stockQuantity: row.stock_quantity,
    rating: Number(row.rating),
    isAvailable: row.is_available,
    category: {
      id: row.category_id,
      name: row.category_name,
    },
    images,
    imageUrl: primary ? primary.imageUrl : null,
  };
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

export async function listProducts({
  page = 1,
  limit = 12,
  category,
  search,
  sort = 'newest',
} = {}) {
  const conditions = ['p.is_available = TRUE'];
  const params = [];

  if (category) {
    if (/^\d+$/.test(category)) {
      params.push(Number(category));
      conditions.push(`p.category_id = $${params.length}`);
    } else {
      params.push(category.trim().toLowerCase());
      conditions.push(
        `(LOWER(c.name) = $${params.length}
          OR LOWER(REPLACE(c.name, ' ', '-')) = $${params.length})`
      );
    }
  }

  if (search) {
    params.push(`%${escapeLike(search)}%`);
    conditions.push(`p.name ILIKE $${params.length} ESCAPE '\\'`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;
  const orderBy = SORT_OPTIONS[sort];

  const countResult = await pool.query(
    `SELECT COUNT(*)::int AS total
     FROM products p
     JOIN categories c ON c.id = p.category_id
     ${whereClause}`,
    params
  );
  const total = countResult.rows[0].total;

  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;
  const rowsResult = await pool.query(
    `${PRODUCT_SELECT}
     ${whereClause}
     GROUP BY p.id, c.id
     ORDER BY ${orderBy}
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...params, limit, (page - 1) * limit]
  );

  return {
    products: rowsResult.rows.map(formatProduct),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function listFeaturedProducts(limit = 4) {
  const result = await pool.query(
    `${PRODUCT_SELECT}
     WHERE p.is_available = TRUE
     GROUP BY p.id, c.id
     ORDER BY p.rating DESC, p.id ASC
     LIMIT $1`,
    [limit]
  );

  return result.rows.map(formatProduct);
}

export async function findProduct(idOrSlug) {
  const isNumericId = /^\d+$/.test(idOrSlug);
  const result = await pool.query(
    `${PRODUCT_SELECT}
     WHERE p.is_available = TRUE
       AND ${isNumericId ? 'p.id = $1' : 'p.slug = $1'}
     GROUP BY p.id, c.id`,
    [isNumericId ? Number(idOrSlug) : idOrSlug]
  );

  if (result.rows.length === 0) {
    return null;
  }
  return formatProduct(result.rows[0]);
}
