-- 009_order_status_history.sql
-- Seller-side Order Management (Task 7):
--   * records every order status change with old status, new status,
--     optional administrator attribution, reason and timestamp.
-- Existing orders get one initial history row. No existing rows are removed.

CREATE TABLE order_status_history (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id INTEGER NOT NULL,
  from_status VARCHAR(30),
  to_status VARCHAR(30) NOT NULL,
  changed_by_admin_id INTEGER,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT order_status_history_from_allowed
    CHECK (
      from_status IS NULL
      OR from_status IN (
        'pending',
        'pending_payment',
        'confirmed',
        'processing',
        'shipped',
        'delivered',
        'paid',
        'cancelled'
      )
    ),
  CONSTRAINT order_status_history_to_allowed
    CHECK (
      to_status IN (
        'pending',
        'pending_payment',
        'confirmed',
        'processing',
        'shipped',
        'delivered',
        'paid',
        'cancelled'
      )
    ),
  CONSTRAINT order_status_history_order_fk
    FOREIGN KEY (order_id) REFERENCES orders (id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  CONSTRAINT order_status_history_admin_fk
    FOREIGN KEY (changed_by_admin_id) REFERENCES admins (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

CREATE INDEX idx_order_status_history_order_created
  ON order_status_history (order_id, created_at DESC, id DESC);
CREATE INDEX idx_order_status_history_admin_id
  ON order_status_history (changed_by_admin_id)
  WHERE changed_by_admin_id IS NOT NULL;

-- Initial history row for any order that exists before this migration.
INSERT INTO order_status_history (order_id, from_status, to_status, changed_by_admin_id, reason, created_at)
SELECT id, NULL, status, NULL, 'Existing order before status history was enabled.', created_at
FROM orders;
