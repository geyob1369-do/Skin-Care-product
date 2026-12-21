# Local Skincare (Luma Skin Care) — Project Completion Report

**Report Date:** December 21, 2026  
**Project Type:** University Submission / Academic Demonstration (Not a Commercial Production Launch)

## 1. Project Overview

Luma Skin Care (Local Skincare Ethiopia) is a full-stack e-commerce platform for local skincare products in Ethiopia. Customers browse products, manage accounts and delivery addresses, maintain a server-persisted cart, place orders, complete clearly labeled simulated online payments or upload manual bank transfer receipts, and track order/delivery statuses in a native Android app. Store administrators manage the catalog, stock, categories, customers, orders, payment reviews, demo bank accounts, and delivery statuses from a separate web-based admin dashboard.

## 2. Architecture

- **Client 1 — Native Android App (`app/`):** Single-module Kotlin + Jetpack Compose application using manual dependency injection (`AppContainer`), Material 3 theming, Navigation Compose, ViewModels, OkHttp, `kotlinx.serialization`, Coil 3, and Android Keystore AES-GCM encrypted session storage (`SessionStore`).
- **Client 2 — Seller/Admin Dashboard (`frontend/admin/`):** Separate web application built with vanilla HTML, CSS, and ES Modules. Served by `frontend/admin/dev-server.js` on `http://127.0.0.1:5500`, which proxies `/api/*` requests to the backend on `http://127.0.0.1:5000` so the browser stays same-origin.
- **Backend API (`backend/`):** Node.js + Express 5 REST API listening on port `5000`. All business logic (prices, delivery fees, totals, inventory reservation/restoration, payment confirmation, status transitions, and authorization) is enforced server-side.
- **Database:** PostgreSQL 18 (`local_skincare`), managed through 11 ordered SQL migrations in `backend/src/database/migrations/`.
- **Private & Public File Storage:**
  - Uploaded payment receipts are stored outside any static web folder under `backend/storage/receipts` with random filenames and served only via authenticated owner (`GET /api/payments/:id/receipt`) or admin (`GET /api/admin/payments/:id/receipt`) endpoints.
  - Uploaded product images are stored separately and served read-only via `GET /api/product-images/:filename`.

## 3. Technologies Used

- **Android:** Kotlin 2.2.21, Jetpack Compose (BOM 2025.12.00), Material 3, Navigation Compose 2.9.8, Lifecycle ViewModel Compose 2.9.4, OkHttp 4.12.0, `kotlinx-serialization-json` 1.9.0, Coil 3.4.0, AGP 8.13.2, Gradle, Android SDK 36, JDK 17.
- **Backend:** Node.js v22.20.0 (engine `>=18`), Express 5.3.0, `pg` 8.23.1, `bcryptjs` 3.0.3, `jsonwebtoken` 9.0.3, `multer` 2.5.0, `dotenv` 18.0.10.
- **Database:** PostgreSQL 18.6 (`postgresql-x64-18` service on Windows).
- **Admin Dashboard:** Semantic HTML5, CSS3, ES Modules JavaScript, zero-dependency Node.js HTTP server + proxy.

## 4. Features Implemented

| Area | Implemented Features | Verification Status |
| --- | --- | --- |
| Customer Auth & Profiles | Registration, login, bcrypt hashing, JWT auth, encrypted persistent session, logout, expired-token handling, profile view/edit, saved delivery address CRUD + default address | Backend tested; Android compiled |
| Catalog | Categories, products, featured products, sorting by rating, debounced search, product details with images and availability | Backend tested; Android compiled |
| Cart & Checkout | Persistent DB cart, add/update/remove/clear, stock & availability checks, ignoring client-supplied prices, server-side subtotal/delivery fee/total, atomic checkout with row locking and stock reservation, concurrent duplicate checkout guard | Backend tested; Android compiled |
| Orders & Cancellation | Order history, order detail with snapshots, payment info, rejection reason, order timeline, customer cancellation restoring stock once (blocked when active/paid payment exists) | Backend tested; Android compiled |
| Simulated Online Payment | Clearly labeled `SIMULATED PAYMENT` initiation and success/failure completion, event trail in `simulated_payment_events`, atomic order confirmation on success, retry on failure | Backend tested; Android compiled |
| Manual Bank Transfer | Configurable demo banks (CBE & Dashen seeded), transfer reference submission, JPEG/PNG/WebP magic-byte validated receipt upload (max 5 MB), private owner/admin receipt retrieval, admin approve/reject with reason | Backend tested; Android compiled |
| Delivery Workflow | Delivery snapshot per order, configurable delivery fee (`DELIVERY_FEE`, default 100 ETB), statuses `pending` → `confirmed` → `processing` → `ready_for_delivery` → `out_for_delivery` → `delivered` (legacy `shipped` supported) and `cancelled` where allowed, recorded in `order_status_history` | Backend tested; Android compiled |
| Admin Dashboard | Login, protected routes, KPI dashboard, product CRUD + image upload + stock adjustment + history, category CRUD, customer directory + addresses + orders, order search/filter/details/status updates, payment records + receipt viewer + approve/reject, bank accounts management, reconciliation issues, admin profile | Live API + headless Edge UI tested with screenshots |

