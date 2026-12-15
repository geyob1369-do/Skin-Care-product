-- 003_create_customers.sql
-- Customer accounts for authentication and profile management.
-- Emails are stored lowercase and unique. Passwords are stored only as bcrypt hashes.

CREATE TABLE customers (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(254) NOT NULL,
  phone VARCHAR(30),
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT customers_email_unique UNIQUE (email),
  CONSTRAINT customers_email_lowercase CHECK (email = LOWER(email)),
  CONSTRAINT customers_email_format CHECK (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  CONSTRAINT customers_full_name_not_blank CHECK (length(btrim(full_name)) > 0)
);

-- Keep updated_at current after profile updates.
CREATE TRIGGER customers_set_updated_at
  BEFORE UPDATE ON customers
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();
