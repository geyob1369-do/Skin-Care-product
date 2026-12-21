import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { detectImageType } from './receiptStorage.js';
import {
  removeProductImageByKey,
  storageKeyFromImageUrl,
  storeProductImage,
} from './productImageStorage.js';
import { logAdminAction } from './auditService.js';
import { getAdminProductById } from './adminProductService.js';

// Seller product image management. Uploaded files are stored privately on the
// server and exposed read-only through the public catalog image route. The
// database stores the absolute URL of each image.

function formatImage(row) {
  return {
    id: row.id,
    imageUrl: row.image_url,
    isPrimary: Boolean(row.is_primary),
    createdAt: row.created_at,
  };
}

async function fetchProductImage(client, productId, imageId) {
  const result = await client.query(
    `SELECT id, image_url, is_primary, created_at
     FROM product_images
     WHERE id = $1 AND product_id = $2`,
    [imageId, productId]
  );
  return result.rows.length === 0 ? null : formatImage(result.rows[0]);
}

export async function uploadAdminProductImage(
  productId,
  file,
  { isPrimary = false, adminId, ipAddress = null, origin }
) {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw createHttpError(400, 'Product image is required (multipart field "image").');
  }
  const imageType = detectImageType(file.buffer);
  if (!imageType) {
    throw createHttpError(400, 'Product image must be a valid JPEG, PNG or WebP image.');
  }

  const productResult = await pool.query('SELECT id FROM products WHERE id = $1', [productId]);
  if (productResult.rows.length === 0) {
    throw createHttpError(404, 'Product not found.');
  }

  const stored = await storeProductImage({ buffer: file.buffer, imageType });
  const imageUrl = `${String(origin).replace(/\/+$/, '')}/api/product-images/${stored.storageKey}`;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query('SELECT id FROM products WHERE id = $1 FOR UPDATE', [productId]);
    if (locked.rows.length === 0) {
      throw createHttpError(404, 'Product not found.');
    }

    const countResult = await client.query(
      'SELECT COUNT(*)::int AS total FROM product_images WHERE product_id = $1',
      [productId]
    );
    const makePrimary = isPrimary || countResult.rows[0].total === 0;
    if (makePrimary) {
      await client.query(
        'UPDATE product_images SET is_primary = FALSE WHERE product_id = $1 AND is_primary = TRUE',
        [productId]
      );
    }

    const insertResult = await client.query(
      `INSERT INTO product_images (product_id, image_url, is_primary)
       VALUES ($1, $2, $3)
       RETURNING id, image_url, is_primary, created_at`,
      [productId, imageUrl, makePrimary]
    );
    const image = formatImage(insertResult.rows[0]);

    await logAdminAction(client, {
      adminId,
      action: 'product.image_upload',
      entityType: 'product',
      entityId: productId,
      details: { imageId: image.id, isPrimary: image.isPrimary, sizeBytes: stored.sizeBytes },
      ipAddress,
    });

    await client.query('COMMIT');
    return { product: await getAdminProductById(productId), image };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    await removeProductImageByKey(stored.storageKey);
    throw err;
  } finally {
    client.release();
  }
}

export async function setPrimaryAdminProductImage(productId, imageId, adminId, { ipAddress = null } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      'SELECT id FROM product_images WHERE id = $1 AND product_id = $2 FOR UPDATE',
      [imageId, productId]
    );
    if (existing.rows.length === 0) {
      throw createHttpError(404, 'Product image not found.');
    }
    await client.query(
      'UPDATE product_images SET is_primary = FALSE WHERE product_id = $1 AND is_primary = TRUE AND id <> $2',
      [productId, imageId]
    );
    await client.query('UPDATE product_images SET is_primary = TRUE WHERE id = $1', [imageId]);

    await logAdminAction(client, {
      adminId,
      action: 'product.image_primary',
      entityType: 'product',
      entityId: productId,
      details: { imageId },
      ipAddress,
    });
    await client.query('COMMIT');
    return {
      product: await getAdminProductById(productId),
      image: await fetchProductImage(pool, productId, imageId),
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function deleteAdminProductImage(productId, imageId, adminId, { ipAddress = null } = {}) {
  const client = await pool.connect();
  let storageKey = null;
  try {
    await client.query('BEGIN');
    const existing = await client.query(
      `SELECT id, image_url, is_primary
       FROM product_images
       WHERE id = $1 AND product_id = $2
       FOR UPDATE`,
      [imageId, productId]
    );
    if (existing.rows.length === 0) {
      throw createHttpError(404, 'Product image not found.');
    }
    const image = existing.rows[0];
    storageKey = storageKeyFromImageUrl(image.image_url);

    await client.query('DELETE FROM product_images WHERE id = $1', [imageId]);

    if (image.is_primary) {
      await client.query(
        `UPDATE product_images
         SET is_primary = TRUE
         WHERE id = (
           SELECT id FROM product_images
           WHERE product_id = $1
           ORDER BY id ASC
           LIMIT 1
         )`,
        [productId]
      );
    }

    await logAdminAction(client, {
      adminId,
      action: 'product.image_delete',
      entityType: 'product',
      entityId: productId,
      details: { imageId },
      ipAddress,
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  if (storageKey) {
    await removeProductImageByKey(storageKey);
  }
  return { product: await getAdminProductById(productId), deleted: true, id: imageId };
}