## 5. Database Structure

All 11 migrations are applied in `local_skincare`:

1. `001_create_initial_schema.sql` — `categories`, `products`, `product_images`, `set_updated_at()` trigger.
2. `002_add_product_slug.sql` — Unique `slug` column on `products`.
3. `003_create_customers.sql` — `customers`.
4. `004_create_cart.sql` — `carts`, `cart_items`.
5. `005_create_orders.sql` — `orders`, `order_items`.
6. `006_create_payments.sql` — `bank_accounts`, `payments`, `payment_webhook_events`, `payment_reconciliation_issues`.
7. `007_create_admin_foundation.sql` — `admins`, `inventory_adjustments`, `admin_audit_logs`, review columns on `payments`.
8. `008_order_checkout_cancellation.sql` — `order_reference`, structured delivery columns, `stock_reserved`, `cancelled_at`.
9. `009_order_status_history.sql` — `order_status_history`.
10. `010_customer_addresses.sql` — `customer_addresses` (with partial unique index for one default address per customer).
11. `011_delivery_statuses_simulated_payments.sql` — `ready_for_delivery` and `out_for_delivery` statuses, `simulated_payment_events`.

### Current Seeded Demo State (Verified)
- `admins`: 1 (`owner@luma.demo`, active)
- `customers`: 1 (`customer@luma.demo`)
- `customer_addresses`: 1
- `categories`: 6
- `products`: 10 (`product_images`: 10)
- `bank_accounts`: 2 (CBE DEMO, Dashen Bank DEMO)
- `orders`: 4 (`confirmed` x2 via simulated payment, `pending` x1 with bank transfer `under_review`, `delivered` x1 with approved bank transfer)
- `payments`: 4 (`simulated_payment_events`: 4)
- `order_status_history`: 11
- `admin_audit_logs`: 21

## 6. Backend Implementation

- Key entry points: `backend/src/server.js`, `backend/src/app.js`, `backend/src/routes/index.js`, `backend/src/routes/adminRoutes.js`.
- Authentication middleware:
  - `middleware/auth.js` verifies customer HS256 JWTs and explicitly rejects `tokenType === 'admin'`.
  - `middleware/adminAuth.js` verifies admin JWTs using a separate derived or configured secret, issuer, audience, and live DB `is_active` check.
- File upload middleware:
  - `middleware/receiptUpload.js` and `middleware/productImageUpload.js` keep uploads in memory (max 5 MB, 1 file, JPEG/PNG/WebP only), and controllers validate real file magic bytes before saving with random filenames.
- Payment services:
  - `services/simulatedPaymentService.js` records simulated demo transactions and confirms successful ones through `confirmPaymentAndOrder()`.
  - `services/paymentService.js` handles bank transfer creation, receipt upload, atomic confirmation without double stock deduction (when `orders.stock_reserved = TRUE`), rejection with reason, and webhook handling.
  - `services/gateway/chapaProvider.js` provides an optional Chapa v2 adapter (unconfigured in `.env`; not tested against live Chapa).

## 7. Android Implementation

