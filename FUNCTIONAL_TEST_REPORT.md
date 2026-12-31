# Luma Skin Care — Functional Test Report

**Date:** 27 December 2026
**Scope:** Chapa API v2 hosted checkout (ETB, test mode only) and customer email
verification, plus regression checks of the existing application.

## 1. What was tested

| Area | Real or mock |
| --- | --- |
| Express backend and PostgreSQL `local_skincare` | Real |
| Admin dashboard dev server, backend and Chromium browser | Real |
| Chapa API v2 | **Mocked** local HTTP server that follows the documented Chapa v2 request/response shapes. No real Chapa sandbox call |
| Email (SMTP) | **Mocked** in-memory mail transport. No real email sent |
| Android app | Debug APK built with Gradle. **Not run** (no emulator or device attached) |

No credentials were invented. `backend/.env` was not changed. No live Chapa mode
was used. The live-key guard was checked: starting with
`CHAPA_SECRET_KEY=CHAPA_LIVE_realkey` stops the server with
`CHAPA_SECRET_KEY is a live key. Live mode is disabled for this project; use a CHAPA_TEST_ test key.`

## 2. Results (all observed on 27 December 2026)

| Check | Result | Evidence |
| --- | --- | --- |
| Migration `012_chapa_email_verification.sql` applied by `npm run db:migrate` | Applied | `backend/src/database/migrations/012_chapa_email_verification.sql` |
| `npm run db:test` | 1 passed, 0 failed | `test-evidence/chapa-reg-db-test.log` |
| `npm run test:chapa-email` | **46 passed, 0 failed**, cleanup OK | `test-evidence/chapa-email-results.json`, `test-evidence/chapa-email-run2.log` (run 1: 38/46; four real bugs found in code and tests, fixed, then all 46 passed) |
| `npm run test:cart-orders` | 16 passed, 0 failed | `test-evidence/chapa-reg-cart-orders.log` |
| `npm run test:admin-orders` | 13 passed, 0 failed | `test-evidence/chapa-reg-admin-orders.log` |
| `npm run test:customer-workflow` | 8 passed, 0 failed | `test-evidence/chapa-reg-customer-workflow.log` |
| `npm run test:admin-management` | 6 passed, 0 failed | `test-evidence/chapa-reg-admin-management.log` |
| `npm run test:functional` | 96 passed, 0 failed | `test-evidence/chapa-reg-functional.log`, `test-evidence/api-functional-results.json` |
| Leftover test rows after `test:chapa-email` | 0 customers, 0 products, 0 categories | SQL count after the run |
| `GET /verify-email?token=abc` on the running backend | HTTP 200 landing page | curl check |
| `POST /api/auth/verify-email/resend` with SMTP unset | HTTP 503 `Email delivery is not configured on this server.` | curl check |
| `GET /api/payments/chapa/methods` with mock Chapa and demo customer | HTTP 200, `configured: true`, `mode: test`, `currency: ETB`, methods Telebirr and Card | curl check |
| Admin UI Chapa check (headless Chromium, MOCK Chapa) | **8 of 8 assertions passed** | `test-evidence/chapa-admin-ui-results.json` |
| `./gradlew :app:assembleDebug` | BUILD SUCCESSFUL | `test-evidence/android-build-chapa.log`, APK 14,007,277 bytes |

Run 1 of `test:chapa-email` found these issues, all fixed before the clean run:

1. `idempotency_key` was missing from the payment SELECT list, so the provider
   received `payment-<id>` instead of the stored attempt key (CH-05, CH-08).
2. Error middleware hid deliberate 502 application messages behind
   `Internal server error.` (CH-30). Deliberate `createHttpError` messages are
   now returned; unexpected 500 errors still use the generic message.
3. A test read `ev1.text` which did not exist on the response helper (test fix,
   EV-01).
4. Failed CH-08 stopped later webhook cases from getting their payment record
   (resolved by fix 1).

## 3. Admin dashboard screenshots (Chapa, MOCK Chapa server)

