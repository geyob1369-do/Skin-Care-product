# Local Skincare Backend

Node.js, Express and PostgreSQL API for Luma Skin Care (Local Skincare Ethiopia).

Base URL locally: `http://localhost:5000`

Related documents:

- `PAYMENTS.md`: payment methods, receipts, online gateway and webhooks.
- `ADMIN_API.md`: admin authentication, products, inventory, payments and dashboard.

## Setup

```bash
cd backend
npm install
cp .env.example .env
# Set DB_PASSWORD and a JWT_SECRET of at least 32 characters in .env
npm run db:migrate
npm run db:seed
npm start
```

Required environment variables: `PORT`, `DB_HOST`, `DB_PORT`, `DB_NAME`,
`DB_USER`, `DB_PASSWORD`, `JWT_SECRET`, `JWT_EXPIRES_IN`. Optional:
`DELIVERY_FEE` (default `100` ETB). Payment and admin variables are listed in
`PAYMENTS.md` and `ADMIN_API.md`.

## Android app integration

The Android app (`app/`, Kotlin + Jetpack Compose) uses the customer endpoints
documented below: `POST /api/auth/register`, `POST /api/auth/login`,
`GET /api/users/me`, `GET /api/categories`, `GET /api/products`,
`GET /api/products/featured`, `GET /api/products/:id`, the cart endpoints,
`POST /api/orders/checkout`, `GET /api/orders`, `GET /api/orders/:orderId` and
`POST /api/orders/:orderId/cancel`.

- Emulator: the app's default base URL is `http://10.0.2.2:5000/`, which maps
  to the host machine. Start the backend with `cd backend && npm start`.
- Physical device: phone and computer must be on the same Wi-Fi network. Build
  the app with the computer's LAN IP:
  `./gradlew :app:assembleDebug -PapiBaseUrl=http://<host-lan-ip>:5000/`.
  The default `app.listen(config.port)` accepts connections on all interfaces in
  a normal Node.js setup; allow inbound TCP port 5000 in the host firewall
  (Windows Defender Firewall: allow Node.js on a private network).
- USB-connected device alternative (also works if the backend is bound to
  loopback only): run `adb reverse tcp:5000 tcp:5000` and build with
  `-PapiBaseUrl=http://127.0.0.1:5000/`.
- Do not put `JWT_SECRET` or other backend secrets in the Android app. The app
  only stores the customer's own JWT in encrypted app-private storage.

## Conventions

- Customer routes require `Authorization: Bearer <customer-jwt>`.
- Admin tokens are rejected on customer routes. Customer tokens are rejected on
  admin routes.
- All errors use: `{ "error": { "status": 400, "message": "..." } }`.
- Money is handled as ETB with 2 decimal places. Prices and totals always come
  from PostgreSQL, never from the request body.
- Customer ownership is always checked with the customer ID from the JWT.

## Cart API

All cart endpoints require a valid customer JWT. Each customer has one
persistent cart stored in PostgreSQL. A customer can never read or change
another customer's cart.

### `GET /api/cart`

Returns the cart. An empty cart is created on first access.

Success `200`:

```json
{
  "cart": {
    "id": 1,
    "items": [
      {
        "id": 4,
        "productId": 6,
        "productName": "Gentle Oat Cleanser",
        "imageUrl": "https://...",
        "unitPrice": 1250,
        "quantity": 2,
        "subtotal": 2500,
        "stockQuantity": 18,
        "isAvailable": true
      }
    ],
    "totalItems": 2,
    "subtotal": 2500
  }
}
```

### `POST /api/cart/items`

Request body:

```json
{ "productId": 6, "quantity": 2 }
```

- `productId` must exist and be available; otherwise `404` or `409`.
- `quantity` must be an integer from 1 to 1000.
- Adding a product already in the cart increases its quantity (no duplicate
  line is created).
- Quantity must not exceed current stock (`409`).
- Client prices are ignored.