During this final integration pass, three critical gaps were identified and fixed:
1. **Navigation wiring (`LocalSkincareNavigation.kt` & `ProductRoutes.kt`):** Added routes for `PaymentScreen` (`order/{orderId}/payment`) and `AddressesScreen` (`addresses`), connected `ProfileScreen`'s `onOpenAddresses`, and connected `OrderDetailsScreen`'s `onPayOrder`.
2. **PaymentScreen compile fixes (`PaymentScreen.kt`):** Changed `SectionCard` content lambda to `ColumnScope.() -> Unit` (fixing `Modifier.align`) and fixed `formatEtb(payment.amount)` call signature.
3. **Order details & history updates (`OrderDetailsScreen.kt` & `OrdersScreen.kt`):** Replaced the outdated `"Payment options are not available in the app yet."` notice with real `Pay for this order` / `Try payment again` / `Upload transfer receipt` / `View payment status` actions, a `PAYMENT` summary section (including simulated demo label and rejection reason), an `ORDER TIMELINE` section from `order.statusHistory`, resume refresh via `LifecycleEventEffect(ON_RESUME)`, and payment status text on order history cards.

## 8. Admin Dashboard Implementation

All 10 sidebar sections in `frontend/admin/` are connected to live backend APIs:
- Login (`#/login`), Overview (`#/dashboard`), Products (`#/products`), Categories (`#/categories`), Inventory (`#/inventory`), Orders (`#/orders`), Payments (`#/payments`), Bank Accounts (`#/bank-accounts`), Reconciliation (`#/reconciliation`), Customers (`#/customers`), Admin Profile (`#/profile`).

UI polish fixes made during live visual QA:
1. Fixed `getInitials()` in `frontend/admin/js/utils.js` so parenthetical tags like `(Demo)` no longer yield `L(` instead of `LO`.
2. Updated `.table-actions` in `frontend/admin/css/styles.css` to wrap cleanly so action buttons in the Products table no longer clip horizontally at `1440x960`.
3. Added an inline SVG favicon in `frontend/admin/index.html` to eliminate the `/favicon.ico` 404 request.

## 9. Payment Workflow

1. **Simulated Online Payment (DEMO):** Customer taps **Pay for this order** → starts simulated session (`POST /api/payments/simulated/initiate`) → sees prominent **SIMULATED PAYMENT** screen → chooses **Simulate successful payment** or **Simulate failed payment** (`POST /api/payments/simulated/:paymentId/complete`). Success marks payment `paid` and order `confirmed`; failure marks payment `failed` and allows retry.
2. **Manual Bank Transfer:** Customer selects an active demo bank account (CBE or Dashen Bank), enters a reference, picks a JPEG/PNG/WebP receipt image (≤ 5 MB), submits (`POST /api/payments/bank-transfer` + `POST /api/payments/:paymentId/receipt`). Payment becomes `under_review`. Admin inspects the private receipt in **Payments** or **Orders** and clicks **Approve payment** (order becomes `confirmed`, stock not deducted twice) or **Reject payment** with a reason (customer sees reason and can resubmit or cancel).

## 10. Delivery Workflow

- Every order stores a delivery address snapshot (`recipientName`, `phone`, `region`, `city`, `subcity`, `woreda`, `address`, `instructions`) plus server-configured `delivery_fee` (`100.00 ETB` default).
- Admins advance paid orders sequentially: `confirmed` → `processing` → `ready_for_delivery` → `out_for_delivery` → `delivered` (with legacy `shipped` still valid). Unpaid orders with no active/paid payment may be cancelled by customer or admin, restoring reserved stock once.
- Every transition is written to `order_status_history` and `admin_audit_logs`, and displayed in the Android app's order timeline.

## 11. Testing Methodology

- **Database Connectivity:** `npm run db:test` against PostgreSQL 18.
- **Backend Automated Integration Suites:** Four real HTTP + PostgreSQL scripts in `backend/src/scripts/` covering customer auth, profiles, addresses, cart, checkout, concurrency, simulated payments, bank transfers, private receipts, admin auth, categories, product images, customer directory, order filtering/search, payment approval/rejection, delivery status updates, and dashboard aggregates.
- **Bug Fix During Testing:** `testAdminOrders.js` failed when demo data was already seeded (`7 !== 3`). Updated it to snapshot baseline DB counts/revenue before creating test rows so it passes cleanly on both empty and seeded databases.
- **Admin Dashboard Live Verification:**
  - Verified all static ES modules/CSS return HTTP 200 via port `5500`.
  - Verified `/api/health` and all 10 protected `/api/admin/*` endpoints through the `:5500` proxy, plus unauthenticated `401` rejection.
  - Drove the real admin dashboard UI in headless Microsoft Edge (CDP) across login and all 10 routes, asserting 0 console errors, 0 uncaught page errors, and 0 failed network requests, and visually inspected real screenshots.
