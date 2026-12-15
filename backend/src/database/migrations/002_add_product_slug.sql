-- 002_add_product_slug.sql
-- Add a stable unique slug to products. The Android mock catalog gives every
-- product a stable id (for example "gentle-oat-cleanser"), and the seed script
-- uses it to upsert products without duplicates.

ALTER TABLE products ADD COLUMN slug VARCHAR(100);

-- Safe backfill for any existing rows: product-<id> is always unique.
UPDATE products
SET slug = 'product-' || id
WHERE slug IS NULL;

ALTER TABLE products
  ALTER COLUMN slug SET NOT NULL,
  ADD CONSTRAINT products_slug_unique UNIQUE (slug);
