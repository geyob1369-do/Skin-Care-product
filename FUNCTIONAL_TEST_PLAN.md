# Luma Skin Care — Functional Test Plan

University project functional test, run on 24 December 2026 against the
existing codebase in this repository. No application feature was added and the
project was not rebuilt. Only one genuine bug was fixed (see `BUG_REPORT.md`)
and one test script was added for the new tests.

## 1. Objective

Prove that the Luma Skin Care system works end to end for a university
demonstration:

- Customer Android app (registration, login, profile, addresses, catalog, cart,
  checkout, simulated and bank-transfer payments, orders, error states).
- Backend REST API and PostgreSQL database (rules, stock, ownership, status
  transitions, security, error handling).
- Admin dashboard in a real browser (login, dashboard, products, categories,
  inventory, orders, payments, bank accounts, customers, reconciliation,
  profile/logout).
- Integration: actions in the admin dashboard must appear in the Android app
  and must update the database correctly.

## 2. System under test

| Part | Details |
| --- | --- |
| Backend | Node.js + Express API, `backend/`, running at `http://127.0.0.1:5000` (`npm start`) |
| Database | PostgreSQL 18, database `local_skincare`, local server |
| Android app | Kotlin/Compose debug build, `com.localskincare/.MainActivity`, versionName 1.0, package `app/build/outputs/apk/debug/app-debug.apk` (14,101,045 bytes), installed on AVD Pixel_8, Android 16 (API 36), 1080x2400, serial `emulator-5556` |
| Admin dashboard | Static web app, `frontend/admin/`, served at `http://127.0.0.1:5500` by `node dev-server.js` (proxies `/api` to the backend) |
| Browser for tests | Playwright's bundled Chromium build 1148 (`chrome.exe`), headless, 1440x1050, driven over the Chrome DevTools Protocol |
| Android UI driver | `tests/functional/android_driver.py` (adb input events + `uiautomator dump` XML) and `tests/functional/android_ui_test.py` |
| Admin UI driver | `tests/functional/admin_ui_test.mjs` (raw CDP over Node 22 WebSocket/fetch, no new npm package) |
| Demo admin | `owner@luma.demo` / `LumaDemo2026` (existing demo account) |

Existing demo data was preserved: customers 48 and 56, orders 138–141 and
158–160, admins (id 28), bank accounts 25 and 26, and the 10 existing
products/categories were not changed by the new tests.

## 3. Scope and test levels

| Level | ID prefix | How it runs | Cases |
| --- | --- | --- | --- |
| Database connectivity | DB-01 | Existing `npm run db:test` | 1 |
| API functional (success and failure paths) | AUTH, PROF, ADDR, CAT, CART, CHK, PAY, ORD, INV, ADM, DEL, SEC, ERR | Existing suites `test:cart-orders`, `test:admin-orders`, `test:customer-workflow`, `test:admin-management` (reused, 43 steps) and new `npm run test:functional` (`backend/src/scripts/testFunctional.js`, 96 cases) | 43 + 96 |
| Android UI on the emulator | AND-01 … AND-22 | `python tests/functional/android_ui_test.py --phase 1` then `--phase 2` | 22 |
| Admin dashboard in a browser | WEB-01 … WEB-16 | `node tests/functional/admin_ui_test.mjs` | 16 |
| End-to-end (app → backend → database → admin → app) | AND-16…AND-21, WEB-09…WEB-12 | Android phase 1 creates test customer/orders/payments; browser test approves/rejects/cancels/delivers; Android phase 2 verifies the result in the app | covered inside AND/WEB cases |

Total planned cases: **178** (1 + 43 + 96 + 22 + 16).

### Mapping to the requested testing scope

1. Customer authentication — AUTH-01…09, AND-02…06, WEB-01…03, WEB-16.
2. Customer profile — PROF-01…04, AND-06, AND-07.
3. Addresses — ADDR-01…09, AND-08…10.
4. Product catalog — CAT-01…06, AND-01, AND-11.
5. Cart — CART-01…09, AND-12.
6. Checkout — CHK-01…05, AND-13.
7. Payments — PAY-01…21, AND-15, AND-16, AND-17, AND-19, AND-20, WEB-09, WEB-10.
8. Orders — ORD-01…06, AND-13, AND-14, AND-18, AND-19…21, WEB-08, WEB-11, WEB-12.
9. Inventory — INV-01…04, AND-13, AND-14, WEB-07, WEB-11, WEB-12.
10. Admin dashboard — ADM-01…12, DEL-01…04, WEB-04…16.
11. Delivery — DEL-01…04, WEB-11, AND-19.
12. Security — SEC-01…05, AUTH-09, ADDR-06, CART-08, PAY-12, ORD-02, WEB-01, WEB-16.
13. Error handling — ERR-01, ERR-02, AND-22, plus invalid-input cases in every group and CHK-05/INV failure paths.

Specific focus points from the brief are covered by:

