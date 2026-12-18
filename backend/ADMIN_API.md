# Admin API (Task 7)

Backend-only admin foundation for Local Skincare Ethiopia.

- Admin accounts are separate from customer accounts (`admins` table).
- Admin tokens use a separate signing key, issuer, audience and `tokenType`
  claim. Customer tokens cannot access admin routes. Admin tokens cannot access
  customer routes.
- There is no public admin registration endpoint.
- Sensitive actions are recorded in `admin_audit_logs`.

Base URL locally: `http://localhost:5000`

## Environment configuration

Add these values to `backend/.env` when needed. Put real values only in `.env`,
never in source control. `.env.example` contains placeholders only.

| Variable | Purpose |
| --- | --- |
| `ADMIN_JWT_SECRET` | Optional separate admin JWT secret (at least 32 characters). If empty, a domain-separated admin key is derived from `JWT_SECRET`. |
| `ADMIN_JWT_EXPIRES_IN` | Admin token lifetime. Default `12h`. |
| `RECEIPT_STORAGE_DIR` | Private receipt folder used by admin receipt downloads. Same setting as Task 6C. |

Admin creation script reads `ADMIN_FULL_NAME`, `ADMIN_EMAIL`,
`ADMIN_PASSWORD` and optional `ADMIN_IS_ACTIVE` (`true` or `false`).

## Initial admin setup

Use the protected CLI script. Credentials are never hardcoded and no password
or hash is printed.

```bash
cd backend
ADMIN_FULL_NAME="Store Owner" \
ADMIN_EMAIL="owner@example.com" \
ADMIN_PASSWORD="a-strong-password-123" \
ADMIN_IS_ACTIVE=true \
npm run admin:create
```

Success output:

```
Admin created: id=1, email=owner@example.com, active=true
```

Duplicate email exits with code 1 and prints a safe error.

## Admin authentication

### `POST /api/admin/auth/login`

No token required. Rate limit: 5 failed attempts per 15 minutes per IP + email
(in-memory, single-process). Excess attempts return `429` with `Retry-After`.

Request:

```json
{
  "email": "owner@example.com",
  "password": "a-strong-password-123"
}
```

Success `200`:

```json
{
  "admin": {
    "id": 1,
    "fullName": "Store Owner",
    "email": "owner@example.com",
    "isActive": true,
    "lastLoginAt": "2026-12-15T12:00:00.000Z",
    "createdAt": "2026-12-15T11:00:00.000Z",
    "updatedAt": "2026-12-15T12:00:00.000Z"
  },
  "token": "<admin-jwt>",
  "tokenType": "Bearer",
  "expiresIn": "12h"
}
```

Errors: `400` missing email/password, `401` wrong credentials, `403` inactive
admin (after correct password), `429` too many failures.

Use the token on every other admin endpoint:

```
Authorization: Bearer <admin-jwt>
```

### `GET /api/admin/auth/me`

Returns the current admin. The admin ID always comes from the verified token.

### `GET /api/admin/admins`

Lists admin accounts without password hashes.

### `PATCH /api/admin/admins/:id/status`

Body: `{ "isActive": false }`.

- Deactivation takes effect immediately for existing tokens.
- An admin cannot deactivate their own account (`409`).
- The last active admin cannot be deactivated (`409`).

## Error format

All errors use:

```json
{ "error": { "status": 400, "message": "Validation message." } }
```

Common statuses: `400` validation, `401` missing/invalid token, `403` inactive
admin, `404` missing resource, `409` conflict/duplicate/ineligible state,
`429` rate limit. Server errors return a generic `500` message.

## Bank accounts

Admin endpoints manage `bank_accounts`. Customer endpoint
`GET /api/payments/bank-transfer/accounts` is unchanged and returns active
accounts only.

- `GET /api/admin/bank-accounts?page=1&limit=20&isActive=true`
  Lists all bank accounts including inactive ones. Optional `isActive` filter.
- `GET /api/admin/bank-accounts/:id`
  Returns one bank account.
- `POST /api/admin/bank-accounts`
  Body:

  ```json
  {
    "bankName": "Commercial Bank of Ethiopia",
    "accountHolderName": "Local Skincare Ethiopia",
    "accountNumber": "1000123456789",
    "instructions": "Use your order number as reference.",
    "isActive": true
  }
  ```

  Duplicate bank name + account number (case-insensitive) returns `409`.
  Returns `201` with `{ "bankAccount": { ... } }`.

- `PATCH /api/admin/bank-accounts/:id`
  Updates `bankName`, `accountHolderName`, `accountNumber` or `instructions`.
  Use the status endpoint for `isActive`. Returns `200` with `{ "bankAccount": ... }`.
