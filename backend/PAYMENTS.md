# Payments (Task 6C) and Chapa API v2 (test mode)

This backend implements manual bank transfer payments, receipt uploads, a
provider abstraction for online payments, Chapa API v2 hosted checkout (test
mode only), webhook verification, and atomic payment confirmation with stock
deduction.

## Payment methods

- `bank_transfer`: customer submits bank details and uploads a receipt. The
  payment goes `submitted` -> `under_review`. It never becomes `paid`
  automatically.
- `online_gateway` with `provider = 'chapa'`: customer starts a hosted Chapa
  checkout (test mode). The payment stays `pending` until the server verifies it
  with Chapa (verify endpoint or signed webhook) and confirms it atomically.
- `simulated` (`SIMULATED PAYMENT (DEMO)`): academic demonstration only. It is
  stored with `provider = 'simulated'`, never contacts a bank or gateway, and
  stays clearly separate from Chapa and bank transfer records.

Payment statuses: `pending`, `submitted`, `under_review`, `paid`, `failed`,
`rejected`, `refunded`. `submitted` and `under_review` are the manual
"awaiting verification" states.

Cart & Orders (Task 6B) creates orders as `pending` and reserves (deducts)
stock at checkout. Orders stay `pending` during payment review and become
`confirmed` only after a verified confirmation. Legacy `pending_payment` and
`paid` order values remain valid. Because checkout already reserved stock,
payment confirmation does not deduct it again when `orders.stock_reserved` is
true. Legacy orders without a reservation still revalidate and deduct stock at
confirmation. Cancelling an unpaid `pending` order restores reserved stock;
customers cannot cancel orders with an active or paid payment.

## Manual bank transfer

Bank accounts are stored in the `bank_accounts` table (seller-controlled, no
real account details are seeded or hardcoded). Only active rows are shown to
customers through `GET /api/payments/bank-transfer/accounts`. The seller can
manage accounts with the protected `/api/admin/bank-accounts` endpoints (see
`ADMIN_API.md`) or with SQL, for example:

```sql
INSERT INTO bank_accounts (bank_name, account_holder_name, account_number, instructions)
VALUES ('<bank name>', '<account holder>', '<account number>', '<optional instructions>');
```

Endpoints (JWT required):

- `GET /api/payments/bank-transfer/accounts`: active bank accounts.
- `POST /api/payments/bank-transfer`: body `{ "orderId": 1, "bankName": "...", "transactionReference": "..." }`.
  The amount always comes from `orders.total_amount`. Duplicate active payments
  are rejected with 409.
- `POST /api/payments/:paymentId/receipt`: multipart upload with field
  `receipt`. Accepts JPEG, PNG and WebP only (real bytes are checked), maximum
  5 MB. Files are stored under `RECEIPT_STORAGE_DIR` (default
  `backend/storage/receipts`) with random names. The folder is not served
  publicly.
- `GET /api/payments/:paymentId/receipt`: owner-only receipt download.

## Chapa API v2 hosted checkout (test mode only)

The adapter is in `src/services/gateway/chapaProvider.js` and the business
logic is in `src/services/paymentService.js`.

Test mode is enforced: `CHAPA_SECRET_KEY` must be empty or start with
`CHAPA_TEST_`. A `CHAPA_LIVE_` key or any other prefix stops the server at
startup. When `PAYMENT_GATEWAY` is empty and a test key is set, `chapa` is
selected automatically. No payment is ever marked successful without verified
provider evidence, and a browser redirect never marks a payment paid.

Chapa API calls (base URL from `CHAPA_BASE_URL`, default
`https://api.chapa.global`):

- Methods: `GET /v2/payments/methods`. The list is cached for 5 minutes and
  filtered to methods that can process payments and support ETB.
- Hosted checkout: `POST /v2/payments/hosted` with `Authorization: Bearer
  <CHAPA_SECRET_KEY>`, `Idempotency-Key`, `amount` in integer cents (minimum
  100, taken from the server-side order total, currency ETB), `currency`,
  `merchant_reference` (at most 20 characters), optional
  `preferred_payment_methods[]`, `customer`, `callback_url`/`return_url` when
  set, and metadata. The response `checkout_url` is stored as
  `provider_checkout_url`; the Chapa reference (last URL segment) is stored as
  `provider_reference`.