Returns `201` when a new line is created, or `200` when an existing line is
increased. Response: `{ "cart": { ... } }`.

### `PATCH /api/cart/items/:itemId`

Request body:

```json
{ "quantity": 3 }
```

Sets the quantity (integer 1 to 1000). Checks product availability and stock.
Returns `200` with `{ "cart": { ... } }`. A missing or foreign item returns
`404`.

### `DELETE /api/cart/items/:itemId`

Removes one item. Returns `200` with the updated cart. A missing or foreign
item returns `404`.

### `DELETE /api/cart`

Removes all items from the customer's cart. Returns `200` with the empty cart.

## Orders API

All order endpoints require a valid customer JWT. Customers can only access
their own orders; another customer's order returns `404`.

### `POST /api/orders/checkout`

Creates one order from the authenticated customer's cart. `POST /api/orders` is
kept as a compatibility alias for the same operation.

Request body:

```json
{
  "delivery": {
    "recipientName": "Test Buyer",
    "phone": "+251911111111",
    "region": "Addis Ababa",
    "city": "Addis Ababa",
    "subcity": "Bole",
    "woreda": "Woreda 03",
    "address": "Bole Road, Building 12, Apartment 4",
    "instructions": "Call when arriving"
  }
}
```

Delivery validation:

- `recipientName`: 2 to 150 characters.
- `phone`: required valid phone number (7 to 15 digits).
- `region`, `city`, `subcity`, `woreda`: required, 2 to 100 characters each.
- `address`: 5 to 500 characters (specific delivery address).
- `instructions`: optional string, up to 500 characters.

Checkout behavior:

1. One PostgreSQL transaction locks the cart and product rows in ID order.
2. Verifies the cart is not empty, each product is available, and stock is
   sufficient.
3. Calculates unit prices, line subtotals, subtotal, delivery fee and total on
   the server. Request prices, totals and item lists are ignored.
4. Deducts inventory safely with a conditional `UPDATE` that prevents negative
   stock.
5. Generates a unique order reference such as `LS-20261218-A1B2C3D4`.
6. Saves the order and snapshot rows in `order_items` with product name, unit
   price and line subtotal.
7. Clears the cart only after order creation succeeds.
8. Commits once. Any failure rolls back stock changes, order rows and cart
   clearing.

Duplicate checkout requests are practical to prevent: the cart row lock makes
the second concurrent request wait, then it sees an empty cart and returns
`400 Cart is empty.` The cart is also cleared by the first successful checkout.

Success `201`:

```json
{
  "order": {
    "id": 1,
    "orderReference": "LS-20261218-A1B2C3D4",
    "status": "pending",
    "currency": "ETB",
    "subtotal": 4180,
    "deliveryFee": 100,
    "total": 4280,
    "createdAt": "2026-12-18T12:00:00.000Z",
    "updatedAt": "2026-12-18T12:00:00.000Z",
    "cancelledAt": null,
    "delivery": {
      "recipientName": "Test Buyer",
      "phone": "+251911111111",
      "region": "Addis Ababa",
      "city": "Addis Ababa",
      "subcity": "Bole",
      "woreda": "Woreda 03",
      "address": "Bole Road, Building 12, Apartment 4",
      "instructions": "Call when arriving"
    },
    "items": [
      {
        "id": 1,
        "productId": 6,
        "productName": "Gentle Oat Cleanser",
        "unitPrice": 1250,
        "quantity": 2,
        "lineSubtotal": 2500
      }
    ]
  }
}
```

Errors: `400` invalid delivery or empty cart, `401` missing/invalid token,
`404` product not found, `409` unavailable product or insufficient stock.

### `GET /api/orders?page=1&limit=10`

Returns the customer's order history, newest first. `page` defaults to 1,
`limit` defaults to 10 (maximum 100).

