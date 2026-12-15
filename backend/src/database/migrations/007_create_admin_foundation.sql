-- 007_create_admin_foundation.sql
-- Admin backend foundation for Task 7:
--   * admin accounts (separate from customers)
--   * admin audit log
--   * inventory adjustment history
--   * administrator attribution fields for payments and reconciliation issues
--
-- Admin credentials are never seeded by migrations. Use the protected CLI
-- script (npm run admin:create) with environment variables to create the first
-- administrator.

CREATE TABLE admins (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(254) NOT NULL,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT admins_email_unique UNIQUE (email),
  CONSTRAINT admins_email_lowercase CHECK (email = LOWER(email)),
  CONSTRAINT admins_email_format CHECK (email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  CONSTRAINT admins_full_name_not_blank CHECK (length(btrim(full_name)) > 0)
);

CREATE INDEX idx_admins_is_active ON admins (is_active);

CREATE TRIGGER admins_set_updated_at
  BEFORE UPDATE ON admins
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- Append-only audit log for sensitive administrative actions.
CREATE TABLE admin_audit_logs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id INTEGER NOT NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id INTEGER,
  details JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT admin_audit_logs_action_not_blank CHECK (length(btrim(action)) > 0),
  CONSTRAINT admin_audit_logs_entity_type_not_blank CHECK (length(btrim(entity_type)) > 0),
  CONSTRAINT admin_audit_logs_admin_fk
    FOREIGN KEY (admin_id) REFERENCES admins (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

CREATE INDEX idx_admin_audit_logs_admin_created
  ON admin_audit_logs (admin_id, created_at DESC, id DESC);
CREATE INDEX idx_admin_audit_logs_entity
  ON admin_audit_logs (entity_type, entity_id);
CREATE INDEX idx_admin_audit_logs_created
  ON admin_audit_logs (created_at DESC, id DESC);

-- Inventory adjustment history. Every manual stock change records the admin,
-- previous quantity, new quantity, reason and timestamp.
CREATE TABLE inventory_adjustments (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id INTEGER NOT NULL,
  admin_id INTEGER NOT NULL,
  previous_quantity INTEGER NOT NULL,
  new_quantity INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT inventory_adjustments_previous_non_negative CHECK (previous_quantity >= 0),
  CONSTRAINT inventory_adjustments_new_non_negative CHECK (new_quantity >= 0),
  CONSTRAINT inventory_adjustments_quantity_changed CHECK (new_quantity <> previous_quantity),
  CONSTRAINT inventory_adjustments_reason_not_blank CHECK (length(btrim(reason)) > 0),
  CONSTRAINT inventory_adjustments_product_fk
    FOREIGN KEY (product_id) REFERENCES products (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE,
  CONSTRAINT inventory_adjustments_admin_fk
    FOREIGN KEY (admin_id) REFERENCES admins (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

CREATE INDEX idx_inventory_adjustments_product_created
  ON inventory_adjustments (product_id, created_at DESC, id DESC);
CREATE INDEX idx_inventory_adjustments_admin_id ON inventory_adjustments (admin_id);

-- Manual payment review attribution.
ALTER TABLE payments
  ADD COLUMN reviewed_by_admin_id INTEGER,
  ADD COLUMN reviewed_at TIMESTAMPTZ,
  ADD COLUMN rejection_reason TEXT,
  ADD CONSTRAINT payments_reviewed_by_admin_fk
    FOREIGN KEY (reviewed_by_admin_id) REFERENCES admins (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE;

CREATE INDEX idx_payments_reviewed_by_admin_id
  ON payments (reviewed_by_admin_id)
  WHERE reviewed_by_admin_id IS NOT NULL;

-- Reconciliation resolution attribution and explanation.
ALTER TABLE payment_reconciliation_issues
  ADD COLUMN resolved_by_admin_id INTEGER,
  ADD COLUMN resolution_note TEXT,
  ADD CONSTRAINT payment_reconciliation_issues_resolved_by_admin_fk
    FOREIGN KEY (resolved_by_admin_id) REFERENCES admins (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE;

CREATE INDEX idx_payment_reconciliation_issues_resolved_by
  ON payment_reconciliation_issues (resolved_by_admin_id)
  WHERE resolved_by_admin_id IS NOT NULL;