Local screenshots taken from the real admin dashboard in headless Chromium
(1440x1050). The Chapa payment in these screenshots was created against the
local mock Chapa server, so it is **mock evidence**, not a real Chapa
transaction:

- `screenshots/functional-testing/admin/chapa-01-payments-list-mock.png` —
  Payments list row: `Chapa hosted checkout`, `CHAPA · TEST` badge, status
  Pending.
- `screenshots/functional-testing/admin/chapa-02-payment-detail-mock.png` —
  Detail modal: `CHAPA · TEST` badge, test-mode banner, Provider `chapa`,
  Provider mode `test`, Chapa reference `MOCKCHAPA...`, Chapa status
  `initialized`, Checkout expires, **Verify with Chapa** button, no manual
  Approve/Reject buttons.
- `screenshots/functional-testing/admin/chapa-03-payment-verify-pending-mock.png` —
  After **Verify with Chapa**: toast `Chapa reports the payment is still
  pending. Check again later.`; Chapa payment method `telebirr`, Chapa status
  `pending`; payment stays pending.

## 4. What could not be checked

- **Real Chapa sandbox:** no `CHAPA_TEST_` secret key, no public HTTPS webhook
  URL and no real Chapa checkout page were available. The Chapa hosted page,
  real webhook delivery from Chapa, real signature headers from Chapa and real
  sandbox payment outcomes (Telebirr success/fail/cancel) were not exercised.
- **Real email delivery:** no SMTP credentials were available. No real
  verification email was sent or opened from a mail client.
- **Android runtime UI:** `adb devices` listed no device or emulator. The
  Android Chapa payment screens, email verification banner and checkout
  verification-required card compile and the APK builds, but they were not
  viewed or tapped at runtime. Android screenshots were not taken.
- Admin dashboard mobile layouts and other browsers were not tested.

## 5. Remaining setup steps (need real credentials)

1. Create or open a Chapa **test** account and copy a test secret key that
   starts with `CHAPA_TEST_` into `backend/.env` as `CHAPA_SECRET_KEY`. Leave
   `PAYMENT_GATEWAY` empty (Chapa is then selected automatically) or set it to
   `chapa`. Never use a live key.
2. In the Chapa test dashboard set the webhook URL to
   `https://<public-https-host>/api/payments/webhooks/chapa`, copy the webhook
   secret into `CHAPA_WEBHOOK_SECRET`, and set `CHAPA_CALLBACK_URL` and
   `CHAPA_RETURN_URL` to HTTPS URLs when needed (a tunnel such as ngrok can
   provide the public HTTPS host for local tests).
3. (Historical — no longer needed: email verification was removed on 28 December 2026; see section 7.) Set the SMTP values in `backend/.env`: `SMTP_HOST`, `SMTP_PORT`,
   `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, and
   `APP_PUBLIC_URL=http://<host>:5000` (or the public URL) so verification links
   point to the backend landing page.
4. Restart the backend, register a new customer, open the link in the email,
   then pay a small test order with Chapa test methods. Confirm the admin
   Payments page shows the verified Chapa result and that the order becomes
   `confirmed`.
5. Run the Android app on an emulator or device (for example
   `./gradlew :app:assembleDebug -PapiBaseUrl=http://10.0.2.2:5000/`) to view
   the email banner, checkout block, Chapa checkout handoff, return
   verification and the admin dashboard update.

## 6. Commands used

```bash
cd backend
npm run db:migrate
npm run db:test
npm run test:chapa-email   # renamed to test:chapa on 28 Dec 2026
npm run test:cart-orders
npm run test:admin-orders
npm run test:customer-workflow
npm run test:admin-management
npm run test:functional
# live-key guard
CHAPA_SECRET_KEY=CHAPA_LIVE_realkey node -e "import('./src/config/env.js').then(()=>console.log('LOADED (bad)')).catch(e=>console.log('REJECTED:', e.message))"

# Admin Chapa UI check with mock Chapa
# Terminal 1 (backend, mock env only):
CHAPA_SECRET_KEY=CHAPA_TEST_mock_secret_key_for_ui_check \
CHAPA_BASE_URL=http://127.0.0.1:5199 \
CHAPA_WEBHOOK_SECRET=mock_webhook_secret_ui_check_0123456789 \
CHAPA_CALLBACK_URL=https://example.test/api/payments/webhooks/chapa \
CHAPA_RETURN_URL=https://example.test/return npm run dev
# Terminal 2:
cd frontend/admin && node dev-server.js
# Terminal 3 (repository root):
node tests/functional/chapa_admin_mock_seed.mjs   # keep running (mock Chapa + seed)
node tests/functional/chapa_admin_ui_check.mjs
# after stopping the mock process, remove the mock order/payment and restore stock:
cd backend && node ../tests/functional/chapa_admin_mock_cleanup.mjs

# Android build
./gradlew :app:assembleDebug
```