```json
{
  "orders": [
    {
      "id": 1,
      "orderReference": "LS-20261218-A1B2C3D4",
      "status": "pending",
      "currency": "ETB",
      "subtotal": 4180,
      "deliveryFee": 100,
      "total": 4280,
      "createdAt": "2026-12-18T12:00:00.000Z"
    }
  ],
  "pagination": { "page": 1, "limit": 10, "total": 1, "totalPages": 1 }
}
```

### `GET /api/orders/:orderId`

Returns the full order with delivery details and item snapshots. Same shape as
the checkout response order. Returns `404` if the order does not exist or
belongs to another customer.

### `POST /api/orders/:orderId/cancel`

No request body. Cancels the authenticated customer's order.

- Allowed only while the order is unpaid: `pending` (also legacy
  `pending_payment`).
- Rejected with `409` when the order is `confirmed`, `processing`, `shipped`,
  `delivered`, `paid`, already `cancelled`, or has an active/completed payment
  (`pending`, `submitted`, `under_review`, `paid`).
- Restores reserved stock in the same transaction, once. `stock_reserved` is
  cleared so a repeated cancel cannot restore stock again.
- Sets `status` to `cancelled` and records `cancelledAt`.

Success `200`: `{ "order": { "status": "cancelled", "cancelledAt": "...", ... } }`.

## Order statuses

The `orders.status` constraint accepts:

`pending`, `pending_payment`, `confirmed`, `processing`, `shipped`,
`delivered`, `paid`, `cancelled`.

Current API transitions:

| Status | Meaning | Set by |
| --- | --- | --- |
| `pending` | New unpaid order; stock is reserved | `POST /api/orders/checkout` |
| `confirmed` | Payment verified | Payment confirmation (`PAYMENTS.md`) or admin status endpoint after a paid payment exists |
| `cancelled` | Cancelled before payment/fulfilment | `POST /api/orders/:orderId/cancel` (customer) or `PATCH /api/admin/orders/:orderId/status` (admin) |
| `processing`, `shipped`, `delivered` | Fulfilment progress | `PATCH /api/admin/orders/:orderId/status` |
| `pending_payment`, `paid` | Legacy values kept valid for existing data/API compatibility | Earlier order creation/payment code |

Customers can cancel only statuses that permit it, as described above. Admins
can cancel only unpaid orders without an active or paid payment. Every status
change is stored in `order_status_history` with timestamp, administrator (when
an admin made the change) and optional reason.

## Admin order management

The seller manages orders through protected admin endpoints (see `ADMIN_API.md`
for request and response bodies):

- `GET /api/admin/orders` lists all orders with server-side search (order
  reference, customer name, customer phone), filters (order status, payment
  status, payment method, date range), sorting (`newest` / `oldest`) and
  pagination.
- `GET /api/admin/orders/:orderId` returns customer, delivery, item snapshots
  with product images, payments, payment verification history and order status
  history.
- `GET /api/admin/orders/:orderId/payments` returns the order's payments and
  payment review history.
- `PATCH /api/admin/orders/:orderId/status` validates and records status
  transitions: `pending -> confirmed -> processing -> shipped -> delivered`.
  `pending -> cancelled` restores reserved stock once. Invalid transitions
  return `409`.
- Existing admin payment endpoints review manual bank transfers:
  `GET /api/admin/payments/:id/receipt` (private, authenticated),
  `POST /api/admin/payments/:id/approve` and
  `POST /api/admin/payments/:id/reject`. Approval confirms the order without a
  second stock deduction; rejection stores a reason and leaves the order and
  stock unchanged.

The admin dashboard Orders page uses these endpoints for search, filters,
pagination, order details, secure receipt viewing, payment approval/rejection
with confirmation dialogs, status actions and loading/error/empty states. The
dashboard summary adds per-status order counts and links to filtered order
lists.

## Delivery information

