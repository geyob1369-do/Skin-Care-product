# Luma Skin Care (Local Skincare Ethiopia)

Luma Skin Care is a university submission and academic demonstration e-commerce platform built for local skincare shopping in Ethiopia. It consists of a native Android customer app, a Node.js + Express REST API backend, a PostgreSQL 18 database, and a separate web-based seller/admin dashboard.

> **Academic Demonstration Notice:** This project is NOT a commercial production launch. Online payments use a clearly labeled **SIMULATED PAYMENT** workflow, and bank transfer accounts are fake **DEMO** accounts. Do not send real money or store real production secrets in this repository.

## Project Objectives

- Provide a complete mobile shopping experience for browsing skincare products, managing a persistent cart, placing orders, paying via simulated online payment or manual bank transfer receipt upload, and tracking delivery statuses.
- Provide a separate, role-isolated seller/admin dashboard to manage products, categories, inventory, customers, orders, bank transfer verification, simulated payment records, and delivery statuses.
- Enforce backend-side authority for authentication, authorization, pricing, stock reservation, payment confirmation, and order status transitions using PostgreSQL transactions.
- Keep private customer payment receipts protected behind authenticated access rather than exposing them publicly.

## Technology Stack

| Layer | Technology |
| --- | --- |
| Android Customer App | Kotlin 2.2.21, Jetpack Compose (Material 3), Navigation Compose 2.9.8, ViewModel, OkHttp 4.12.0, `kotlinx.serialization`, Coil 3.4.0, Android Keystore (AES-GCM encrypted session storage) |
| Backend API | Node.js (v18+; verified on v22.20.0), Express 5, `pg` (PostgreSQL client), `bcryptjs`, `jsonwebtoken`, `multer`, `dotenv` |
| Database | PostgreSQL 18 (verified on PostgreSQL 18.6 service `postgresql-x64-18`) |
| Admin Dashboard | Vanilla HTML/CSS/ES Modules web application served by a zero-dependency Node.js server with `/api` reverse proxy (`frontend/admin/dev-server.js`) |

## System Architecture

```text
+-----------------------+          +---------------------------+
|  Android Customer App |          | Web Seller/Admin Dashboard|
|  Kotlin + Compose     |          | HTML/CSS/JS (port 5500)   |
|  (http://10.0.2.2:5000)          | Proxies /api -> :5000     |
+-----------+-----------+          +-------------+-------------+
            |                                    |
            | HTTP/JSON + Bearer JWT             | HTTP/JSON + Admin JWT
            +-----------------+------------------+
                              v
                +---------------------------+
                |  Node.js + Express API    |
                |  backend/ (port 5000)     |
                +-------------+-------------+
                              |
              +---------------+---------------+
              v                               v
  +-----------------------+     +---------------------------+
  | PostgreSQL 18         |     | Local File Storage        |
  | (local_skincare)      |     | - Private receipts/       |
  | 11 SQL migrations     |     | - Uploaded product images |
  +-----------------------+     +---------------------------+
```

- **Customer and Admin tokens are isolated:** Admin JWTs use a separate signing key, issuer, audience, and `tokenType: "admin"` claim. Customer tokens are rejected on admin routes and admin tokens are rejected on customer routes.
- **No direct database access from clients:** Android and the web dashboard communicate solely with the Express backend.

## Main Features

### Android Customer App (`app/`)
- Browse live catalog: Home (featured, best sellers, categories), Categories, Category Catalog, Debounced Search, and Product Details.
- Customer authentication: registration, login, persistent encrypted session (`SessionStore`), startup token validation, logout, session expiration handling.
- No email verification: customers can register, log in and check out without verifying their email address. The profile screen and checkout have no verification banner or card.
- Profile management: view/edit customer profile (`fullName`, `phone`) and full CRUD for saved delivery addresses (`AddressesScreen`) with default address selection.
- Persistent server-backed cart: add, update quantity, remove, clear, synchronized bag badge, server-side stock and price validation.
- Checkout & orders: order summary, select saved delivery address or enter custom delivery details, place order with server-calculated delivery fee and total, order history with status and payment badges, individual order details with payment summary, rejection reason, order timeline, and order cancellation (when unpaid and without active payments).
- Payments (`PaymentScreen`):
  - **Chapa Online Payment (TEST MODE):** loads enabled ETB methods from the backend (for example Telebirr), lets the customer pick one, starts a hosted checkout with `POST /api/payments/chapa/initiate` (the server sets the ETB amount), opens the `checkoutUrl` in the device browser, then asks the server to verify the payment with Chapa when the customer returns or taps **I have finished - check payment status**. Shows pending, paid, failed, cancelled and needs-review states, a retry option and a **Cancel this payment attempt** action. No Chapa keys or secrets are stored in the app.
  - **Simulated Online Payment (DEMO):** clearly labeled simulation terminal letting the customer trigger a simulated success or failure and record the result in PostgreSQL.
  - **Manual Bank Transfer:** lists active demo Ethiopian bank accounts (CBE, Dashen Bank), accepts transfer reference and receipt image upload (JPEG, PNG, WebP up to 5 MB), displays review status and rejection reasons.