- `PATCH /api/admin/bank-accounts/:id/status`
  Body: `{ "isActive": false }`. Returns `200` with `{ "bankAccount": ... }`.

Bank account response fields: `id`, `bankName`, `accountHolderName`,
`accountNumber`, `instructions`, `isActive`, `createdAt`, `updatedAt`.

## Manual payment review workflow

1. Customer submits bank transfer and uploads a receipt. Status becomes
   `under_review`.
2. Admin lists awaiting payments:
   `GET /api/admin/payments/awaiting-review?status=under_review&page=1&limit=20`
   (`status` optional: `submitted` or `under_review`).
3. Admin views details: `GET /api/admin/payments/:id`.
   Includes customer, order summary, receipt metadata and review fields. The
   private receipt storage path is never returned.
4. Admin views receipt securely:
   `GET /api/admin/payments/:id/receipt`. Admin token required. The view is
   recorded as `payment.receipt_view` in the audit log.
5. Admin approves: `POST /api/admin/payments/:id/approve`. No body required.
   - Reuses the existing confirmation transaction (payment and order updates,
     rollback on failure).
   - The payment becomes `paid` and the order becomes `confirmed`. The
     confirmation writes a `pending -> confirmed` row to
     `order_status_history`.
   - Orders checked out through Task 6B already have `stock_reserved = TRUE`.
     Their stock is not deducted again. Legacy unreserved orders still lock,
     revalidate and deduct stock at confirmation.
   - Records `reviewedBy`, `reviewedAt`, `verifiedAt`.
   - Duplicate approval returns `409`; rejected payments cannot be approved.
   - If stock is insufficient, the transaction rolls back, payment stays
     `under_review`, and a reconciliation issue is opened. Response outcome is
     `reconciliation_required` with `issueType`.
   - Success response:

     ```json
     {
       "outcome": "paid",
       "payment": { "id": 1, "status": "paid", "reviewedBy": { "id": 1, "fullName": "...", "email": "..." }, "...": "..." }
     }
     ```

6. Admin rejects: `POST /api/admin/payments/:id/reject`

   ```json
   { "reason": "Receipt amount does not match the order total." }
   ```

   - `reason` is required (2 to 500 characters).
   - Sets payment status `rejected`, stores `rejectionReason`, `reviewedBy`,
     `reviewedAt`. The reason is shown to the customer and to admins.
   - Stock and order status are not changed.
   - Rejecting a paid or already rejected payment returns `409`.

## Orders (seller order management)

All order endpoints require a valid active admin token. Customer tokens are
rejected with `401`. Every query uses parameterized SQL, and all status changes
run in a PostgreSQL transaction with an audit log entry.

### Order statuses and transitions

| Status | Meaning | Allowed next steps |
| --- | --- | --- |
| `pending` | New unpaid order; stock is reserved | `confirmed`, `cancelled` |
| `pending_payment` | Legacy unpaid order | `confirmed`, `cancelled` |
| `confirmed` | Payment verified | `processing` |
| `processing` | Being prepared for dispatch | `shipped` |
| `shipped` | Sent for delivery | `delivered` |
| `delivered` | Completed delivery | none |
| `cancelled` | Cancelled order | none |
| `paid` | Legacy value kept valid for old data | none |

Backend rules for `PATCH /api/admin/orders/:orderId/status`:

- Only the transitions in the table are allowed. Other changes return `409`.
- `pending -> confirmed` requires a `paid` payment for the order. Bank transfer
  approval already performs this transition automatically, so manual
  confirmation without a verified payment returns `409`.
- Cancelling is allowed only from `pending` or `pending_payment` and only when
  the order has no active or paid payment (`pending`, `submitted`,
  `under_review`, `paid`). An active payment must be rejected or resolved
  first. Confirmed or paid orders cannot be cancelled because there is no
  refund flow.
- Cancelling an order with `stock_reserved = TRUE` restores reserved stock
  once and sets `stock_reserved = FALSE` and `cancelled_at = NOW()`.
- Every successful change records a row in `order_status_history` with the old
  status, new status, admin ID, optional reason and timestamp. It also writes
  `order.status_update` or `order.cancel` to `admin_audit_logs`.

### `GET /api/admin/orders`

Lists all customer orders with filtering, search, sorting and pagination.

Query parameters:

| Name | Values | Default |
| --- | --- | --- |
| `page` | integer >= 1 | `1` |
| `limit` | integer 1 to 100 | `20` |
| `search` | text; matches order reference, customer full name or customer phone (case-insensitive, partial match) | none |
| `status` | `pending`, `pending_payment`, `confirmed`, `processing`, `shipped`, `delivered`, `cancelled` | none |
| `paymentStatus` | `pending`, `submitted`, `under_review`, `paid`, `failed`, `rejected`, `refunded` | none |
| `paymentMethod` | `bank_transfer`, `online_gateway` | none |
| `dateFrom`, `dateTo` | calendar date `YYYY-MM-DD`; inclusive day range on order creation date | none |
| `sort` | `newest` or `oldest` | `newest` |