## 7. Update: email verification requirement removed (28 December 2026)

Email verification is no longer required. Customers can register, log in and
check out without verifying their email address.

- Removed: the checkout check that returned `403 EMAIL_NOT_VERIFIED`, the
  verification email at registration, `GET /verify-email`,
  `POST /api/auth/verify-email`, `POST /api/auth/verify-email/resend`, the
  email services and Nodemailer dependency, SMTP settings in `env.js`, and the
  Android verification banner and checkout verification-required card.
- Kept: existing customer accounts and data. The `customers.email_verified`,
  `customers.email_verified_at` columns and `email_verification_tokens` table
  stay in the database but no longer affect checkout. Bank transfer, Chapa and
  simulated payments are unchanged.
- The test suite `test:chapa-email` was renamed to `test:chapa`. The 12 email
  verification cases (EV) were replaced by 5 auth/checkout cases (AC-01…AC-05).

Results observed on 28 December 2026 (real Express app and PostgreSQL; Chapa
API replaced by a local mock HTTP server; no SMTP):

| Check | Result | Evidence |
| --- | --- | --- |
| `npm run db:test` | 1 passed (PostgreSQL connection OK) | `test-evidence/nov-db-test.log` |
| `npm run test:chapa` | **39 passed, 0 failed** (AC-01…05, CH-01…34) | `test-evidence/chapa-results.json`, `test-evidence/chapa-run.log` |
| `npm run test:cart-orders` | 16 passed, 0 failed | `test-evidence/nov-reg-cart-orders.log` |
| `npm run test:admin-orders` | 13 passed, 0 failed | `test-evidence/nov-reg-admin-orders.log` |
| `npm run test:customer-workflow` | 8 passed, 0 failed | `test-evidence/nov-reg-customer-workflow.log` |
| `npm run test:admin-management` | 6 passed, 0 failed | `test-evidence/nov-reg-admin-management.log` |
| `npm run test:functional` | 96 passed, 0 failed | `test-evidence/nov-reg-functional.log`, `test-evidence/api-functional-results.json` |
| `./gradlew :app:assembleDebug` | BUILD SUCCESSFUL | `test-evidence/android-build-noverify.log` |

Notes on the test run:

- `backend/.env` now contains a Chapa `CHAPA_TEST_` secret key. The mock Chapa
  suite still sends requests only to its local mock server, uses the configured
  key only against that mock, and stops if `CHAPA_BASE_URL` is not the mock.
- `PAY-21` in `test:functional` was updated. It now checks both states: with no
  gateway it expects 503, and with Chapa test mode configured (as in the local
  `.env`) it expects 409 for a second active payment and 503 or 401 for the
  Chapa webhook.
- Not checked on 28 December 2026: Android runtime UI (no device or emulator
  attached), real Chapa sandbox checkout and webhook delivery. The admin
  dashboard UI was not re-tested because no admin screen changed.
- The earlier 27 December evidence files (`chapa-email-results.json`,
  `chapa-email-run*.log`) are kept as historical records of the test run before
  email verification was removed.

## 8. Real Chapa sandbox test (28 December 2026)

**Scope:** real Chapa API v2 test environment (`https://api.chapa.global`,
`checkout.chapa.global`) with the `CHAPA_TEST_` secret key in `backend/.env`.
No Chapa mock was used in this section. No live key and no real money.

