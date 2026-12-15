# Payments (Task 6C)

This backend implements manual bank transfer payments, receipt uploads, a
provider abstraction for online payments, webhook verification, and atomic
payment confirmation with stock deduction.

## Payment methods

- `bank_transfer`: customer submits bank details and uploads a receipt. The
  payment goes `submitted` -> `under_review`. It never becomes `paid`
  automatically.
- `online_gateway`: customer starts a hosted checkout. The payment stays
  `pending` until a signed provider webhook is verified server-to-server and
  the payment is confirmed atomically.

Payment statuses: `pending`, `submitted`, `under_review`, `paid`, `failed`,
`rejected`, `refunded`.

Order statuses did not need a new value. Orders stay `pending_payment` during
manual review and become `paid` only after a verified confirmation.

## Manual bank transfer

Bank accounts are stored in the `bank_accounts` table (seller-controlled, no
real account details are seeded or hardcoded). Only active rows are shown to
customers through `GET /api/payments/bank-transfer/accounts`. Until the admin
dashboard exists, the seller can add or disable an account with SQL, for
example:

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

## Online gateway

The active provider is selected with `PAYMENT_GATEWAY` (currently `chapa`).
No provider is configured in the default `.env`, so `POST /api/payments/online`
returns `503 Online payment is not configured.` and creates no payment record.
No payment is ever marked successful without verified provider confirmation.

### Chapa v2 adapter status

The adapter in `src/services/gateway/chapaProvider.js` follows the official
Chapa v2 documentation:

- Hosted payment: `POST https://api.chapa.global/v2/payments/hosted`
  (`amount` in integer cents, `currency`, `merchant_reference`, customer
  object, `Idempotency-Key` header).
- Verification: `GET https://api.chapa.global/v2/payments/{reference}/verify`.
- Webhook signature: `x-chapa-signature` = hex HMAC-SHA256 of the exact raw
  request body using the webhook secret.
- Successful payment webhook: `webhook_type: "payment"`, `event: "payment.success"`,
  `status: "success"`, `amount` in integer cents as a string.
- Webhooks trigger server-to-server verification before fulfillment.

**Integration status:** the adapter is implemented but has NOT been tested
against the real Chapa service. There are no Chapa merchant credentials in this
project. Tests used a local mock HTTP server that follows the documented Chapa
v2 request/response shapes.

Required environment variables (put real values only in `.env`):

| Variable | Purpose |
| --- | --- |
| `PAYMENT_GATEWAY` | Set to `chapa` to enable online payments. |
| `CHAPA_SECRET_KEY` | Chapa private/secret API key. |
| `CHAPA_WEBHOOK_SECRET` | Secret configured in the Chapa webhook settings. |
| `CHAPA_BASE_URL` | Optional; defaults to `https://api.chapa.global`. |
| `CHAPA_CALLBACK_URL` | Optional HTTPS callback URL passed to Chapa. |
| `CHAPA_RETURN_URL` | Optional HTTPS return URL passed to Chapa. |

Configure the webhook URL in the Chapa dashboard as
`https://<your-public-host>/api/payments/webhooks/chapa`.

### Webhook endpoint

`POST /api/payments/webhooks/chapa` (no JWT):

1. Verifies the `x-chapa-signature` over the raw body (401 on failure).
2. Stores the SHA-256 hash of the raw body in `payment_webhook_events`; repeated
   deliveries return 200 with `duplicate: true` and are not processed again.
3. Validates transaction reference, amount, and currency against the payment
   record.
4. Calls the Chapa verify endpoint before confirming a successful payment.
5. Confirms atomically in one PostgreSQL transaction: lock payment, verify not
   already processed, lock and check the order, lock products, revalidate
   stock, deduct stock, mark payment `paid` (with `verified_at`), mark order
   `paid`, commit. Any failure rolls back.
6. If the payment is genuine but the order cannot be fulfilled (for example
   insufficient stock or the order is already paid), the transaction rolls
   back, the payment is not marked `paid`, and a row is written to
   `payment_reconciliation_issues` for administrative reconciliation.

Customer redirects are never accepted as proof of payment; no such endpoint
exists.

## Administrative verification (not exposed)

No admin authentication exists yet. There are no admin payment routes.
`approveManualPayment(paymentId)` and `rejectManualPayment(paymentId, reason)`
exist in `src/services/paymentService.js` for the future admin dashboard, but
no HTTP route calls them. Approval uses the same atomic transaction (payment,
order, inventory). Before exposing them, the admin dashboard must add strong
administrator authentication and authorization and resolve/review rows in
`payment_reconciliation_issues`.

## Customer endpoints

- `GET /api/payments/:paymentId`: owner-only payment details.
- `GET /api/payments?page=1&limit=10`: owner-only history, newest first, with
  pagination and order IDs.

Receipt storage keys, status messages, and other internal fields are never
returned by these endpoints.