- Exactly one order per checkout: CHK-03, CHK-04, `test:cart-orders` step 9/10, AND-13, AND-15.
- Stock reserved once and restored: CHK-03, CHK-05, INV-01…04, PAY-05, PAY-15, PAY-19, AND-14, WEB-11, WEB-12.
- Customers see only their own orders and receipts: ORD-01, ORD-02, PAY-12, SEC-05, ADDR-06.
- Admin actions reflected in the app: AND-19, AND-20, AND-21.
- Approve/reject keeps order and payment consistent: PAY-15…18, WEB-09, WEB-10, AND-19, AND-20.
- Invalid status transitions rejected: DEL-02, DEL-03, `test:admin-orders` step 12, WEB-11 end state.
- Totals corrected: CART-07, CHK-03, PAY-20, AND-12, AND-13.
- Safe retry without duplicate orders/payments: PAY-03, PAY-04, PAY-06, AND-15.

## 4. Test data and cleanup

- Every test uses clearly marked test data:
  - API suites: unique suffixes with emails like `task6b.*@example.test`, `task7.*@example.test`, `functional.*@example.test`, `ft.*@example.test`, products/categories with prefixes `FT `, `Test `, `Functional`, or per-suite names.
  - Android UI: customer `ft.android.<suffix>@example.test`, category `FT Mobile Cat <suffix>`, product `FT Mobile Serum <suffix>` (price 120.00 ETB, stock 20), receipt photo `ft-receipt-<suffix>.png` pushed to the emulator.
  - Admin UI: category `FT UI Cat <suffix>`, bank account `FT Bank UI <suffix>` (created, deactivated, renamed, then removed).
- Cleanup:
  - Existing suites clean up their own rows at the end of each run.
  - `backend/src/scripts/testFunctional.js` sweeps all `FT ` products/categories/banks and its test customers/orders/payments/audit rows and removes receipt files; it verifies that no test rows remain.
  - `tests/functional/cleanup_android_test.mjs` removes the Android/browser test customers (`ft.android.%@example.test`), their orders, payments, receipts, audit logs, carts and addresses, the `FT Mobile %` / `FT UI %` products and categories, and the `FT Bank UI %` bank accounts.
- Only the simulated payment provider is used (no real payment credentials, no
  real gateway, no real money). Bank transfers use the existing demo bank
  accounts and generated test receipt PNG files.
- Database failure is only tested where safe: `ERR-01` checks the health
  endpoint with the database pool failing (in-process stub), and `ERR-02`
  checks the dashboard proxy with the backend unreachable. No tables were
  dropped or corrupted.

## 5. Entry criteria

- Backend started with `npm start` from `backend/` and `/api/health` returns 200.
- PostgreSQL 18 database `local_skincare` reachable with existing migrations.
- Admin dashboard dev server on port 5500 (`cd frontend/admin && node dev-server.js`).
- Emulator `emulator-5556` running with the debug APK installed.
- Existing suites pass as a baseline before new tests.

## 6. Exit criteria

- Every planned case has PASS, FAIL, BLOCKED or NOT TESTED with evidence.
- No open failures caused by the application; any genuine bug is fixed and
  covered by a regression case, and the affected and broader suites are rerun.
- Test data removed; existing demo data unchanged.
- Deliverables written: `FUNCTIONAL_TEST_PLAN.md`, `FUNCTIONAL_TEST_CASES.md`,
  `FUNCTIONAL_TEST_REPORT.md`, `BUG_REPORT.md`, and real screenshots in
  `screenshots/functional-testing/`.

## 7. Procedure for each case

Each case records: test ID, feature, preconditions, steps, expected result,
actual result, status (PASS/FAIL/BLOCKED/NOT TESTED) and evidence (command
output, API/DB verification, JSON result entry, or screenshot path).

Result files:

- `test-evidence/api-functional-results.json` — 96 API cases (machine JSON),
  plus logs `test-evidence/api-functional-run2.log` (clean full run) and
  `test-evidence/api-functional-run1.log` (first run, one real bug found).
- Existing suites `test:cart-orders`, `test:admin-orders`,
  `test:customer-workflow`, `test:admin-management` print their PASS/FAIL steps
  to stdout; logs are saved in `test-evidence/regression-*.log` (and baseline
  logs in `test-evidence/baseline-*.log`).
- `test-evidence/android-ui-results.json` — Android UI cases and screenshots.
- `test-evidence/admin-ui-results.json` — admin browser cases and screenshots.
- `test-evidence/android-context.json` — IDs shared between Android phase 1,
  the browser test, Android phase 2, and cleanup.

## 8. Out of scope and limitations

- No load/performance or penetration testing beyond the targeted security cases.
- Real online card/bank gateway is intentionally not configured (academic demo);
  `PAY-21` only checks the safe "not configured" response and webhook rejection.
- Database outage is tested safely at the API boundary, not by stopping the
  PostgreSQL service.
