-- 008_order_checkout_cancellation.sql
-- Completes the Cart & Orders API (Task 6B):
--   * unique public order reference
--   * structured Ethiopian delivery fields (region, city, subcity, woreda)
--   * inventory reservation flag so stock is deducted exactly once at checkout
--     and restored exactly once on cancellation
--   * cancellation timestamp
--   * full order lifecycle statuses. Existing 'pending_payment' and 'paid'
--     values remain valid for earlier payment records. New orders use 'pending'
--     and become 'confirmed' after verified payment.
-- Existing order data is preserved.

ALTER TABLE orders
  ADD COLUMN order_reference VARCHAR(40),
  ADD COLUMN stock_reserved BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN cancelled_at TIMESTAMPTZ,
  ADD COLUMN delivery_region VARCHAR(100),
  ADD COLUMN delivery_city VARCHAR(100),
  ADD COLUMN delivery_subcity VARCHAR(100),
  ADD COLUMN delivery_woreda VARCHAR(100);

-- Safe unique backfill for any existing orders.
UPDATE orders
SET order_reference = 'LS-LEGACY-' || LPAD(id::text, 8, '0')
WHERE order_reference IS NULL;

ALTER TABLE orders
  ALTER COLUMN order_reference SET NOT NULL,
  ALTER COLUMN status SET DEFAULT 'pending',
  ADD CONSTRAINT orders_order_reference_unique UNIQUE (order_reference),
  ADD CONSTRAINT orders_order_reference_not_blank
    CHECK (length(btrim(order_reference)) > 0),
  ADD CONSTRAINT orders_delivery_region_not_blank
    CHECK (delivery_region IS NULL OR length(btrim(delivery_region)) > 0),
  ADD CONSTRAINT orders_delivery_city_not_blank
    CHECK (delivery_city IS NULL OR length(btrim(delivery_city)) > 0),
  ADD CONSTRAINT orders_delivery_subcity_not_blank
    CHECK (delivery_subcity IS NULL OR length(btrim(delivery_subcity)) > 0),
  ADD CONSTRAINT orders_delivery_woreda_not_blank
    CHECK (delivery_woreda IS NULL OR length(btrim(delivery_woreda)) > 0);

ALTER TABLE orders DROP CONSTRAINT orders_status_allowed;
ALTER TABLE orders ADD CONSTRAINT orders_status_allowed
  CHECK (status IN (
    'pending',
    'pending_payment',
    'confirmed',
    'processing',
    'shipped',
    'delivered',
    'paid',
    'cancelled'
  ));

CREATE INDEX idx_orders_status ON orders (status);
CREATE INDEX idx_orders_stock_reserved
  ON orders (stock_reserved)
  WHERE stock_reserved = TRUE;