Orders store `delivery_recipient_name`, `delivery_phone`, `delivery_region`,
`delivery_city`, `delivery_subcity`, `delivery_woreda`, `delivery_address` and
`delivery_instructions`. There is no customer address book table in the
existing schema, so the delivery details are stored on each order as a
snapshot. No separate duplicate address table was added.

## Payment preparation

The existing payment schema supports both payment methods:

- `online_gateway`: automatic hosted payment checkout (`PAYMENTS.md`).
- `bank_transfer`: manual bank transfer with receipt upload (`PAYMENTS.md`).

Payments are linked to orders by `payments.order_id` and `payments.customer_id`.
Payment statuses include `pending`, `submitted`, `under_review`, `paid`,
`failed`, `rejected` and `refunded`. `submitted`/`under_review` are the manual
"awaiting verification" states. Checkout never marks an order or payment as
paid; order payment endpoints are documented in `PAYMENTS.md`.

## Database changes

Migrations are in `src/database/migrations` and run in filename order with
`npm run db:migrate`. Existing migrations 001–007 are unchanged.

Migration `008_order_checkout_cancellation.sql`:

- Adds unique `orders.order_reference` (backfilled for existing orders).
- Adds `delivery_region`, `delivery_city`, `delivery_subcity`,
  `delivery_woreda` with non-blank checks.
- Adds `stock_reserved` (inventory deducted for the order) and `cancelled_at`.
- Extends `orders_status_allowed` to the full lifecycle status list.
- Adds indexes on `orders.status` and reserved orders.
- Keeps existing order, customer, product, cart and payment rows.

Migration `009_order_status_history.sql`:

- Adds `order_status_history` with order, old status, new status, optional
  admin, reason and timestamp.
- Backfills one initial history row for existing orders without deleting or
  changing existing order rows.

Inventory is deducted at checkout, not at payment confirmation. Payment
confirmation skips stock deduction when `stock_reserved` is true, so stock is
never deducted twice. Legacy orders with `stock_reserved = FALSE` still use the
old revalidate-and-deduct confirmation path.

## Chapa (test mode)

See `PAYMENTS.md` for the full reference: Chapa API v2 hosted checkout (test
keys only), webhook signature and replay rules, and customer and admin Chapa
endpoints. Customers do not need to verify an email address before checkout.
New script: `npm run test:chapa` (local mock Chapa HTTP server).

## Testing

```bash
cd backend
npm run test:cart-orders
npm run test:admin-orders
```

Both scripts start the real Express app on a temporary local port and use the
real PostgreSQL database.

`test:cart-orders` tests authentication, cart add/update/remove/clear,
ownership isolation, concurrent duplicate checkout, price manipulation,
inventory reduction, cart clearing, order history/detail, cancellation and stock
restoration, invalid checkout rollback, active-payment cancellation guard, and
the admin dashboard summary query.

`test:admin-orders` tests admin login, authorization isolation (missing admin
token and customer token rejection), order listing with pagination/sorting,
search by reference/name/phone, filters (order status, payment status, payment
method, date range), order details (customer, delivery, items, payment
information, history), private receipt access, invalid transition rejection,
bank transfer approval without double stock deduction, rejection with reason,
fulfilment status transitions, unpaid order cancellation with single stock
restoration, active-payment cancellation guard, dashboard statistics and
existing admin/customer endpoints.

Both scripts delete their test rows, remove uploaded test receipt files and
restore product stock at the end.

Existing checks:

```bash
npm run db:test
npm run db:migrate
npm run db:seed
```

## Known limitations

- There is no customer address book or saved-address API; delivery details are
  stored per order.
- Payment gateway integration and payment verification are documented in
  `PAYMENTS.md`; checkout only prepares an unpaid order.
- `POST /api/orders` remains as a compatibility alias for
  `POST /api/orders/checkout`.
- Admins cannot cancel a confirmed or paid order because there is no refund
  flow. Reject or resolve an active payment before cancelling an unpaid order.
- Online gateway payments cannot be manually approved or rejected; they are
  confirmed only by verified provider webhooks.