- Admin dashboard is tested in Chromium only (headless desktop 1440x1050); mobile
  layouts and other browsers are not tested.
- Android UI tests drive one emulator with UI automation; animations/timing are
  handled with waits, and the system photo/document picker is used as-is.
- Notification/email features do not exist in the project and are not tested.

## 9. Commands (final versions are repeated in `FUNCTIONAL_TEST_REPORT.md`)

```bash
# Backend (from backend/)
npm run db:test
npm run test:cart-orders
npm run test:admin-orders
npm run test:customer-workflow
npm run test:admin-management
npm run test:functional

# Admin dashboard server (new terminal)
cd frontend/admin && node dev-server.js

# Admin browser UI tests
node tests/functional/admin_ui_test.mjs

# Android UI tests
python tests/functional/android_ui_test.py --phase 1
# (run admin browser tests here)
python tests/functional/android_ui_test.py --phase 2

# Test data cleanup
cd backend && node ../tests/functional/cleanup_android_test.mjs
```

## 10. Addendum: Chapa API v2 (test mode) and email verification (27 December 2026; updated 28 December 2026)

This addendum added Chapa test-mode hosted checkout and customer email
verification on 27 December 2026. On 28 December 2026 the email verification
requirement was removed: customers register, log in and check out without
verifying their email. The EV cases were replaced by AC cases (auth and
checkout without verification). Results are in `FUNCTIONAL_TEST_REPORT.md`.

| Level | How it runs | Cases |
| --- | --- | --- |
| Auth/checkout without email verification (AC) + Chapa and regressions (CH) | `cd backend && npm run test:chapa` (real Express app + PostgreSQL; **mock** local Chapa HTTP server; no SMTP) | 39 (AC-01…AC-05, CH-01…CH-34) |
| Admin dashboard Chapa view (MOCK Chapa) | `tests/functional/chapa_admin_mock_seed.mjs` (mock Chapa + seed) then `node tests/functional/chapa_admin_ui_check.mjs` (real admin dev server, backend, PostgreSQL, headless Chromium) | 8 browser assertions, 3 screenshots |
| Regression suites | `npm run db:test`, `test:cart-orders` (16), `test:admin-orders` (13), `test:customer-workflow` (8), `test:admin-management` (6), `test:functional` (96) | 140 |
| Android build | `./gradlew :app:assembleDebug` | Build only |

Scope of the 39 cases (28 December 2026):

- Auth and checkout (AC-01…AC-05): registration without a verification email
(no verification fields, no token rows), unverified login and checkout with
stock reserve and cancel restore, duplicate registration 409 and wrong
password 401, profile read and update, removed verify/resend/landing routes
return 404. The email verification (EV) cases were removed with the feature.
- Chapa: methods auth and ETB filtering (Telebirr and others), initiate auth
and ownership, server-side ETB amount in cents, idempotency key and preferred
methods, unavailable method rejected before calling Chapa, duplicate pending
attempt 409, failed init retry with same key and new attempt with new key,
pending verify does not mark paid, verified success confirms once without
double stock deduction, repeated verify idempotent, failed and cancelled
recorded with retry allowed, amount/currency/reference mismatch leads to
reconciliation and never paid, webhook bad/missing signature rejected, signed
success webhook verifies and confirms, duplicate webhook not reprocessed,
pending/failed webhook verification does not confirm, out-of-order and late
events cannot undo a paid payment, live-mode webhook rejected, webhook
amount/currency check, unknown reference rejected, non-payment events ignored,
cancel pending attempt allows a new one, owner-only verify/cancel, admin cannot
manually approve/reject Chapa, temporary Chapa outage returns 502 without
marking paid or failed, admin view and admin verify through provider evidence
only, cancelling a pending order restores stock once and paid orders cannot be
cancelled, bank transfer regression, simulated flow unchanged.

New commands:

```bash
cd backend && npm run test:chapa

# Admin Chapa UI check (mock Chapa; use three terminals)
# 1) backend with CHAPA_SECRET_KEY=CHAPA_TEST_mock_secret_key_for_ui_check,
#    CHAPA_BASE_URL=http://127.0.0.1:5199, CHAPA_WEBHOOK_SECRET=...
# 2) cd frontend/admin && node dev-server.js
# 3) node tests/functional/chapa_admin_mock_seed.mjs && node tests/functional/chapa_admin_ui_check.mjs
```

The admin Chapa UI check created one mock Chapa order for the demo customer. It
was removed afterwards and the reserved stock was restored with
`cd backend && node ../tests/functional/chapa_admin_mock_cleanup.mjs`.

Limitations for this addendum:

- Real Chapa sandbox calls are **not tested** in the mock suite; they are marked
  as remaining setup steps in `FUNCTIONAL_TEST_REPORT.md`. Email verification is
  no longer part of the application.
- No Android emulator or device was attached, so the new Android screens were
  compiled only and not viewed at runtime.
