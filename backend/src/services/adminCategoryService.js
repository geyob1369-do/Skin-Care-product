import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { logAdminAction } from './auditService.js';

// Seller category management. Categories are shared with the public catalog
// endpoint and are referenced by products with ON DELETE RESTRICT, so a
// category that still has products cannot be deleted.

const CATEGORY_SELECT = `
  SELECT
    c.id,
    c.name,
    c.description,
    c.image_url,
    c.created_at,
    c.updated_at,
    COUNT(p.id)::int AS product_count
  FROM categories c
  LEFT JOIN products p ON p.category_id = c.id
`;

function formatCategory(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    imageUrl: row.image_url ?? null,
    productCount: row.product_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function getCategoryRow(id) {
  const result = await pool.query(
    `${CATEGORY_SELECT}
     WHERE c.id = $1
     GROUP BY c.id`,
    [id]
  );
  return result.rows.length === 0 ? null : formatCategory(result.rows[0]);
}

export async function listAdminCategories() {
  const result = await pool.query(`${CATEGORY_SELECT} GROUP BY c.id ORDER BY c.name ASC, c.id ASC`);
  return { categories: result.rows.map(formatCategory) };
}

export async function getAdminCategoryById(id) {
  return getCategoryRow(id);
}

export async function createAdminCategory(input, adminId, { ipAddress = null } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const duplicate = await client.query(
      'SELECT 1 FROM categories WHERE lower(name) = lower($1) LIMIT 1',
      [input.name]
    );
    if (duplicate.rows.length > 0) {
      throw createHttpError(409, 'A category with this name already exists.');
    }
    const result = await client.query(
      `INSERT INTO categories (name, description, image_url)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [input.name, input.description ?? null, input.imageUrl ?? null]
    );
    const categoryId = result.rows[0].id;

    await logAdminAction(client, {
      adminId,
      action: 'category.create',
      entityType: 'category',
      entityId: categoryId,
      details: { name: input.name },
      ipAddress,
    });

    await client.query('COMMIT');
    return { category: await getCategoryRow(categoryId) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      throw createHttpError(409, 'A category with this name already exists.');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function updateAdminCategory(id, updates, adminId, { ipAddress = null } = {}) {
  const keys = Object.keys(updates);
  if (keys.length === 0) {
    throw createHttpError(400, 'No category fields to update.');
  }

  const fieldMap = {
    name: 'name',
    description: 'description',
    imageUrl: 'image_url',
  };

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query('SELECT id, name FROM categories WHERE id = $1 FOR UPDATE', [id]);
    if (existing.rows.length === 0) {
      throw createHttpError(404, 'Category not found.');
    }

    // Category names are unique regardless of letter case.
    if (updates.name !== undefined) {
      const duplicate = await client.query(
        'SELECT 1 FROM categories WHERE lower(name) = lower($1) AND id <> $2 LIMIT 1',
        [updates.name, id]
      );
      if (duplicate.rows.length > 0) {
        throw createHttpError(409, 'A category with this name already exists.');
      }
    }

    const assignments = [];
    const params = [];
    for (const key of keys) {
      params.push(updates[key]);
      assignments.push(`${fieldMap[key]} = $${params.length}`);
    }
    params.push(id);
    await client.query(
      `UPDATE categories SET ${assignments.join(', ')} WHERE id = $${params.length}`,
      params
    );

    await logAdminAction(client, {
      adminId,
      action: 'category.update',
      entityType: 'category',
      entityId: id,
      details: { changedFields: keys },
      ipAddress,
    });

    await client.query('COMMIT');
    return { category: await getCategoryRow(id) };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      throw createHttpError(409, 'A category with this name already exists.');
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteAdminCategory(id, adminId, { ipAddress = null } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT id, name FROM categories WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (existing.rows.length === 0) {
      throw createHttpError(404, 'Category not found.');
    }
    const productCount = await client.query(
      'SELECT COUNT(*)::int AS total FROM products WHERE category_id = $1',
      [id]
    );
    if (productCount.rows[0].total > 0) {
      throw createHttpError(
        409,
        'This category still has products. Move or delete those products before deleting the category.'
      );
    }

    await client.query('DELETE FROM categories WHERE id = $1', [id]);
    await logAdminAction(client, {
      adminId,
      action: 'category.delete',
      entityType: 'category',
      entityId: id,
      details: { name: existing.rows[0].name },
      ipAddress,
    });
    await client.query('COMMIT');
    return { deleted: true, id };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23503') {
      throw createHttpError(
        409,
        'This category still has products. Move or delete those products before deleting the category.'
      );
    }
    throw err;
  } finally {
    client.release();
  }
}