### Backend API (`backend/`)
- Customer routes: `/api/auth/*`, `/api/users/me`, `/api/users/me/addresses/*`, `/api/categories`, `/api/products/*`, `/api/cart/*`, `/api/orders/*`, `/api/payments/*`.
- Admin routes (all protected except login): `/api/admin/auth/*`, `/api/admin/dashboard/summary`, `/api/admin/products/*` (CRUD, stock adjustments, image upload/primary/delete), `/api/admin/categories/*`, `/api/admin/orders/*`, `/api/admin/payments/*` (list, awaiting review, private receipt download, approve/reject), `/api/admin/bank-accounts/*`, `/api/admin/reconciliation-issues/*`, `/api/admin/customers/*`.
- Chapa API v2 test-mode routes: `GET /api/payments/chapa/methods`, `POST /api/payments/chapa/initiate`, `POST /api/payments/:paymentId/chapa/verify`, `POST /api/payments/:paymentId/cancel`, `POST /api/payments/webhooks/chapa` (signature verified, idempotent), `POST /api/admin/payments/:id/verify-chapa`. See [backend/PAYMENTS.md](backend/PAYMENTS.md).
- Security: bcrypt password hashing, JWT expiry and role separation, in-memory admin login rate limiting, magic-byte image/receipt validation, private receipt storage (`backend/storage/receipts`), parameterized SQL, and `admin_audit_logs`.

### Admin Dashboard (`frontend/admin/`)
- **Overview:** KPI cards (total/active products, customers, orders, verified paid orders, verified revenue, pending payment counts, delivery stage counts), recent orders, recent payment activity.
- **Products & Inventory:** Create, edit, delete, activate/deactivate products, upload/manage product images, adjust stock with reasons, and view adjustment history.
- **Categories:** Create, edit, delete categories (protected when products belong to a category).
- **Orders:** Search by reference/name/phone, filter by order status, payment status, payment method, and date range; inspect full order details, customer info, delivery info, items, payments, status history; advance delivery status (`confirmed` → `processing` → `ready_for_delivery` → `out_for_delivery` → `delivered`) or cancel eligible unpaid orders.
- **Payments & Bank Accounts:** Filter all payments (including `SIMULATED · DEMO` and `CHAPA · TEST` badges), inspect receipts privately, approve/reject bank transfers with required rejection reason, view Chapa provider reference, mode, status and payment method, use **Verify with Chapa** on pending Chapa payments (no manual approve/reject for Chapa), and manage configurable demo Ethiopian bank accounts.
- **Customers & Reconciliation:** Browse/search registered customers, inspect saved addresses and order history, and review/resolve payment reconciliation issues.
- **Admin Profile:** View active admin details and manage admin accounts.

## Setup & Installation

### Prerequisites
- Node.js >= 18 (tested with v22.20.0)
- PostgreSQL 18 (running on `localhost:5432`)
- Android Studio / JDK 17 / Android SDK 36 (for building and running the Android app)

### 1. PostgreSQL Setup
Create the local database (if it does not already exist):

```sql
CREATE DATABASE local_skincare;
```

### 2. Backend Setup
```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env` with your local PostgreSQL password and a random `JWT_SECRET` (minimum 32 characters). Never commit real secrets. All optional settings are described in `backend/.env.example`:

- **Chapa (test mode only):** set `CHAPA_SECRET_KEY` to a key that starts with `CHAPA_TEST_`. Live keys (`CHAPA_LIVE_...`) are rejected at startup. Set `CHAPA_WEBHOOK_SECRET` (and optionally `CHAPA_CALLBACK_URL`, `CHAPA_RETURN_URL`, both HTTPS when set). In the Chapa test dashboard, set the webhook URL to `https://<public-host>/api/payments/webhooks/chapa`.
- **Email:** email verification is not required. Customers can register, log in and check out without verifying their email. The backend does not use SMTP settings; old `SMTP_*` or `EMAIL_*` values in `.env` are ignored.

```bash
npm run db:test
npm run db:migrate
npm run db:seed
npm run demo:seed
npm start
```

The backend runs at `http://localhost:5000` (health check: `GET http://localhost:5000/api/health`).

### 3. Admin Dashboard Setup
In a separate terminal:

```bash
cd frontend/admin
npm start
```

Open `http://127.0.0.1:5500` in your browser. The local server serves the static dashboard and proxies `/api/*` requests to `http://127.0.0.1:5000`.

### 4. Android App Setup
From the repository root:

