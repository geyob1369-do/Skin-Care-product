import { pool } from '../config/database.js';

// The categories table has no inactive or deleted flag, so every row is returned.
export async function listCategories() {
  const result = await pool.query(
    `SELECT id, name, description, image_url
     FROM categories
     ORDER BY name ASC`
  );

  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    imageUrl: row.image_url,
  }));
}
