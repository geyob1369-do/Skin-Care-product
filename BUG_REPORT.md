# Luma Skin Care — Bug Report

One genuine application bug was found and fixed during functional testing.
Test-script mistakes that looked like failures at first are listed separately
at the end; they were not application bugs.

## BUG-01 — Duplicate category names with different letter case were accepted

| Field | Value |
| --- | --- |
| Severity | Medium (data integrity — two categories can look identical in the app/admin) |
| Status | **Fixed** and covered by a regression test |
| Found by | API functional run 1, case `ADM-07` (`npm run test:functional`), log `test-evidence/api-functional-run1.log` lines 120–123 |
| Component | Backend — admin category management |

### Steps to reproduce (before fix)

1. Log in as admin.
2. `POST /api/admin/categories` with `{"name": "FT EMPTY CAT 12345"}` → `201 Created`.
3. `POST /api/admin/categories` with `{"name": "ft empty cat 12345"}` (same name, lowercase).
4. Also possible: `PUT /api/admin/categories/:id` renaming a category to another existing name in a different letter case.

### Expected result

Step 3 returns `409 Conflict` with a duplicate-name error, because category
names must be unique. The database unique constraint on `categories.name` is
case-sensitive, so it did not stop this.

### Actual result (before fix)

Step 3 returned `201 Created` and a second category was stored (`201 !== 409`
in the test assertion). The admin dashboard and the Android app could then show
two categories that look the same, and products could be split between them.

### Root cause

`backend/src/services/adminCategoryService.js` relied only on the database
`UNIQUE(name)` constraint, which compares text case-sensitively. There was no
case-insensitive duplicate check in `createAdminCategory` or
`updateAdminCategory`.

### Affected file and functions

- File: `backend/src/services/adminCategoryService.js`
- Functions: `createAdminCategory`, `updateAdminCategory`

### Fix applied

- In `createAdminCategory`: before inserting, check
  `SELECT 1 FROM categories WHERE lower(name) = lower($1) LIMIT 1`; if a row
  exists, throw `409` with message `A category with this name already exists.`
- In `updateAdminCategory`: when the update includes a new `name`, check
  `SELECT 1 FROM categories WHERE lower(name) = lower($1) AND id <> $2 LIMIT 1`;
  if a row exists, throw the same `409` error.

No change was made to the database schema or to existing category data.

### Regression test added / updated

- `ADM-07` in `backend/src/scripts/testFunctional.js`:
  - creates `FT EMPTY CAT <suffix>`,
  - tries to create `ft empty cat <suffix>` → expects `409` and the exact message,
  - tries to rename another category to an existing name with different letter
    case → expects `409`,
  - verifies valid rename and that deleting a category with products is blocked.
- Browser regression: `WEB-06` in `tests/functional/admin_ui_test.mjs` creates a
  category through the admin UI, then submits the lowercase duplicate and sees
  the form error; it then deletes the category.

### Test reruns after the fix

| Suite | Result | Evidence |
| --- | --- | --- |
| `npm run test:functional` (all 96 API cases) | 96 passed, 0 failed | `test-evidence/api-functional-run2.log`, `test-evidence/api-functional-results.json` |
| `npm run test:admin-management` (includes category step) | 6 passed, 0 failed | `test-evidence/regression-admin-management.log` |
| `npm run test:cart-orders` | 16 passed, 0 failed | `test-evidence/regression-cart-orders.log` |
| `npm run test:admin-orders` | 13 passed, 0 failed | `test-evidence/regression-admin-orders.log` |
| `npm run test:customer-workflow` | 8 passed, 0 failed | `test-evidence/regression-customer-workflow.log` |
| `npm run db:test` | exit 0, PostgreSQL connection OK | `test-evidence/regression-db-test.log` |
| Admin browser duplicate-category check | see `FUNCTIONAL_TEST_REPORT.md` (`WEB-06`) | `screenshots/functional-testing/admin/05-category-duplicate-error.png` |

## BUG-02 — Real Chapa verify amount includes the service fee and failed strict amount check

| Field | Value |
| --- | --- |
| Severity | High — real Chapa payments could not be confirmed; payment stayed `under_review` and the order stayed `pending` |
| Status | **Fixed** and covered by a regression test |
| Found by | Real Chapa sandbox test, `POST /api/payments/255/chapa/verify` on 28 December 2026 (`test-evidence/sandbox-verify-success.log` first run) |
| Component | Backend — Chapa verification and webhook amount check |

### Steps to reproduce (before fix)

1. Start a real Chapa test-mode hosted checkout for an order of 2,080.00 ETB.
   Initialize with amount `208000` cents (2,080.00 ETB).
2. Pay on the Chapa test page with test phone `251900000000`.
3. Chapa verify returns `amount: 213200` and `service_fee: 5200`.
   The Chapa receipt shows Sub Total 2,080.00 ETB + Charge 52.00 ETB = Total
   2,132.00 ETB.
4. Call `POST /api/payments/:id/chapa/verify`.

### Expected result

Payment becomes `paid` and the order becomes `confirmed`.

### Actual result (before fix)

Verify returned `outcome: reconciliation_required` and issue type
`verification_amount_mismatch` (`expectedCents: 208000`, `verifiedCents:
213200`). The payment stayed `under_review`, the order stayed `pending`, and
an open row was written to `payment_reconciliation_issues`.

### Root cause

`applyChapaVerification` (and the webhook checks) required the verified amount
to equal the order total exactly. Real Chapa v2 reports the total the customer
paid, which includes the Chapa service fee when the customer pays that fee.