- Verification: `GET /v2/payments/{reference}/verify`. The server compares
  amount (cents), currency (ETB) and merchant reference with its own record.
  Real Chapa v2 reports the total the customer paid. When the customer pays
  Chapa's processing fee, that total is the order amount plus `service_fee`
  (for example order 2,080.00 ETB + fee 52.00 ETB = verified amount 2,132.00
  ETB). The server accepts the exact order amount or the order amount plus the
  reported service fee. Any other amount, including any underpayment, is a
  mismatch and opens a reconciliation issue.

Payment records store `provider`, `provider_reference`,
`provider_checkout_url`, `checkout_expires_at`, `provider_mode` (`test`),
`provider_status`, `provider_payment_method`, `provider_service_fee_cents` and
`idempotency_key`. One active (`pending`) payment per order is enforced with a
partial unique index; a second start returns 409.

Customer endpoints (JWT required):

- `GET /api/payments/chapa/methods`: `{ provider, configured, mode, currency, methods[] }`.
  When Chapa is not configured returns `configured: false` and `methods: []`.
- `POST /api/payments/chapa/initiate` (alias `POST /api/payments/online`):
  body `{ "orderId": 1, "preferredPaymentMethods": ["telebirr"] }`
  (`preferredPaymentMethods` is optional). Amount and currency are never read
  from the request body. Returns `201` with `payment`, `checkoutUrl`,
  `provider`, `providerReference`, `mode`, `expiresAt`.
- `POST /api/payments/:paymentId/chapa/verify`: owner-only. Asks the server to
  verify the payment with Chapa. Returns `outcome` (`paid`,
  `already_processed`, `pending`, `failed`, `cancelled`,
  `reconciliation_required`, `not_pending`), `payment` and `order`. The request
  body must be empty. A 502 error means Chapa could not be reached; the payment
  stays pending and is not marked failed or paid.
- `POST /api/payments/:paymentId/cancel`: owner-only. Cancels a pending Chapa
  attempt so a new attempt can start. The local attempt is marked failed with a
  cancellation status message; the order stays `pending` and stock stays
  reserved.

Status handling: `paid` (verified success, order confirmed, stock not deducted
again), `pending` (no change, retry later), `failed`/`cancelled` (attempt is
marked `failed`, customer can start a new attempt; duplicate attempts are
blocked by the unique index), and mismatches or an order that cannot be
fulfilled (payment confirmed but amount/currency/reference differs, or order
cannot be confirmed) never mark the order paid and write a row to
`payment_reconciliation_issues` for admin review.

Required environment variables (put real values only in `.env`):

| Variable | Purpose |
| --- | --- |
| `PAYMENT_GATEWAY` | Optional. Leave empty to auto-select `chapa` when a test key is set. |
| `CHAPA_SECRET_KEY` | Chapa test private key. Must start with `CHAPA_TEST_`. |
| `CHAPA_WEBHOOK_SECRET` | Secret configured in the Chapa webhook settings (HMAC-SHA256). |
| `CHAPA_WEBHOOK_USERNAME` / `CHAPA_WEBHOOK_PASSWORD` | Optional Basic Auth alternative for webhook delivery. |
| `CHAPA_BASE_URL` | Optional; defaults to `https://api.chapa.global`. |
| `CHAPA_CALLBACK_URL` | Optional HTTPS callback URL passed to Chapa. |
| `CHAPA_RETURN_URL` | Optional HTTPS return URL passed to Chapa. |

**Integration status (28 December 2026):** the adapter was tested against the
real Chapa test environment (`https://api.chapa.global` and
`checkout.chapa.global`) with a `CHAPA_TEST_` key. Real flows completed: test
payment methods call, ETB hosted checkout, test-mode payment, server
verification, payment paid and order confirmed, cancel + retry, and the admin
dashboard display. A real Chapa sandbox verify exposed BUG-02 (verified amount
includes the service fee); it is fixed and covered by `CH-35`. Real webhook
delivery was not tested because no public HTTPS callback URL or webhook secret
is configured. No live key and no real money were used. See
`FUNCTIONAL_TEST_REPORT.md` section 8 for details, evidence and screenshots.

### Webhook endpoint

`POST /api/payments/webhooks/chapa` (no JWT):

1. Verifies the signature over the exact raw body. Preferred method:
   `x-chapa-signature` = hex HMAC-SHA256 of the raw body with
   `CHAPA_WEBHOOK_SECRET`. Alternative: Basic Auth with
   `CHAPA_WEBHOOK_USERNAME` / `CHAPA_WEBHOOK_PASSWORD`. An invalid or missing
   signature returns 401.
