-- 011_delivery_statuses_simulated_payments.sql
-- Adds the delivery workflow statuses used by the seller dashboard and the
-- customer app, and an audit trail for SIMULATED online payments.
--
-- New order statuses:
--   ready_for_delivery  order is packed and ready to leave the store
--   out_for_delivery    order is with the delivery person
-- The existing 'shipped' status stays valid for older rows and clients and is
-- treated as "out for delivery" in the admin dashboard.
--
-- Simulated payments reuse payment_method = 'online_gateway' with
-- provider = 'simulated'. No real money moves; this table records each demo
-- step (initiated, success, failure) for the academic demonstration.

ALTER TABLE orders DROP CONSTRAINT orders_status_allowed;
ALTER TABLE orders ADD CONSTRAINT orders_status_allowed
  CHECK (status IN (
    'pending',
    'pending_payment',
    'confirmed',
    'processing',
    'ready_for_delivery',
    'shipped',
    'out_for_delivery',
    'delivered',
    'paid',
    'cancelled'
  ));

ALTER TABLE order_status_history DROP CONSTRAINT order_status_history_from_allowed;
ALTER TABLE order_status_history ADD CONSTRAINT order_status_history_from_allowed
  CHECK (
    from_status IS NULL
    OR from_status IN (
      'pending',
      'pending_payment',
      'confirmed',
      'processing',
      'ready_for_delivery',
      'shipped',
      'out_for_delivery',
      'delivered',
      'paid',
      'cancelled'
    )
  );

ALTER TABLE order_status_history DROP CONSTRAINT order_status_history_to_allowed;
ALTER TABLE order_status_history ADD CONSTRAINT order_status_history_to_allowed
  CHECK (
    to_status IN (
      'pending',
      'pending_payment',
      'confirmed',
      'processing',
      'ready_for_delivery',
      'shipped',
      'out_for_delivery',
      'delivered',
      'paid',
      'cancelled'
    )
  );

CREATE TABLE simulated_payment_events (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payment_id INTEGER NOT NULL,
  customer_id INTEGER NOT NULL,
  result VARCHAR(20) NOT NULL,
  gateway_reference VARCHAR(150),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT simulated_payment_events_result_allowed
    CHECK (result IN ('initiated', 'success', 'failure')),
  CONSTRAINT simulated_payment_events_payment_fk
    FOREIGN KEY (payment_id) REFERENCES payments (id)
    ON DELETE CASCADE
    ON UPDATE CASCADE,
  CONSTRAINT simulated_payment_events_customer_fk
    FOREIGN KEY (customer_id) REFERENCES customers (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

CREATE INDEX idx_simulated_payment_events_payment_created
  ON simulated_payment_events (payment_id, created_at DESC, id DESC);