**What was real:** Express backend and PostgreSQL `local_skincare`, the Chapa
API and hosted checkout page, the admin dashboard dev server, and the
bundled headless Chromium (CDP on port 9222, normal desktop user agent).
Chapa returned `403 Forbidden` to the default `HeadlessChrome` user agent, so
the scripts set a normal desktop Chrome user agent.

**Test data created (kept in the local database for inspection):**

- Test customer: id `195`, `sandbox.buyer.1798486023018@example.test`,
  `emailVerified=false`. Registration and checkout worked without email
  verification.
- Test product: Citrus Glow Essence, 1,980.00 ETB + 100.00 ETB delivery.
- Test orders: `344`, `373`, `374`, `375` (Chapa), `378` (bank transfer),
  `379` (simulated). All are 2,080.00 ETB.

### 8.1 Results

| Check | Result | Evidence |
| --- | --- | --- |
| Replacement `CHAPA_TEST_` key is configured in `backend/.env` | `CHAPA_SECRET_KEY` starts with `CHAPA_TEST_`, 56 characters, one line; loaded as `mode=test`, `gatewayProvider=chapa`. Key not printed, not in tracked files. | `.env` check; `test-evidence/sandbox-backend.log` |
| Backend authenticates with Chapa | `GET /api/payments/chapa/methods` → HTTP 200, `configured: true`, `mode: test`, `currency: ETB`, real methods: `test`, `awashbirr`, `mpesa`, `telebirr`, `cbebirr`. | `test-evidence/sandbox-chapa-methods.json` |
| Complete ETB sandbox checkout | Order `344` / `LS-20261228-A653C726`, payment `255`, merchant ref `LSfad518d8515e616c`, Chapa checkout ref `TEST1ce9088967f48b869992901769406d0e`. Real checkout page showed `Order #344`, `Test Mode`, `Test Bank Payment`. Entered Chapa test phone `251900000000` and clicked **Pay using Test Mode**. Chapa receipt `HCEfe1BXSx3C`: Status **Success**, Sub Total **2,080.00 ETB**, Charge **52.00 ETB**, Total **2,132.00 ETB**. | `sandbox-context.json`, `sandbox-pay-success.log`, `screenshots/functional-testing/sandbox/01-checkout-page.png`, `success-01-form.png`, `success-02-phone.png`, `success-03-result.png`, `success-04-receipt.png` |
| Payment status verified through the backend | First verify exposed a real bug: `reconciliation_required` / `verification_amount_mismatch` (expected `208000`, Chapa returned `213200` = order + `5200` service fee). After the fix (BUG-02), `POST /api/payments/255/chapa/verify` → `outcome: paid`; payment `255` status `paid`, `providerStatus: success`, `gatewayTransactionId: HCEfe1BXSx3C`, `verifiedAt` set, DB `provider_service_fee_cents=5200`. | `sandbox-chapa-verify-raw.json`, `sandbox-verify-success.json`, `sandbox-verify-success.log` |
| Order updated correctly | Order `344` changed `pending` → `confirmed`; `stock_reserved=true`; order history has `pending → confirmed` with reason `Payment verified.`; customer and admin APIs both show order `confirmed` and payment `paid`. | `test-evidence/sandbox-db-final.json`, `sandbox-verify-success.log` |
| Payment failure and retry | The hosted test page gave **Success** for test numbers `251911111111` (documented insufficient funds, order `373`, receipt `HCbosQO7w1LR`) and `251922222222` (documented cancel, order `374`, receipt `HCRyHgBRclN4`); both verified as `paid`/`confirmed`. Failure/retry was tested through the app with real Chapa attempts: order `375` / `LS-20261228-E7F1E944`, payment `292` (`TEST5b3973c7c3b87879e0c345944c8c21ef`) cancelled with `POST /api/payments/292/cancel` → payment `failed`, `providerStatus=cancelled_by_customer`, order stayed `pending`; retry payment `293` (`TEST2e8ede6f47162a4f9a450fa20d2ffb83`) paid with `251900000000`, Chapa receipt `HCDYYUg7mlMB`, verify `paid`, order `confirmed`. | `sandbox-pay-failB.log`, `sandbox-pay-cancelC.log`, `sandbox-orderD-cancel-retry.log`, `sandbox-pay-retryD.log`, `sandbox-verify-D.json` |
| Admin dashboard shows correct payment information | 10/10 checks passed. Payments list: `Payment #255`, `Chapa hosted checkout`, `CHAPA · TEST`, order `Confirmed`, `ETB 2,080.00`, `Paid`. Payment modal: `CHAPA (TEST MODE)` banner, Provider `chapa`, Provider mode `test`, Chapa reference `TEST1ce9088967f48b869992901769406d0e`, Gateway transaction ID `HCEfe1BXSx3C`, Transaction reference `LSfad518d8515e616c`, Chapa status `success`, `ETB 2,080.00`, Order status `Confirmed`, Verified timestamp, no manual Approve/Reject and no Verify button. Order list/detail: `Confirmed`, Sandbox Test Buyer, Citrus Glow Essence, `ETB 2,080.00`, `Online Gateway`, `Paid`, gateway ID. | `sandbox-admin-ui-results.json`, `sandbox-admin-ui.log`, `screenshots/functional-testing/sandbox/admin-01-payments-list-sandbox.png`, `admin-02-payment-detail-sandbox.png`, `admin-03-order-detail-sandbox.png` |
| Manual bank transfer still works | 10/10 combined checks passed (final run). Order `378` / `LS-20261228-CA5B6AF9`, payment `297`: demo bank accounts listed (2), bank transfer submitted (`submitted`, amount from order), receipt upload (`under_review`, `hasReceipt=true`), admin approval → `paid`, order `confirmed`. | `sandbox-bank-simulated-results.json`, `sandbox-bank-simulated.log` |
| Simulated payment still works | Order `379` / `LS-20261228-F14B4F54`: initiate `SIMULATED PAYMENT` notice, payment `298` failed by customer choice (order stayed `pending`), retry payment `299` succeeded → `paid`, order `confirmed`, `provider=simulated`, gateway ref `SIMTX-13969CB6C672`, clearly separate from Chapa. | `sandbox-bank-simulated-results.json`, `sandbox-bank-simulated.log` |

