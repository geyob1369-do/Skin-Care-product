-- 001_create_initial_schema.sql
-- Initial relational schema for Local Skincare Ethiopia.
-- Scope: categories, products, product_images.
-- The runner (scripts/runMigrations.js) wraps this file in a transaction.

-- Keep updated_at current on every row update.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Categories: 6 catalog categories (Facial Care, Body Care, Hair Care,
-- Sunscreen, Moisturizers, Serums).
CREATE TABLE categories (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  description TEXT,
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT categories_name_unique UNIQUE (name)
);

-- Products: prices use NUMERIC because the currency is ETB (no floating point).
-- rating accepts decimal values from 0.0 to 5.0.
CREATE TABLE products (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  price NUMERIC(12, 2) NOT NULL,
  stock_quantity INTEGER NOT NULL DEFAULT 0,
  category_id INTEGER NOT NULL,
  rating NUMERIC(2, 1) NOT NULL DEFAULT 0,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT products_price_non_negative CHECK (price >= 0),
  CONSTRAINT products_stock_non_negative CHECK (stock_quantity >= 0),
  CONSTRAINT products_rating_range CHECK (rating >= 0 AND rating <= 5),
  CONSTRAINT products_category_fk
    FOREIGN KEY (category_id) REFERENCES categories (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

-- Product images: a product can have many images.
-- Deleting a product deletes its images (no orphaned rows).
CREATE TABLE product_images (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id INTEGER NOT NULL,
  image_url TEXT NOT NULL,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT product_images_image_url_not_blank CHECK (length(btrim(image_url)) > 0),
  CONSTRAINT product_images_product_fk
    FOREIGN KEY (product_id) REFERENCES products (id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  CONSTRAINT product_images_product_url_unique UNIQUE (product_id, image_url)
);

-- Indexes for common lookups.
CREATE INDEX idx_products_category_id ON products (category_id);
CREATE INDEX idx_products_is_available ON products (is_available);
CREATE INDEX idx_product_images_product_id ON product_images (product_id);

-- At most one primary image per product.
CREATE UNIQUE INDEX idx_product_images_one_primary
  ON product_images (product_id)
  WHERE is_primary = TRUE;

-- Auto-update updated_at on categories and products.
CREATE TRIGGER categories_set_updated_at
  BEFORE UPDATE ON categories
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER products_set_updated_at
  BEFORE UPDATE ON products
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