`status`, `paymentStatus` and `paymentMethod` refer to the latest payment for
the order. Invalid values, invalid dates, or `dateFrom` after `dateTo` return
`400`.

Success `200`:

```json
{
  "orders": [
    {
      "id": 12,
      "orderReference": "LS-20261218-A1B2C3D4",
      "status": "pending",
      "currency": "ETB",
      "subtotal": 4180,
      "deliveryFee": 100,
      "total": 4280,
      "itemCount": 3,
      "createdAt": "2026-12-18T12:00:00.000Z",
      "updatedAt": "2026-12-18T12:00:00.000Z",
      "cancelledAt": null,
      "customer": {
        "id": 5,
        "fullName": "Test Buyer",
        "email": "buyer@example.com",
        "phone": "+251911111111"
      },
      "payment": {
        "id": 8,
        "paymentMethod": "bank_transfer",
        "status": "under_review",
        "amount": 4280,
        "currency": "ETB",
        "bankName": "Commercial Bank of Ethiopia",
        "transactionReference": "BT-123",
        "createdAt": "2026-12-18T12:05:00.000Z",
        "verifiedAt": null
      },
      "availableStatuses": ["cancelled"]
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

`payment` is `null` when the order has no payment. `availableStatuses` lists
the status changes currently allowed by the backend for that order.

### `GET /api/admin/orders/:orderId`

Returns the full order for seller review. `404` when the order does not exist;
`400` for an invalid ID.

Success `200` response `{ "order": { ... } }` includes:

- Order summary: `id`, `orderReference`, `status`, `currency`, `subtotal`,
  `deliveryFee`, `total`, `itemCount`, `stockReserved`, `createdAt`,
  `updatedAt`, `cancelledAt`, `availableStatuses`.
- `customer`: `id`, `fullName`, `email`, `phone`.
- `delivery`: `recipientName`, `phone`, `region`, `city`, `subcity`, `woreda`,
  `address`, `instructions`.
- `items`: `id`, `productId`, `productName`, `imageUrl` (primary product image
  or `null`), `unitPrice`, `quantity`, `lineSubtotal`. Values are snapshots
  saved at checkout.
- `payments`: all payments for the order, newest first, with `id`,
  `paymentMethod`, `status`, `amount`, `currency`, `transactionReference`,
  `gatewayTransactionId`, `provider`, `bankName`, `hasReceipt`,
  `receiptUploadedAt`, `receiptMimeType`, `receiptSizeBytes`, `statusMessage`,
  `rejectionReason`, `reviewedAt`, `reviewedBy`, `verifiedAt`, `createdAt`,
  `updatedAt`. The private `receipt_storage_key` is never returned.
- `paymentHistory`: audit entries for the order's payments (`payment.approve`,
  `payment.reject`, `payment.receipt_view`) with admin and timestamp.
- `statusHistory`: every status change for the order (old status, new status,
  reason, timestamp, admin or `null` for system/customer actions).

### `GET /api/admin/orders/:orderId/payments`

Returns payments and payment review history for one order:

```json
{
  "orderId": 12,
  "orderReference": "LS-20261218-A1B2C3D4",
  "orderStatus": "pending",
  "payments": ["...same payment shape as order details..."],
  "paymentHistory": ["...same audit entries as order details..."]
}
```

`404` when the order does not exist.

### `PATCH /api/admin/orders/:orderId/status`

Request body:

```json
{ "status": "processing", "reason": "Optional admin note, up to 500 characters" }
```

`status` is required. `reason` is optional. Unknown fields return `400`.
Success `200` returns `{ "order": { ...full order details... } }` with the new
status, `availableStatuses` and `statusHistory`.

Errors: `400` invalid input, `401` missing/invalid admin token, `403` inactive
admin, `404` order not found, `409` invalid transition, confirmation without a
verified payment, or cancellation with an active/paid payment.

### `GET /api/admin/payments/:id/receipt`

The receipt is private: it is stored outside the public dashboard folder and
is returned only for an authenticated admin. The response sets
`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` and an
inline file name. Each view writes `payment.receipt_view` to the audit log.

## Payment reconciliation

- `GET /api/admin/reconciliation-issues?status=open&page=1&limit=20`
  Lists issues. `status` optional: `open` or `resolved`. Includes payment,
  order and customer summary.
- `GET /api/admin/reconciliation-issues/:id`
  Returns one issue with associated order and payment information.
- `POST /api/admin/reconciliation-issues/:id/resolve`

  ```json
  { "resolutionNote": "Customer was contacted and stock was restocked." }
  ```

  Sets status `resolved`, records `resolvedBy`, `resolvedAt` and
  `resolutionNote`. Resolving does not mark the payment or order paid.
  Resolving an already resolved issue returns `409`.

## Products and inventory

- `GET /api/admin/products?page=1&limit=20&search=&categoryId=&isAvailable=`
  Lists all products including inactive products.
- `GET /api/admin/products/:id`
  Returns one product including inactive products, images and timestamps.
- `POST /api/admin/products`

  ```json
  {
    "name": "Test Product",
    "slug": "optional-slug",
    "description": "Optional description",
    "price": 1250.5,
    "stockQuantity": 20,
    "categoryId": 6,
    "rating": 4.5,
    "isAvailable": true
  }
  ```

  Required: `name`, `price`, `stockQuantity`, `categoryId`. `slug` is generated
  from the name when omitted. Prices must be non-negative with at most 2
  decimal places. Stock must be a non-negative integer. Unknown category returns
  `400`. Duplicate slug returns `409`.
- `PATCH /api/admin/products/:id`
  Updates `name`, `slug`, `description`, `price`, `categoryId` or `rating`.
  `stockQuantity` must use the stock endpoint. `isAvailable` must use the
  status endpoint. Returns `200` with `{ "product": ... }`.
- `PATCH /api/admin/products/:id/status`
  Body: `{ "isAvailable": false }` to deactivate or `true` to activate.
- `POST /api/admin/products/:id/stock`

  ```json
  { "newQuantity": 25, "reason": "New stock delivery" }
  ```

  Creates an `inventory_adjustments` row with admin, previous quantity, new
  quantity, reason and timestamp. Negative, non-integer, or unchanged quantity
  returns `400`. Returns `{ "product": ..., "adjustment": ... }`.
- `GET /api/admin/products/:id/inventory-adjustments?page=1&limit=20`
  Returns stock adjustment history newest first with administrator attribution.

## Dashboard

### `GET /api/admin/dashboard/summary`

Uses SQL aggregates and limited queries. Response:

```json
{
  "summary": {
    "totalProducts": 10,
    "activeProducts": 10,
    "totalCustomers": 0,
    "totalOrders": 0,
    "ordersPendingPayment": 0,
    "ordersPending": 0,
    "ordersConfirmed": 0,
    "ordersProcessing": 0,
    "ordersShipped": 0,
    "ordersDelivered": 0,
    "ordersCancelled": 0,
    "pendingPayments": 0,
    "paymentsAwaitingReview": 0,
    "openReconciliationIssues": 0,
    "verifiedPaidOrders": 0,
    "verifiedRevenue": 0,
    "currency": "ETB"
  },
  "recentOrders": [],
  "recentPaymentActivity": []
}
```

Revenue rules: `verifiedRevenue` sums `orders.total_amount` only for orders
with a settled status (`paid`, `confirmed`, `processing`, `shipped` or
`delivered`) that have a `paid` payment with `verified_at` set. Pending and
rejected payments are excluded. `ordersPendingPayment` counts orders with
status `pending` or `pending_payment`; `ordersPending`, `ordersConfirmed`,
`ordersProcessing`, `ordersShipped`, `ordersDelivered` and `ordersCancelled`
count each status separately. `recentOrders` and `recentPaymentActivity` return
the 10 newest rows. Each recent order also includes `orderReference`,
`itemCount`, `customer.phone` and its latest payment method and status
(`payment`).

## Audit logging

Recorded in `admin_audit_logs` with admin ID, action, entity, details, IP
address and timestamp. Actions include: `admin.login`, `admin.activate`,
`admin.deactivate`, `bank_account.create`, `bank_account.update`,
`bank_account.activate`, `bank_account.deactivate`, `payment.receipt_view`,
`payment.approve`, `payment.reject`, `reconciliation.resolve`,
`product.create`, `product.update`, `product.activate`, `product.deactivate`,
`inventory.adjust`, `order.status_update`, `order.cancel`.

## Known limitations

- Admin login rate limiting is in-memory. A multi-process deployment needs a
  shared store.
- Admin JWT logout/revocation is not implemented. Deactivation blocks existing
  tokens immediately; short token lifetimes limit exposure.
- Product image management is not part of Task 7.
- Cancelling a confirmed/paid order is blocked because there is no refund
  flow. An admin must reject or resolve an active payment before cancelling an
  unpaid order.
- Only the Order Management section is implemented in the dashboard UI for
  Task 7. The Payments, Bank Accounts, Inventory and Reconciliation sidebar
  items still use placeholder pages, although their backend endpoints exist.
- Online gateway payments are shown in order details but are never approved or
  rejected manually. Only signed provider webhooks with server-to-server
  verification can mark them `paid`.
