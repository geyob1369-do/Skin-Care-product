import { pool } from '../config/database.js';
import { createHttpError } from '../utils/httpError.js';
import { centsToNumber, decimalToCents } from '../utils/money.js';

// All cart operations use the authenticated customer id. The client never
// supplies a customer id, cart id or item ownership.

async function buildCart(client, cartId) {
  const rows = await client.query(
    `SELECT
       ci.id AS item_id,
       ci.product_id,
       ci.quantity,
       p.name AS product_name,
       p.price::text AS unit_price,
       p.stock_quantity,
       p.is_available,
       (
         SELECT i.image_url
         FROM product_images i
         WHERE i.product_id = p.id
         ORDER BY i.is_primary DESC, i.id ASC
         LIMIT 1
       ) AS image_url
     FROM cart_items ci
     JOIN products p ON p.id = ci.product_id
     WHERE ci.cart_id = $1
     ORDER BY ci.id ASC`,
    [cartId]
  );

  let totalItems = 0;
  let subtotalCents = 0;

  const items = rows.rows.map((row) => {
    const unitPriceCents = decimalToCents(row.unit_price);
    const lineCents = unitPriceCents * row.quantity;
    totalItems += row.quantity;
    subtotalCents += lineCents;

    return {
      id: row.item_id,
      productId: row.product_id,
      productName: row.product_name,
      imageUrl: row.image_url,
      unitPrice: centsToNumber(unitPriceCents),
      quantity: row.quantity,
      subtotal: centsToNumber(lineCents),
      stockQuantity: row.stock_quantity,
      isAvailable: row.is_available,
    };
  });

  return {
    id: cartId,
    items,
    totalItems,
    subtotal: centsToNumber(subtotalCents),
  };
}

async function ensureCart(customerId) {
  await pool.query(
    `INSERT INTO carts (customer_id)
     VALUES ($1)
     ON CONFLICT (customer_id) DO NOTHING`,
    [customerId]
  );
  const result = await pool.query(
    'SELECT id FROM carts WHERE customer_id = $1',
    [customerId]
  );
  return result.rows[0].id;
}

async function lockOrCreateCart(client, customerId) {
  await client.query(
    `INSERT INTO carts (customer_id)
     VALUES ($1)
     ON CONFLICT (customer_id) DO NOTHING`,
    [customerId]
  );
  const result = await client.query(
    'SELECT id FROM carts WHERE customer_id = $1 FOR UPDATE',
    [customerId]
  );
  return result.rows[0].id;
}

export async function getCart(customerId) {
  const cartId = await ensureCart(customerId);
  const cart = await buildCart(pool, cartId);
  return { cart };
}

export async function addCartItem(customerId, { productId, quantity }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const cartId = await lockOrCreateCart(client, customerId);

    const productResult = await client.query(
      `SELECT id, stock_quantity, is_available
       FROM products
       WHERE id = $1
       FOR SHARE`,
      [productId]
    );
    if (productResult.rows.length === 0) {
      throw createHttpError(404, 'Product not found.');
    }
    const product = productResult.rows[0];

    if (!product.is_available) {
      throw createHttpError(409, 'Product is not available.');
    }

    const itemResult = await client.query(
      `SELECT id, quantity
       FROM cart_items
       WHERE cart_id = $1 AND product_id = $2
       FOR UPDATE`,
      [cartId, productId]
    );
    const existing = itemResult.rows[0];
    const newQuantity = (existing?.quantity ?? 0) + quantity;

    if (newQuantity > product.stock_quantity) {
      throw createHttpError(
        409,
        `Requested quantity exceeds available stock (${product.stock_quantity} available).`
      );
    }

    if (existing) {
      await client.query(
        'UPDATE cart_items SET quantity = $1 WHERE id = $2',
        [newQuantity, existing.id]
      );
    } else {
      await client.query(
        'INSERT INTO cart_items (cart_id, product_id, quantity) VALUES ($1, $2, $3)',
        [cartId, productId, quantity]
      );
    }

    await client.query('UPDATE carts SET updated_at = NOW() WHERE id = $1', [cartId]);

    const cart = await buildCart(client, cartId);
    await client.query('COMMIT');

    return { cart, created: !existing };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function updateCartItem(customerId, itemId, quantity) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const itemResult = await client.query(
      `SELECT ci.id, ci.product_id, ci.cart_id
       FROM cart_items ci
       JOIN carts c ON c.id = ci.cart_id
       WHERE ci.id = $1 AND c.customer_id = $2
       FOR UPDATE OF ci, c`,
      [itemId, customerId]
    );
    if (itemResult.rows.length === 0) {
      throw createHttpError(404, 'Cart item not found.');
    }
    const item = itemResult.rows[0];

    const productResult = await client.query(
      `SELECT stock_quantity, is_available
       FROM products
       WHERE id = $1
       FOR SHARE`,
      [item.product_id]
    );
    if (productResult.rows.length === 0) {
      throw createHttpError(404, 'Product not found.');
    }
    const product = productResult.rows[0];

    if (!product.is_available) {
      throw createHttpError(409, 'Product is not available.');
    }
    if (quantity > product.stock_quantity) {
      throw createHttpError(
        409,
        `Requested quantity exceeds available stock (${product.stock_quantity} available).`
      );
    }

    await client.query(
      'UPDATE cart_items SET quantity = $1 WHERE id = $2',
      [quantity, item.id]
    );
    await client.query('UPDATE carts SET updated_at = NOW() WHERE id = $1', [item.cart_id]);

    const cart = await buildCart(client, item.cart_id);
    await client.query('COMMIT');
    return { cart };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function removeCartItem(customerId, itemId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const deleteResult = await client.query(
      `DELETE FROM cart_items ci
       USING carts c
       WHERE ci.cart_id = c.id
         AND ci.id = $1
         AND c.customer_id = $2
       RETURNING ci.cart_id`,
      [itemId, customerId]
    );
    if (deleteResult.rows.length === 0) {
      throw createHttpError(404, 'Cart item not found.');
    }
    const cartId = deleteResult.rows[0].cart_id;

    await client.query('UPDATE carts SET updated_at = NOW() WHERE id = $1', [cartId]);

    const cart = await buildCart(client, cartId);
    await client.query('COMMIT');
    return { cart };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function clearCart(customerId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const cartId = await lockOrCreateCart(client, customerId);
    await client.query('DELETE FROM cart_items WHERE cart_id = $1', [cartId]);
    await client.query('UPDATE carts SET updated_at = NOW() WHERE id = $1', [cartId]);

    const cart = await buildCart(client, cartId);
    await client.query('COMMIT');
    return { cart };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