Reconciliation issue `#24` (opened by the first amount-mismatch verify) was
resolved by the admin account with a note explaining the service-fee cause
and the re-verification.

### 8.2 Regression after the fix (28 December 2026)

| Suite | Result | Evidence |
| --- | --- | --- |
| `npm run test:chapa` (mock Chapa, includes new `CH-35` service-fee case) | **40 passed, 0 failed** | `test-evidence/sandbox-mock-results.json`, `sandbox-mock-run.log` |
| `npm run test:functional` | 96 passed, 0 failed | `test-evidence/sandbox-reg-test_functional.log` |
| `npm run test:cart-orders` | 16 passed, 0 failed | `test-evidence/sandbox-reg-test_cart-orders.log` |
| `npm run test:admin-orders` | 13 passed, 0 failed | `test-evidence/sandbox-reg-test_admin-orders.log` |
| `npm run test:customer-workflow` | 8 passed, 0 failed | `test-evidence/sandbox-reg-test_customer-workflow.log` |
| `npm run test:admin-management` | 6 passed, 0 failed | `test-evidence/sandbox-reg-test_admin-management.log` |
| `npm run db:test` | exit 0, PostgreSQL connection OK | `test-evidence/sandbox-reg-db_test.log` |

### 8.3 Not checked in the real sandbox

- **Real webhook delivery and signature headers:** `CHAPA_WEBHOOK_SECRET`,
  webhook username/password and a public HTTPS callback URL are not
  configured. No `callback_url` was sent, so Chapa had no URL to call.
  Webhook handling is covered only by the mock suite.
- **Chapa-side failed payment outcome:** the hosted test page offered only
  `Test Bank Payment`. The documented insufficient-funds and cancel phone
  numbers returned `Success`. Card and mobile-wallet options were not shown.
  Failure/retry was verified through the app's cancel + new attempt flow.
