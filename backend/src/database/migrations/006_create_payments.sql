-- 006_create_payments.sql
-- Payment records, bank transfer configuration, webhook event log and
-- reconciliation issues for Task 6C.
--
-- Order statuses already support 'pending_payment', 'paid' and 'cancelled'.
-- No extra order status is needed: manual payments stay 'pending_payment'
-- until an authorized administrator approves them, and online payments become
-- 'paid' only after verified gateway confirmation.
--
-- Payment statuses: pending, submitted, under_review, paid, failed, rejected,
-- refunded.
-- Payment methods: bank_transfer, online_gateway.

-- Customer-facing bank accounts for manual bank transfers. The seller controls
-- these rows (through the future admin dashboard or by SQL). No real account
-- numbers are seeded by this migration.
CREATE TABLE bank_accounts (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bank_name VARCHAR(150) NOT NULL,
  account_holder_name VARCHAR(150) NOT NULL,
  account_number VARCHAR(64) NOT NULL,
  instructions TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT bank_accounts_bank_name_not_blank CHECK (length(btrim(bank_name)) > 0),
  CONSTRAINT bank_accounts_holder_not_blank CHECK (length(btrim(account_holder_name)) > 0),
  CONSTRAINT bank_accounts_number_not_blank CHECK (length(btrim(account_number)) > 0),
  CONSTRAINT bank_accounts_bank_account_unique UNIQUE (bank_name, account_number)
);

CREATE INDEX idx_bank_accounts_active ON bank_accounts (is_active);

CREATE TRIGGER bank_accounts_set_updated_at
  BEFORE UPDATE ON bank_accounts
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- Payments. Amounts are stored in ETB with NUMERIC (never floating point).
-- Receipt files are stored outside the database; only the private storage key
-- and file metadata are stored here.
-- 'transaction_reference' is the merchant reference for online payments and
-- the customer-supplied bank transfer reference for manual payments.
CREATE TABLE payments (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id INTEGER NOT NULL,
  customer_id INTEGER NOT NULL,
  payment_method VARCHAR(30) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  amount NUMERIC(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL DEFAULT 'ETB',
  transaction_reference VARCHAR(100),
  gateway_transaction_id VARCHAR(150),
  provider VARCHAR(50),
  bank_name VARCHAR(150),
  receipt_storage_key TEXT,
  receipt_mime_type VARCHAR(50),
  receipt_size_bytes INTEGER,
  receipt_uploaded_at TIMESTAMPTZ,
  status_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ,
  CONSTRAINT payments_method_allowed
    CHECK (payment_method IN ('bank_transfer', 'online_gateway')),
  CONSTRAINT payments_status_allowed
    CHECK (status IN ('pending', 'submitted', 'under_review', 'paid', 'failed', 'rejected', 'refunded')),
  CONSTRAINT payments_currency_etb CHECK (currency = 'ETB'),
  CONSTRAINT payments_amount_positive CHECK (amount > 0),
  CONSTRAINT payments_bank_fields_required CHECK (
    payment_method <> 'bank_transfer'
    OR (
      bank_name IS NOT NULL
      AND length(btrim(bank_name)) > 0
      AND transaction_reference IS NOT NULL
      AND length(btrim(transaction_reference)) > 0
    )
  ),
  CONSTRAINT payments_online_reference_required CHECK (
    payment_method <> 'online_gateway'
    OR (
      transaction_reference IS NOT NULL
      AND length(btrim(transaction_reference)) > 0
    )
  ),
  CONSTRAINT payments_receipt_fields_consistent CHECK (
    (
      receipt_storage_key IS NULL
      AND receipt_mime_type IS NULL
      AND receipt_size_bytes IS NULL
    )
    OR (
      receipt_storage_key IS NOT NULL
      AND receipt_mime_type IS NOT NULL
      AND receipt_size_bytes IS NOT NULL
    )
  ),
  CONSTRAINT payments_receipt_size_positive
    CHECK (receipt_size_bytes IS NULL OR receipt_size_bytes > 0),
  CONSTRAINT payments_order_fk
    FOREIGN KEY (order_id) REFERENCES orders (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE,
  CONSTRAINT payments_customer_fk
    FOREIGN KEY (customer_id) REFERENCES customers (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

CREATE INDEX idx_payments_order_id ON payments (order_id);
CREATE INDEX idx_payments_customer_created
  ON payments (customer_id, created_at DESC, id DESC);
CREATE INDEX idx_payments_status ON payments (status);

-- An order can have at most one successful payment.
CREATE UNIQUE INDEX idx_payments_one_paid_per_order
  ON payments (order_id)
  WHERE status = 'paid';

-- An order can have at most one active (not yet resolved) payment attempt.
-- This prevents duplicate manual submissions and duplicate online attempts.
CREATE UNIQUE INDEX idx_payments_one_active_per_order
  ON payments (order_id)
  WHERE status IN ('pending', 'submitted', 'under_review');

-- References must not be reused.
CREATE UNIQUE INDEX idx_payments_method_transaction_reference_unique
  ON payments (payment_method, transaction_reference)
  WHERE transaction_reference IS NOT NULL;

CREATE UNIQUE INDEX idx_payments_gateway_transaction_id_unique
  ON payments (gateway_transaction_id)
  WHERE gateway_transaction_id IS NOT NULL;

CREATE TRIGGER payments_set_updated_at
  BEFORE UPDATE ON payments
  FOR EACH ROW
  EXECUTE FUNCTION set_updated_at();

-- Durable webhook receipt log. The SHA-256 hash of the exact raw request body
-- is unique per provider, so repeated deliveries are acknowledged without
-- repeated processing (the same deduplication rule described in Chapa docs).
CREATE TABLE payment_webhook_events (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider VARCHAR(50) NOT NULL,
  body_sha256 CHAR(64) NOT NULL,
  event_type VARCHAR(100),
  payment_id INTEGER,
  outcome VARCHAR(60),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  CONSTRAINT payment_webhook_events_provider_hash_unique UNIQUE (provider, body_sha256),
  CONSTRAINT payment_webhook_events_payment_fk
    FOREIGN KEY (payment_id) REFERENCES payments (id)
    ON DELETE SET NULL
    ON UPDATE CASCADE
);

CREATE INDEX idx_payment_webhook_events_payment_id
  ON payment_webhook_events (payment_id);

-- Financial discrepancies that need administrative review (for example, a
-- genuine gateway payment confirmed when stock is no longer available, or a
-- second payment for an order that is already paid).
CREATE TABLE payment_reconciliation_issues (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payment_id INTEGER NOT NULL,
  order_id INTEGER NOT NULL,
  issue_type VARCHAR(60) NOT NULL,
  details JSONB,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  CONSTRAINT payment_reconciliation_issues_status_allowed
    CHECK (status IN ('open', 'resolved')),
  CONSTRAINT payment_reconciliation_issues_payment_fk
    FOREIGN KEY (payment_id) REFERENCES payments (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE,
  CONSTRAINT payment_reconciliation_issues_order_fk
    FOREIGN KEY (order_id) REFERENCES orders (id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE
);

CREATE INDEX idx_payment_reconciliation_issues_open
  ON payment_reconciliation_issues (status, created_at DESC);

-- Keep only one open issue of a given type per payment.
CREATE UNIQUE INDEX idx_payment_reconciliation_issues_one_open
  ON payment_reconciliation_issues (payment_id, issue_type)
  WHERE status = 'open';
