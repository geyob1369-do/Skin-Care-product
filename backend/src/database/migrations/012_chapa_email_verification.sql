-- 012_chapa_email_verification.sql
-- Chapa hosted-checkout payment attempt details and customer email verification.
--
-- Safe and repeatable in the project's migration runner (each file is applied
-- once, in one transaction). Existing tables and rows are preserved.

-- ---------------------------------------------------------------------------
-- Chapa payment attempt details. Existing columns (transaction_reference,
-- gateway_transaction_id, provider, status, amount, currency) keep their
-- meaning. New columns store the provider reference, hosted checkout URL,
-- checkout expiry, provider environment, provider-side status and the
-- idempotency key used for initialization.
-- ---------------------------------------------------------------------------
ALTER TABLE payments
  ADD COLUMN provider_reference VARCHAR(150),
  ADD COLUMN provider_checkout_url TEXT,
  ADD COLUMN checkout_expires_at TIMESTAMPTZ,
  ADD COLUMN provider_mode VARCHAR(10),
  ADD COLUMN provider_status VARCHAR(40),
  ADD COLUMN provider_payment_method VARCHAR(50),
  ADD COLUMN provider_service_fee_cents INTEGER,
  ADD COLUMN idempotency_key VARCHAR(100);

ALTER TABLE payments
  ADD CONSTRAINT payments_provider_mode_allowed
  CHECK (provider_mode IS NULL OR provider_mode IN ('test', 'live'));

ALTER TABLE payments
  ADD CONSTRAINT payments_provider_service_fee_non_negative
  CHECK (provider_service_fee_cents IS NULL OR provider_service_fee_cents >= 0);

-- A Chapa reference must point to one payment attempt only.
CREATE UNIQUE INDEX idx_payments_provider_reference_unique
  ON payments (provider, provider_reference)
  WHERE provider_reference IS NOT NULL;

-- One initialization operation (idempotency key) belongs to one attempt.
CREATE UNIQUE INDEX idx_payments_idempotency_key_unique
  ON payments (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Customer email verification.
-- ---------------------------------------------------------------------------
ALTER TABLE customers
  ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN email_verified_at TIMESTAMPTZ;

-- Accounts created before this migration cannot receive a new verification
-- link for an address that was never captured as unverified. Initialize them
-- as verified so existing demo customers and their orders keep working.
UPDATE customers
SET email_verified = TRUE,
    email_verified_at = COALESCE(created_at, NOW())
WHERE email_verified = FALSE;

-- Single-use verification tokens. Only the SHA-256 hash of a token is stored.
CREATE TABLE email_verification_tokens (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id INTEGER NOT NULL,
  token_hash CHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT email_verification_tokens_hash_unique UNIQUE (token_hash),
  CONSTRAINT email_verification_tokens_hash_format CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  CONSTRAINT email_verification_tokens_customer_fk
    FOREIGN KEY (customer_id) REFERENCES customers (id)
    ON DELETE CASCADE
    ON UPDATE CASCADE
);

CREATE INDEX idx_email_verification_tokens_customer
  ON email_verification_tokens (customer_id, created_at DESC, id DESC);
