import { pool, closePool } from '../config/database.js';
import { categories, products } from '../data/catalogData.js';

// Seed script: `npm run db:seed`
// Upserts the catalog from the Android mock data. Running it again updates the
// same rows and does not create duplicate categories, products or images.
const SEED_LOCK_KEY = 728351002;

async function seedDatabase() {
  let client;
  try {
    if (categories.length === 0 || products.length === 0) {
      throw new Error('Catalog data is empty.');
    }

    // Fail clearly before any insert if a product names an unknown category.
    const categoryNames = new Set(categories.map((c) => c.name));
    for (const product of products) {
      if (!categoryNames.has(product.categoryName)) {
        throw new Error(
          `Product "${product.slug}" uses unknown category "${product.categoryName}".`
        );
      }
    }

    client = await pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [SEED_LOCK_KEY]);

    let categoryCount = 0;
    const categoryIdByName = new Map();

    for (const category of categories) {
      // The Android category data has no description or image URL.
      const result = await client.query(
        `INSERT INTO categories (name, description, image_url)
         VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE
           SET description = EXCLUDED.description,
               image_url = EXCLUDED.image_url
         RETURNING id`,
        [category.name, category.description ?? null, category.imageUrl ?? null]
      );
      categoryIdByName.set(category.name, result.rows[0].id);
      categoryCount += 1;
    }

    let productCount = 0;
    let imageCount = 0;

    for (const product of products) {
      const categoryId = categoryIdByName.get(product.categoryName);

      const result = await client.query(
        `INSERT INTO products
           (slug, name, description, price, stock_quantity, category_id, rating, is_available)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (slug) DO UPDATE
           SET name = EXCLUDED.name,
               description = EXCLUDED.description,
               price = EXCLUDED.price,
               stock_quantity = EXCLUDED.stock_quantity,
               category_id = EXCLUDED.category_id,
               rating = EXCLUDED.rating,
               is_available = EXCLUDED.is_available
         RETURNING id`,
        [
          product.slug,
          product.name,
          product.description,
          product.price,
          product.stockQuantity,
          categoryId,
          product.rating,
          product.isAvailable ?? true,
        ]
      );
      const productId = result.rows[0].id;
      productCount += 1;

      // Each mock product has one image. It is the primary image.
      await client.query(
        `INSERT INTO product_images (product_id, image_url, is_primary)
         VALUES ($1, $2, $3)
         ON CONFLICT (product_id, image_url) DO UPDATE
           SET is_primary = EXCLUDED.is_primary`,
        [productId, product.imageUrl, true]
      );
      imageCount += 1;
    }

    await client.query('COMMIT');

    console.log('Database seed: OK');
    console.log(`Categories upserted: ${categoryCount}`);
    console.log(`Products upserted: ${productCount}`);
    console.log(`Product images upserted: ${imageCount}`);
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    console.error('Database seed: FAILED. Transaction rolled back.');
    console.error(`Reason: ${err.message || err.code || 'unknown error'}`);
    process.exitCode = 1;
  } finally {
    if (client) {
      client.release();
    }
  }
}

try {
  await seedDatabase();
} finally {
  await closePool();
}
