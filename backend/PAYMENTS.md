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
   already processed, lock and check the order, mark payment `paid` (with
   `verified_at`), mark order `confirmed`, commit. Any failure rolls back. For
   legacy orders without reserved stock, the transaction also locks products,
   revalidates stock and deducts stock.
6. If the payment is genuine but the order cannot be fulfilled (for example
   insufficient stock or the order is already paid), the transaction rolls
   back, the payment is not marked `paid`, and a row is written to
   `payment_reconciliation_issues` for administrative reconciliation.

Customer redirects are never accepted as proof of payment; no such endpoint
exists.

## Administrative verification

Task 7 added admin authentication and protected admin endpoints. Manual
payments are reviewed through `/api/admin/payments/...` and through the
Orders page of the admin dashboard (see `ADMIN_API.md`).
`approveManualPayment(paymentId, adminId, context)` and
`rejectManualPayment(paymentId, reason, adminId, context)` in
`src/services/paymentService.js` record the administrator, timestamp and
rejection reason, and write an audit log entry. Approval still uses the same
atomic transaction (payment, order, inventory) and reconciliation issue flow.

The seller's order management endpoints expose each payment on an order:

- `GET /api/admin/orders/:orderId` and
  `GET /api/admin/orders/:orderId/payments` show payment method, status,
  transaction reference, bank name, receipt metadata, reviewer, timestamp and
  payment verification history. Private receipt storage keys are never
  returned.
- `GET /api/admin/payments/:id/receipt` returns the receipt image only to an
authenticated admin session and records `payment.receipt_view`.
- `POST /api/admin/payments/:id/approve` marks a bank transfer `paid` only
  after a receipt is uploaded. The order becomes `confirmed` and a
  `pending -> confirmed` row is added to `order_status_history`. For orders
  with `stock_reserved = TRUE`, stock is not deducted again; legacy unreserved
  orders keep the old revalidate-and-deduct path.
- `POST /api/admin/payments/:id/reject` requires a reason (2 to 500
  characters), sets the payment to `rejected` and stores the rejection reason.
  The order status and inventory are not changed. The customer can see the
  reason and can submit a new payment for the same unpaid order.

A customer receipt upload never marks a payment or order as paid. Only an
authorized admin approval or a verified online gateway webhook can do that.
Receipt files stay outside the public dashboard folder and are never served
by a public URL.

## Customer endpoints

- `GET /api/payments/:paymentId`: owner-only payment details.
- `GET /api/payments?page=1&limit=10`: owner-only history, newest first, with
  pagination and order IDs.

Receipt storage keys, status messages, and other internal fields are never
returned by these endpoints.