### Fix applied

- Added `chapaAmountMatches(expectedCents, value)` in
  `backend/src/services/paymentService.js`. It accepts the exact order amount,
  or the order amount plus the positive `service_fee_cents` reported by Chapa.
  Any other amount, including every underpayment, is still a mismatch.
- Used the helper in customer/admin verification, webhook event amount
  validation and webhook verification amount validation.
- `parseWebhookEvent` in `backend/src/services/gateway/chapaProvider.js` now
  also parses `service_fee` into `serviceFeeCents`.
- Mismatch details now include `serviceFeeCents`.

### Regression test added

- `CH-35` in `backend/src/scripts/chapaCases.js`: mock verify success with
  `service_fee=5200` and `amount=30200` (order 25000 + fee 5200) must produce
  `outcome=paid`, payment `paid`, stored fee `5200`, order `confirmed`, and no
  reconciliation issue. `CH-14` (amount 24999 vs 25000) still expects a
  mismatch.
- After the fix: real sandbox re-verify returned `paid` (payment 255, order
  344 confirmed), mock suite 40/40 passed, and functional 96/96 passed.
- The open reconciliation issue `#24` created by the first real verify was
  resolved by the admin account with a note explaining the cause.

---

## BUG-01 — Pending Chapa payment could not be resumed from Android order details

| Field | Detail |
| --- | --- |
| Severity | High — a customer who left the Chapa page could not reopen, check or cancel the pending payment from the order |
| Component | Android app — `OrderDetailsScreen.kt` |
| Found by | Android emulator test, order 404 (`LS-20261228-894E2A94`) with a pending Chapa payment |
| Fix | Order details now treats a latest Chapa payment with status `pending` as actionable. It shows **Continue Chapa payment** (opens the payment screen with the pending card), or **View payment status** when under review. Both buttons open `onPayOrder`. |
| Verification | Rebuilt debug APK, installed on emulator. Order 404 showed **Continue Chapa payment** and opened the Chapa pending card with **I have finished - check payment status** and **Cancel this payment attempt**. Cancel set the payment to `failed` (`cancelled_by_customer`) and the order stayed `pending`. |

## BUG-03 — Supabase Storage 400 on missing objects crashed file reads

| Field | Detail |
| --- | --- |
| Severity | Medium — deleting or reading a missing product image or receipt threw a server error instead of returning "not found" |
| Component | Backend — `backend/src/services/supabaseStorage.js` |
| Found by | Real Supabase Storage round-trip test on 30 December 2026. Upload and read succeeded; reading a deleted object returned HTTP 400 with `{"statusCode":404,"code":"NoSuchKey"}`. `readSupabaseObject` only treated HTTP 404 as missing. |
| Fix | `readSupabaseObject` now returns `null` for HTTP 404 and for HTTP 400 bodies with `statusCode: 404` or `code: NoSuchKey`. |
| Verification | Re-ran the round trip for both buckets: upload → read matched bytes; after delete the read returned `null` without an error. |

## BUG-04 — Storage and hosted-database settings were validated but not exported

| Field | Detail |
| --- | --- |
| Severity | High for deployment — starting with `STORAGE_PROVIDER=supabase` would crash on the first image or receipt operation |
| Component | Backend — `backend/src/config/env.js` |
| Found by | Deployment-readiness audit on 30 December 2026. Uncommitted changes read `config.storage.*` and `config.db.connectionString` / `config.db.ssl`, but the config object did not contain them. |
| Fix | Exported `config.storage` (`provider`, `supabaseUrl`, `supabaseSecretKey`, bucket names) and `config.db.connectionString` / `config.db.ssl`. |
| Verification | Backend started with `STORAGE_PROVIDER=supabase` against the real Supabase project: `/api/health` returned 200, `/admin/` returned 200, and both storage buckets passed upload/read/delete round trips. Functional 96/96 and Chapa 40/40 still pass. |

## Failures that were test-script mistakes (not application bugs)

First runs of the new test scripts showed failures that were caused by wrong
assumptions in the test code. The application behaviour was correct; the tests
were fixed, not the app.

| Where | First symptom | Cause in the test script | Correction |
| --- | --- | --- | --- |
| API run 1 `AUTH-01` | Registration response field expectation mismatch | Test expected `201`/field shape that differs from the documented API response used by the app | Expectation aligned with the real API contract; rerun passes |
| API run 1 `CHK-05`, `INV-01`, `INV-02`, `INV-04` | `404 Route not found: PATCH /api/admin/products/:id/stock` | Test called `PATCH`; the existing route is `POST` | Test uses `POST`; rerun passes |
| API run 1 `ORD-03` | `404 Order not found.` | Test used the wrong order id variable after the cancel call | Test reads the created order id; rerun passes |
| Android run 1 `AND-09` | Could not find "Go back" | The address form stays scrolled down after validation; the back button was off-screen | Test scrolls the form to the top first; Android run 2 passes |
| Android run 1 `AND-01` | Home screen categories missing | Emulator showed Android's "Luma Skin Care isn't responding" dialog during a slow cold start | Test driver now waits for the dialog, chooses Wait, and allows more startup time; not an app crash (no crash in logcat) |

## Not bugs / known limitations observed

- The system photo/document picker is a separate Android system activity; tests
  pick the first image shown.
- Real online card/bank payment is intentionally not implemented: the
  simulated provider and manual bank transfer with receipt review are the
  supported payment flows.
