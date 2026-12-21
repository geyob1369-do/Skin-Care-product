import crypto from 'node:crypto';
import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { logAdminAction } from './auditService.js';
import { removeProductImageByKey, storageKeyFromImageUrl } from './productImageStorage.js';

const PRODUCT_ADMIN_SELECT = `
  SELECT
    p.id,
    p.slug,
    p.name,
    p.description,
    p.price::text AS price,
    p.stock_quantity,
    p.rating::text AS rating,
    p.is_available,
    p.created_at,
    p.updated_at,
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

const FIELD_MAP = {
  name: 'name',
  slug: 'slug',
  description: 'description',
  price: 'price',
  categoryId: 'category_id',
  rating: 'rating',
};

function formatAdminProduct(row) {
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function formatAdjustment(row) {
  return {
    id: row.id,
    productId: row.product_id,
    admin: {
      id: row.admin_id,
      fullName: row.admin_full_name,
      email: row.admin_email,
    },
    previousQuantity: row.previous_quantity,
    newQuantity: row.new_quantity,
    reason: row.reason,
    createdAt: row.created_at,
  };
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, '\\$&');
}

function slugifyName(name) {
  const base = String(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || `product-${Date.now().toString(36)}`;
}

async function resolveUniqueSlug(client, baseSlug) {
  let suffix = 1;
  let candidate = baseSlug.slice(0, 100);
  // Loop a bounded number of times; fall back to a random suffix if needed.
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const existing = await client.query('SELECT 1 FROM products WHERE slug = $1', [candidate]);
    if (existing.rows.length === 0) {
      return candidate;
    }
    suffix += 1;
    const suffixText = `-${suffix}`;
    candidate = `${baseSlug.slice(0, 100 - suffixText.length)}${suffixText}`;
  }
  const randomSuffix = crypto.randomBytes(4).toString('hex');
  return `${baseSlug.slice(0, 100 - randomSuffix.length - 1)}-${randomSuffix}`;
}

export async function listAdminProducts({ page, limit, search, categoryId, isAvailable }) {
  const conditions = [];
  const params = [];

  if (categoryId !== undefined) {
    params.push(categoryId);
    conditions.push(`p.category_id = $${params.length}`);
  }
  if (isAvailable !== undefined) {
    params.push(isAvailable);
    conditions.push(`p.is_available = $${params.length}`);
  }
  if (search) {
    params.push(`%${escapeLike(search)}%`);
    conditions.push(`p.name ILIKE $${params.length} ESCAPE '\\'`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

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
  const result = await pool.query(
    `${PRODUCT_ADMIN_SELECT}
     ${whereClause}
     GROUP BY p.id, c.id
     ORDER BY p.created_at DESC, p.id DESC
     LIMIT $${limitParam} OFFSET $${offsetParam}`,
    [...params, limit, (page - 1) * limit]
  );

  return {
    products: result.rows.map(formatAdminProduct),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getAdminProductById(id) {
  const result = await pool.query(
    `${PRODUCT_ADMIN_SELECT}
     WHERE p.id = $1
     GROUP BY p.id, c.id`,
    [id]
  );
  return result.rows.length === 0 ? null : formatAdminProduct(result.rows[0]);
}

export async function createAdminProduct(input, adminId, { ipAddress = null } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const categoryResult = await client.query(
      'SELECT id FROM categories WHERE id = $1',
      [input.categoryId]
    );
    if (categoryResult.rows.length === 0) {
      throw createHttpError(400, 'Category not found.');
    }

    let slug;
    if (input.slug !== undefined) {
      const duplicate = await client.query('SELECT 1 FROM products WHERE slug = $1', [input.slug]);
      if (duplicate.rows.length > 0) {
        throw createHttpError(409, 'A product with this slug already exists.');
      }
      slug = input.slug;
    } else {
      slug = await resolveUniqueSlug(client, slugifyName(input.name));
    }

    const isAvailable = input.isAvailable ?? true;
    const rating = input.rating ?? '0.0';

    const insertResult = await client.query(
      `INSERT INTO products (
         slug, name, description, price, stock_quantity, category_id, rating, is_available
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id`,
      [
        slug,
        input.name,
        input.description ?? null,
        input.price,
        input.stockQuantity,
        input.categoryId,
        rating,
        isAvailable,
      ]
    );
    const productId = insertResult.rows[0].id;

    await logAdminAction(client, {
      adminId,
      action: 'product.create',
      entityType: 'product',
      entityId: productId,
      details: {
        slug,
        name: input.name,
        price: input.price,
        stockQuantity: input.stockQuantity,
        categoryId: input.categoryId,
        rating,
        isAvailable,
      },
      ipAddress,
    });

    await client.query('COMMIT');
    const product = await getAdminProductById(productId);
    return { product };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      throw createHttpError(409, 'A product with this slug already exists.');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function updateAdminProduct(id, updates, adminId, { ipAddress = null } = {}) {
  const keys = Object.keys(updates);
  if (keys.length === 0) {
    throw createHttpError(400, 'No product fields to update.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingResult = await client.query(
      'SELECT id, slug FROM products WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Product not found.');
    }
    const existing = existingResult.rows[0];

    if (updates.categoryId !== undefined) {
      const categoryResult = await client.query(
        'SELECT id FROM categories WHERE id = $1',
        [updates.categoryId]
      );
      if (categoryResult.rows.length === 0) {
        throw createHttpError(400, 'Category not found.');
      }
    }

    if (updates.slug !== undefined && updates.slug !== existing.slug) {
      const duplicate = await client.query(
        'SELECT 1 FROM products WHERE slug = $1 AND id <> $2',
        [updates.slug, id]
      );
      if (duplicate.rows.length > 0) {
        throw createHttpError(409, 'A product with this slug already exists.');
      }
    }

    const assignments = [];
    const params = [];
    for (const key of keys) {
      params.push(updates[key]);
      assignments.push(`${FIELD_MAP[key]} = $${params.length}`);
    }
    params.push(id);

    await client.query(
      `UPDATE products
       SET ${assignments.join(', ')}
       WHERE id = $${params.length}`,
      params
    );

    await logAdminAction(client, {
      adminId,
      action: 'product.update',
      entityType: 'product',
      entityId: id,
      details: { changedFields: keys },
      ipAddress,
    });

    await client.query('COMMIT');
    const product = await getAdminProductById(id);
    return { product };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      throw createHttpError(409, 'A product with this slug already exists.');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function setAdminProductAvailability(
  id,
  isAvailable,
  adminId,
  { ipAddress = null } = {}
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingResult = await client.query(
      'SELECT id, is_available FROM products WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Product not found.');
    }
    const existing = existingResult.rows[0];

    if (existing.is_available !== isAvailable) {
      await client.query(
        'UPDATE products SET is_available = $2 WHERE id = $1',
        [id, isAvailable]
      );
      await logAdminAction(client, {
        adminId,
        action: isAvailable ? 'product.activate' : 'product.deactivate',
        entityType: 'product',
        entityId: id,
        details: { isAvailable },
        ipAddress,
      });
    }

    await client.query('COMMIT');
    const product = await getAdminProductById(id);
    return { product };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function adjustAdminProductStock(
  id,
  { newQuantity, reason },
  adminId,
  { ipAddress = null } = {}
) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingResult = await client.query(
      'SELECT id, stock_quantity FROM products WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Product not found.');
    }
    const previousQuantity = existingResult.rows[0].stock_quantity;
    if (newQuantity === previousQuantity) {
      throw createHttpError(400, 'New stock quantity must be different from the current quantity.');
    }

    await client.query(
      'UPDATE products SET stock_quantity = $2 WHERE id = $1',
      [id, newQuantity]
    );

    const adjustmentResult = await client.query(
      `INSERT INTO inventory_adjustments
         (product_id, admin_id, previous_quantity, new_quantity, reason)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, product_id, admin_id, previous_quantity, new_quantity, reason, created_at`,
      [id, adminId, previousQuantity, newQuantity, reason]
    );
    const adjustment = adjustmentResult.rows[0];

    await logAdminAction(client, {
      adminId,
      action: 'inventory.adjust',
      entityType: 'product',
      entityId: id,
      details: {
        adjustmentId: adjustment.id,
        previousQuantity,
        newQuantity,
        reason,
      },
      ipAddress,
    });

    await client.query('COMMIT');

    const adminResult = await pool.query(
      'SELECT id, full_name, email FROM admins WHERE id = $1',
      [adminId]
    );
    const adminRow = adminResult.rows[0];
    const formattedAdjustment = formatAdjustment({
      ...adjustment,
      admin_full_name: adminRow?.full_name ?? null,
      admin_email: adminRow?.email ?? null,
    });
    const product = await getAdminProductById(id);
    return { product, adjustment: formattedAdjustment };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Deletes a product. Order item rows keep their product-name, price and
// quantity snapshots (order_items.product_id becomes NULL through the FK), so
// past orders stay complete. Cart lines and product images are removed.
export async function deleteAdminProduct(id, adminId, { ipAddress = null } = {}) {
  const client = await pool.connect();
  let imageKeys = [];
  try {
    await client.query('BEGIN');
    const existingResult = await client.query(
      'SELECT id, name, slug FROM products WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (existingResult.rows.length === 0) {
      throw createHttpError(404, 'Product not found.');
    }
    const existing = existingResult.rows[0];

    const imagesResult = await client.query(
      'SELECT image_url FROM product_images WHERE product_id = $1',
      [id]
    );
    imageKeys = imagesResult.rows
      .map((row) => storageKeyFromImageUrl(row.image_url))
      .filter(Boolean);

    // Inventory adjustment rows reference the product with ON DELETE RESTRICT.
    await client.query('DELETE FROM inventory_adjustments WHERE product_id = $1', [id]);
    await client.query('DELETE FROM products WHERE id = $1', [id]);

    await logAdminAction(client, {
      adminId,
      action: 'product.delete',
      entityType: 'product',
      entityId: id,
      details: { name: existing.name, slug: existing.slug },
      ipAddress,
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23503') {
      throw createHttpError(
        409,
        'This product is still used by other records and cannot be deleted. Deactivate it instead.'
      );
    }
    throw err;
  } finally {
    client.release();
  }

  for (const key of imageKeys) {
    await removeProductImageByKey(key);
  }
  return { deleted: true, id };
}

export async function listInventoryAdjustments(productId, { page, limit }) {
  const productResult = await pool.query('SELECT 1 FROM products WHERE id = $1', [productId]);
  if (productResult.rows.length === 0) {
    throw createHttpError(404, 'Product not found.');
  }

  const countResult = await pool.query(
    'SELECT COUNT(*)::int AS total FROM inventory_adjustments WHERE product_id = $1',
    [productId]
  );
  const total = countResult.rows[0].total;

  const result = await pool.query(
    `SELECT
       ia.id,
       ia.product_id,
       ia.previous_quantity,
       ia.new_quantity,
       ia.reason,
       ia.created_at,
       a.id AS admin_id,
       a.full_name AS admin_full_name,
       a.email AS admin_email
     FROM inventory_adjustments ia
     JOIN admins a ON a.id = ia.admin_id
     WHERE ia.product_id = $1
     ORDER BY ia.created_at DESC, ia.id DESC
     LIMIT $2 OFFSET $3`,
    [productId, limit, (page - 1) * limit]
  );

  return {
    adjustments: result.rows.map(formatAdjustment),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}