2. Stores the SHA-256 hash of the raw body in `payment_webhook_events`; repeated
   deliveries return 200 with `outcome: "already_processed"` and are not
   processed again.
3. Rejects `mode` values that are not `test`, and rejects unknown references,
   or amount/currency values that differ from the payment record.
4. Calls the Chapa verify endpoint before confirming a successful payment.
   Non-payment events and ignored event kinds return 200 with
   `outcome: "ignored"`.
5. Confirms atomically in one PostgreSQL transaction: lock payment, verify not
   already processed, lock and check the order, mark payment `paid` (with
   `verified_at`), mark order `confirmed`, commit. Any failure rolls back. For
   legacy orders without reserved stock, the transaction also locks products,
   revalidates stock and deducts stock.
6. If the payment is genuine but the order cannot be fulfilled (for example
   insufficient stock or the order is already paid), the transaction rolls
   back, the payment is not marked `paid`, and a row is written to
   `payment_reconciliation_issues` for administrative reconciliation.

Configure the webhook URL in the Chapa dashboard as
`https://<your-public-host>/api/payments/webhooks/chapa`.

## Administrative verification

Manual payments are reviewed through `/api/admin/payments/...` and through the
Orders page of the admin dashboard (see `ADMIN_API.md`).
`approveManualPayment` and `rejectManualPayment` in
`src/services/paymentService.js` record the administrator, timestamp and
rejection reason, and write an audit log entry. Approval still uses the same
atomic transaction (payment, order, inventory) and reconciliation issue flow.

Chapa payments:

- `POST /api/admin/payments/:id/approve` and
  `POST /api/admin/payments/:id/reject` return 409 for Chapa payments. An admin
  cannot mark a Chapa payment paid or rejected by hand.
- `POST /api/admin/payments/:id/verify-chapa` (no request body) asks the server
  to verify the payment with Chapa and returns the same `outcome` values as the
  customer verify endpoint. Only a verified Chapa success confirms the order.
- Admin payment responses expose `provider`, `providerReference`,
  `providerMode`, `providerStatus`, `providerPaymentMethod`,
  `checkoutExpiresAt`, `transactionReference` and `gatewayTransactionId`. The
  service fee is stored in `payments.provider_service_fee_cents` but is not
  returned by the admin payment API or shown in the admin payment modal. The
  admin Payments page shows a `CHAPA · TEST` badge, a test-mode banner, these
  fields and a **Verify with Chapa** button for pending Chapa payments.

The seller's order management endpoints expose each payment on an order:

- `GET /api/admin/orders/:orderId` and
  `GET /api/admin/orders/:orderId/payments` show payment method, status,
  transaction reference, bank name, receipt metadata, reviewer, timestamp and
  payment verification history. Private receipt storage keys are never
  returned.
- `GET /api/admin/payments/:id/receipt` returns the receipt image only to an
  authenticated admin session and records `payment.receipt_view`.

A customer receipt upload never marks a payment or order as paid. Only an
authorized admin approval (bank transfer), a simulated completion (demo only)
or a verified Chapa result can do that. Receipt files stay outside the public
dashboard folder and are never served by a public URL.

## Customer payment endpoints

- `GET /api/payments/:paymentId`: owner-only payment details.
- `GET /api/payments?page=1&limit=10`: owner-only history, newest first, with
  pagination and order IDs.

Receipt storage keys, status messages, and other internal fields are never
returned by these endpoints.

## Email verification (removed, 28 December 2026)

Email verification is no longer required. Customers can register, log in and
check out without verifying their email address. `POST /api/orders/checkout`
never returns `EMAIL_NOT_VERIFIED`.

Removed:

- The checkout email-verification check in the order service.
- Verification email sending at registration.
- `GET /verify-email`, `POST /api/auth/verify-email` and
  `POST /api/auth/verify-email/resend`.
- `services/emailService.js`, `services/emailVerificationService.js`, the
  Nodemailer dependency and the SMTP / email environment settings. SMTP
  credentials are not read or logged.
- The Android email-verification banner and the checkout verification-required
  card, with their view-model and repository methods.

Kept for existing data (nothing was deleted):

- Migration `012_chapa_email_verification.sql` already added
  `customers.email_verified`, `customers.email_verified_at` and the
  `email_verification_tokens` table. These columns and rows stay in the
  database. New registrations still get the column default (`FALSE`), but the
  value has no effect on login, profile or checkout.
- Customer API responses still include `emailVerified` and
  `emailVerifiedAt`.
- Bank transfer, Chapa and simulated payment flows are unchanged.