- **Android Build Verification:** Built `app/build/outputs/apk/debug/app-debug.apk` with Gradle (`:app:assembleDebug`).

## 12. Test Results

| Suite / Check | Passed | Failed | Notes |
| --- | ---: | ---: | --- |
| `npm run db:test` | 1 | 0 | Connected to PostgreSQL `local_skincare` |
| `npm run test:cart-orders` | 16 | 0 | Full cart, checkout, concurrency, cancel, rollback, approval checks |
| `npm run test:admin-orders` | 13 | 0 | Passed after fixing baseline snapshot for seeded demo DB |
| `npm run test:customer-workflow` | 8 | 0 | Profile, addresses, simulated payment, manual bank transfer, rejection, cancel, delivery statuses |
| `npm run test:admin-management` | 6 | 0 | Admin auth, categories, product images, customers, payments, dashboard |
| Admin proxy + API smoke test | 11 | 0 | Login + 10 protected endpoints returned HTTP 200; unauthenticated returned 401 |
| Admin UI headless Edge QA | 10 routes | 0 | 0 console errors, 0 page errors, 0 failed requests after favicon fix |
| Android `:app:assembleDebug` | Build passed | 0 | Output: `app/build/outputs/apk/debug/app-debug.apk` (13.9 MB) |
| Android emulator UI/screenshot run | Not run | — | Environment constraint: only `1.77 GB` free RAM on host (`15.85 GB` total); emulator launch skipped to avoid system hang |

## 13. Known Limitations

1. **Android Runtime / Emulator Screenshots Not Captured in This Session:** Free host RAM was `1.77 GB` during verification, so launching an Android emulator (`Pixel_8` / `selam_test`) was not safe. The APK builds cleanly and all screens are wired, but runtime UI screenshots of the Android app should be captured on a device or machine with sufficient free memory before final slide deck assembly.
2. **No Automated Android Unit/Instrumented Test Suite:** `app/src/test` and `app/src/androidTest` are not present in the repository.
3. **In-Memory Admin Login Rate Limiter:** Suitable for single-process academic demos only; production would require a shared store (e.g., Redis).
4. **No Real Payment Gateway Integration:** Chapa v2 adapter (`chapaProvider.js`) is unconfigured and untested against live Chapa servers; academic demo uses `SIMULATED PAYMENT` and `DEMO` bank accounts.
5. **No Refund Workflow:** Confirmed/paid orders cannot be cancelled without external refund handling.
6. **Admin JWT Logout:** Token clearing is client-side (in-memory per browser tab); immediate server-side revocation occurs on account deactivation.

## 14. How to Demonstrate the Application

1. Ensure PostgreSQL 18 service is running and database `local_skincare` exists.
2. Start backend:
   ```bash
   cd backend
   npm run db:migrate && npm run db:seed && npm run demo:seed
   npm start
   ```
3. Start admin dashboard:
   ```bash
   cd frontend/admin
   npm start
   ```
4. Open `http://127.0.0.1:5500` and sign in with `owner@luma.demo` / `LumaDemo2026`.
5. Install `app/build/outputs/apk/debug/app-debug.apk` on an Android emulator (or physical phone with `-PapiBaseUrl=http://<LAN_IP>:5000/`).
6. Sign in as `customer@luma.demo` / `LumaDemo2026` (or register a new account), add a product to cart, select a saved address, place an order.
7. Demonstrate **Simulated Payment** (try failure, then retry with success) and verify the order turns `confirmed` on the dashboard.
8. Place a second order, demonstrate **Manual Bank Transfer** with a receipt upload, switch to the dashboard **Payments** or **Orders** page, view the private receipt, approve or reject it, and advance the delivery status (`processing` → `ready_for_delivery` → `out_for_delivery` → `delivered`).
9. Return to the Android app's Order Details screen to show the updated status and timeline.

## 15. Future Improvements

- Capture Android emulator/device screenshots and add automated Compose UI / ViewModel unit tests.
- Add push/email notifications for order and payment status changes.
- Add a refund/cancellation workflow for paid orders.
- Add multi-process rate limiting and refresh-token revocation for production readiness.
- Replace temporary Pexels promotional banner and product photos with owned brand photography.
