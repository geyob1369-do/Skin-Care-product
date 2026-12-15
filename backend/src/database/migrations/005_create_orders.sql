-- 005_create_orders.sql
-- Customer orders and order items.
-- Order items keep a snapshot of product name and unit price at order time.
-- Product stock is validated at order creation but not decremented until
-- payment is confirmed (a later task).

CREATE TABLE orders (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id INTEGER NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending_payment',
  subtotal NUMERIC(12, 2) NOT NULL,
  delivery_fee NUMERIC(12, 2) NOT NULL,
  total_amount NUMERIC(12, 2) NOT NULL,
  delivery_recipient_name VARCHAR(150) NOT NULL,
  delivery_phone VARCHAR(30) NOT NULL,
  delivery_address TEXT NOT NULL,
  delivery_instructions TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT orders_status_allowed CHECK (status IN ('pending_payment', 'paid', 'cancelled')),
  CONSTRAINT orders_subtotal_non_negative CHECK (subtotal >= 0),
  CONSTRAINT orders_delivery_fee_non_negative CHECK (delivery_fee >= 0),
  CONSTRAINT orders_total_non_negative CHECK (total_amount >= 0),
  CONSTRAINT orders_total_matches CHECK (total_amount = subtotal + delivery_fee),
  CONSTRAINT orders_recipient_not_blank CHECK (length(btrim(delivery_recipient_name)) > 0),
  CONSTRAINT orders_phone_not_blank CHECK (length(btrim(delivery_phone)) > 0),
  CONSTRAINT orders_address_not_blank CHECK (length(btrim(delivery_address)) > 0),
  CONSTRAINT orders_customer_fk
    FOREIGN KEY (customer_id) REFERENCES customers (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

-- Customer order history: newest first.
CREATE INDEX idx_orders_customer_created
  ON orders (customer_id, created_at DESC, id DESC);

CREATE TABLE order_items (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id INTEGER NOT NULL,
  product_id INTEGER,
  product_name VARCHAR(150) NOT NULL,
  unit_price NUMERIC(12, 2) NOT NULL,
  quantity INTEGER NOT NULL,
  line_subtotal NUMERIC(12, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT order_items_unit_price_non_negative CHECK (unit_price >= 0),
  CONSTRAINT order_items_quantity_positive CHECK (quantity > 0),
  CONSTRAINT order_items_line_subtotal_non_negative CHECK (line_subtotal >= 0),
  CONSTRAINT order_items_line_total_matches CHECK (line_subtotal = unit_price * quantity),
  CONSTRAINT order_items_product_name_not_blank CHECK (length(btrim(product_name)) > 0),
  CONSTRAINT order_items_order_fk
    FOREIGN KEY (order_id) REFERENCES orders (id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  -- Keep order history if a product is removed later: product_id becomes NULL.
  CONSTRAINT order_items_product_fk
    FOREIGN KEY (product_id) REFERENCES products (id)
    ON DELETE SET NULL
    ON UPDATE CASCADE
);

CREATE INDEX idx_order_items_order_id ON order_items (order_id);
CREATE INDEX idx_order_items_product_id ON order_items (product_id);

CREATE TRIGGER orders_set_updated_at
  BEFORE UPDATE ON orders
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