- **Android runtime UI:** no device or emulator attached.
- **Live mode:** not used. No live key, no real money.
- **Observation:** `provider_service_fee_cents` (5200) is stored in the
  database, but the admin payment API and payment modal do not expose or show
  it, although `backend/PAYMENTS.md` listed `providerServiceFeeCents` for
  admin responses. The documentation was corrected; no admin code change was
  made.

**Scripts added for this sandbox run:** `tests/functional/sandbox_browser.mjs`,
`sandbox_01_init.mjs`, `sandbox_02_pay.mjs`, `sandbox_03_order.mjs`,
`sandbox_04_cancel_retry.mjs`, `sandbox_05_admin_ui.mjs`,
`sandbox_06_bank_simulated.mjs`, `sandbox_inspect_checkout.mjs`,
`sandbox_inspect_receipt.mjs`.

---

## 9. Deployment-readiness verification (30 December 2026)

**Environment:** Windows, Node v22.20.0, local PostgreSQL 18 + local `backend/.env` (local split DB settings, local disk storage), real Supabase project `luma-skin-care` (`ssweqpzvtgvxvnljegan`) for Storage checks, Chapa API v2 test mode, Android emulator `Pixel_8` (API 36, `emulator-5554`). No Render service exists yet.

| Check | Result | Evidence |
| --- | --- | --- |
| Local backend starts and `/api/health` returns 200 `database: connected` | PASS | `test-evidence/prod-mode-start.log`, curl check |
| Local migrations: all 12 applied; new `013_enable_rls.sql` applied once and re-run skipped | PASS | `npm run db:migrate`, local DB |
| RLS enabled on 19 application tables (no public policies) | PASS (local) | migration 013; not yet applied to Supabase because the database password is not available |
| Admin dashboard served by Express at `/admin/` (200, CSS 200, `/admin` → 301 `/admin/`) | PASS (local) | curl checks |
| Admin login (`owner@luma.demo`) returns 200; admin summary without token returns 401 | PASS (local) | curl checks |
| Production-mode startup with `STORAGE_PROVIDER=supabase` and Supabase credentials | PASS (local DB) | health 200, `/admin/` 200 |
| Supabase buckets exist: `product-images` public 5 MB (jpeg/png/webp); `payment-receipts` private 10 MB (jpeg/png/webp/pdf) | PASS | Storage API bucket list |
| Supabase Storage upload → read → delete round trip for both buckets | PASS after BUG-03 fix | BUG_REPORT.md BUG-03 |
| `backend` test suites: functional 96/96, Chapa 40/40, `db:test` OK | PASS | `test-evidence/api-functional-results.json`, `test-evidence/chapa-results.json` |
| Chapa test mode configured: `/api/payments/chapa/methods` returns 200 with methods (`test`, `awashbirr`, …) | PASS | curl with demo customer token |
| Android debug APK builds | PASS | `app/build/outputs/apk/debug/app-debug.apk`, `test-evidence/android-final-builds.log` |
| Android app launches on emulator, shows Home with hero, categories and Featured products from local backend | PASS | `screenshots/functional-testing/android/final-smoke-home.png` |
| Android release APK (`assembleRelease`, HTTPS Render URL, cleartext disabled, legacy vector icon for API 24–25) | NOT VERIFIED YET | see Android release build log; no Render URL to test against |
| Render deployment (`/api/health`, `/admin/`, Supabase DB migrations, seeded products, storage upload, admin login on Render) | BLOCKED | No Render account login/API key in this environment, and no Supabase database password/`DATABASE_URL` in the project. See `DEPLOYMENT.md` for the exact steps and values needed. |
| Android release APK connected to Render | BLOCKED | Depends on the Render deployment |

**Real Chapa sandbox:** the earlier sandbox run (section 8) verified hosted checkout, verify, cancel/retry and admin UI against Chapa test mode. In this run only the methods endpoint was checked against the real Chapa test API.

**Scripts/tools added or fixed for this stage:** `backend/src/services/supabaseStorage.js`, `013_enable_rls.sql`, `render.yaml`, `DEPLOYMENT.md`.
