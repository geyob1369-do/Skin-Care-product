-- 010_customer_addresses.sql
-- Saved delivery addresses for customers.
-- Checkout still stores a snapshot of the delivery details on each order, so
-- changing or deleting a saved address never changes past orders.
-- Existing customers, orders and carts are untouched.

CREATE TABLE customer_addresses (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id INTEGER NOT NULL,
  label VARCHAR(50),
  recipient_name VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  region VARCHAR(100) NOT NULL,
  city VARCHAR(100) NOT NULL,
  subcity VARCHAR(100) NOT NULL,
  woreda VARCHAR(100) NOT NULL,
  address TEXT NOT NULL,
  instructions TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT customer_addresses_recipient_not_blank CHECK (length(btrim(recipient_name)) > 0),
  CONSTRAINT customer_addresses_phone_not_blank CHECK (length(btrim(phone)) > 0),
  CONSTRAINT customer_addresses_region_not_blank CHECK (length(btrim(region)) > 0),
  CONSTRAINT customer_addresses_city_not_blank CHECK (length(btrim(city)) > 0),
  CONSTRAINT customer_addresses_subcity_not_blank CHECK (length(btrim(subcity)) > 0),
  CONSTRAINT customer_addresses_woreda_not_blank CHECK (length(btrim(woreda)) > 0),
  CONSTRAINT customer_addresses_address_not_blank CHECK (length(btrim(address)) > 0),
  CONSTRAINT customer_addresses_customer_fk
    FOREIGN KEY (customer_id) REFERENCES customers (id)
    ON DELETE CASCADE
    ON UPDATE CASCADE
);

CREATE INDEX idx_customer_addresses_customer
  ON customer_addresses (customer_id, is_default DESC, id DESC);

-- At most one default address per customer.
CREATE UNIQUE INDEX idx_customer_addresses_one_default
  ON customer_addresses (customer_id)
  WHERE is_default = TRUE;

CREATE TRIGGER customer_addresses_set_updated_at
  BEFORE UPDATE ON customer_addresses
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