```bash
# Windows (PowerShell)
.\gradlew.bat :app:assembleDebug

# macOS / Linux
./gradlew :app:assembleDebug
```

Debug APK output: `app/build/outputs/apk/debug/app-debug.apk`.

Networking options:
- **Android Emulator (default debug):** uses `http://10.0.2.2:5000/`.
- **Physical device on same Wi-Fi:**
  `./gradlew :app:assembleDebug -PapiBaseUrl=http://<HOST_LAN_IP>:5000/`
- **USB-connected device:**
  `adb reverse tcp:5000 tcp:5000` and `./gradlew :app:assembleDebug -PapiBaseUrl=http://127.0.0.1:5000/`
- **Release build (Render):** HTTPS only, cleartext HTTP is disabled. The default URL is `https://luma-skin-care-api.onrender.com/` (the Render Blueprint service name):
  ```bash
  ./gradlew :app:assembleRelease
  ./gradlew :app:assembleRelease -PapiBaseUrl=https://<REAL_RENDER_URL>/
  ```
  Release APK output: `app/build/outputs/apk/release/app-release.apk`.

### 5. Render Deployment (API + Admin Dashboard)

One Render Node web service serves the Express API at `/api` and the admin dashboard at `/admin/`. PostgreSQL and file storage use the existing Supabase project. See [DEPLOYMENT.md](DEPLOYMENT.md) for the full steps, required secrets and verification commands. In short:

1. Set the Supabase database password and copy the Session Pooler URI.
2. Push `main`, then in Render choose **New → Blueprint** and select the root `render.yaml`.
3. Enter `DATABASE_URL`, `SUPABASE_SECRET_KEY`, and the Chapa test variables when prompted.
4. Open `https://<service>.onrender.com/api/health` and `https://<service>.onrender.com/admin/`.
5. Build the Android release APK with `-PapiBaseUrl=https://<service>.onrender.com/`.

## Running Backend Tests

With PostgreSQL running and `backend/.env` configured:

```bash
cd backend
npm run db:test
npm run test:cart-orders
npm run test:admin-orders
npm run test:customer-workflow
npm run test:admin-management
npm run test:functional
npm run test:chapa
```

All test scripts run against the real Express app and PostgreSQL database, and clean up their created test rows, receipt files, and stock snapshots afterwards. `npm run test:chapa` uses a local mock Chapa HTTP server; it does not call the real Chapa sandbox and makes no payment. See `FUNCTIONAL_TEST_REPORT.md` for the latest real results, screenshots and limits.

## Local Demonstration Accounts

Created idempotently by `cd backend && npm run demo:seed` (fake local-only academic demo accounts, overridable via environment variables):

| Role | Email | Default Demo Password | Where to use |
| --- | --- | --- | --- |
| Seller / Admin | `owner@luma.demo` | `LumaDemo2026` | Admin dashboard (`http://127.0.0.1:5500`) |
| Customer | `customer@luma.demo` | `LumaDemo2026` | Android app |

Seeded demo bank accounts (fake numbers for academic demo only):
- `Commercial Bank of Ethiopia (DEMO)` — Account: `1000000000000`
- `Dashen Bank (DEMO)` — Account: `2000000000000`

## Additional Documentation

- [PROJECT_COMPLETION_REPORT.md](PROJECT_COMPLETION_REPORT.md) — Detailed implementation, database schema, testing results, screenshots, limitations, and demo walkthrough.
- [ARCHITECTURE.md](ARCHITECTURE.md) — Original Android architecture notes (see `PROJECT_COMPLETION_REPORT.md` for newly wired Payment & Address screens).
- [backend/README.md](backend/README.md) — Cart and Orders API reference.
- [backend/PAYMENTS.md](backend/PAYMENTS.md) — Payment methods, receipt uploads, Chapa API v2 test-mode checkout and webhooks.
- [backend/ADMIN_API.md](backend/ADMIN_API.md) — Admin API specification.
- [IMAGE_SOURCES.md](IMAGE_SOURCES.md) — Source attribution for the Home promotional banner.

## Screenshots

Real screenshots captured from the running web seller dashboard are saved in `screenshots/`:
- `admin-login.png`
- `admin-dashboard.png`
- `admin-products.png`
- `admin-categories.png`
- `admin-orders.png`
- `admin-order-detail.png`
- `admin-payments.png`
- `admin-payment-review.png`
- `admin-bank-accounts.png`
- `admin-customers.png`

Chapa test-mode admin check (MOCK Chapa server, local screenshots):
- `screenshots/functional-testing/admin/chapa-01-payments-list-mock.png`
- `screenshots/functional-testing/admin/chapa-02-payment-detail-mock.png`
- `screenshots/functional-testing/admin/chapa-03-payment-verify-pending-mock.png`

Test plan and report: `FUNCTIONAL_TEST_PLAN.md` and `FUNCTIONAL_TEST_REPORT.md`.
