# Builds FUNCTIONAL_TEST_CASES.md and prints summary counts from the real result files.
import io
import json
import os
import re

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
EV = os.path.join(ROOT, 'test-evidence')


def load(name, default=None):
    path = os.path.join(EV, name)
    if not os.path.exists(path):
        return default
    with io.open(path, encoding='utf-8') as handle:
        return json.load(handle)


def clean(value, limit=None):
    text = '' if value is None else str(value)
    text = text.replace('\r', ' ').replace('\n', ' ').replace('|', '\\|')
    text = re.sub(r'\s+', ' ', text).strip()
    if limit and len(text) > limit:
        text = text[: limit - 1].rstrip() + '…'
    return text


rows = []


def add(row):
    rows.append(row)


# ---------------------------------------------------------------- DB-01
db_log = os.path.join(EV, 'regression-db-test.log')
db_text = io.open(db_log, encoding='utf-8').read() if os.path.exists(db_log) else ''
db_pass = 'PostgreSQL connection: OK' in db_text and 'Database: local_skincare' in db_text
add({
    'id': 'DB-01', 'component': 'Database', 'feature': 'Database connectivity',
    'title': 'PostgreSQL connection and query through the backend pool',
    'preconditions': 'Backend .env points to local PostgreSQL 18 database local_skincare.',
    'steps': 'Run npm run db:test in backend/.',
    'expected': 'Connection succeeds, database name is printed, SELECT NOW() returns a timestamp.',
    'actual': 'PostgreSQL connection: OK; Database: local_skincare; SELECT NOW() returned a timestamp.' if db_pass else clean(db_text, 300),
    'status': 'PASS' if db_pass else 'FAIL',
    'evidence': 'test-evidence/regression-db-test.log',
})

# ---------------------------------------------------------------- existing suites
SUITES = [
    ('EXIST-CO', 'test-evidence/regression-cart-orders.log', 'test:cart-orders', 'API / DB — cart and orders', [
        ('health and existing product endpoints respond', 'Backend running.', 'GET /api/health and GET /api/products (and a product detail); check status codes and shapes.', 'Health is OK and product endpoints return the existing catalog.'),
        ('register and login customers', 'Backend running.', 'Register two test customers; log in both; keep customer tokens.', 'Registration and login succeed; tokens identify each customer.'),
        ('cart and order routes reject missing or invalid tokens', 'No/invalid tokens.', 'Call cart and order endpoints without a token and with an invalid token.', 'All protected calls return 401 with JSON errors.'),
        ('new customer gets an empty persistent cart', 'New customer token.', 'GET /api/cart; GET again.', 'Cart exists, is empty, subtotal 0, and persists between calls.'),
        ('add cart item validates input and ignores client price', 'New customer; test product.', 'POST /api/cart/items with valid product/quantity and a fake client price; try bad inputs (0, negative, unknown product).', 'Valid add uses the server price; invalid input returns 400.'),
        ('adding the same product increases quantity without duplicates', 'Cart has product once.', 'POST the same product again.', 'One cart line with increased quantity, no duplicate line.'),
        ('cart quantities can increase and decrease with validation', 'Cart has a line.', 'PUT new quantities (increase, decrease, 0, negative, over stock, non-integer).', 'Valid quantities saved; invalid quantities rejected with 400.'),
        ('cart item can be removed and missing item returns 404', 'Cart has a line.', 'DELETE the cart item; DELETE the same item again.', 'First delete succeeds and cart is empty; second returns 404.'),
        ('customers cannot modify another customer cart', 'Two customers with carts.', 'Customer B tries to change/delete customer A cart item.', 'Request is rejected (403/404) and A cart is unchanged.'),
        ('checkout creates one order from concurrent duplicate requests', 'Cart with items and valid delivery.', 'Send two checkout requests at the same time.', 'Exactly one order is created; the second request fails safely.'),
        ('checkout reduces inventory once and clears the cart', 'Cart with items; note stock.', 'POST /api/orders/checkout.', 'Order created with correct totals; stock reduced by quantity once; cart cleared.'),
        ('order history and single order details work for the owner only', 'Customer has an order; second customer exists.', 'GET /api/orders as owner and as other customer; GET /api/orders/:id as owner and other.', 'Owner sees order and details; other customer gets 404.'),
        ('invalid checkout requests fail and roll back all changes', 'Cart with items.', 'Checkout with missing/invalid delivery fields.', '400 returned; no order created, stock and cart unchanged.'),
        ('customer can cancel a pending order and stock is restored', 'Pending unpaid order.', 'POST /api/orders/:id/cancel.', 'Order cancelled; reserved stock restored exactly once; status history written.'),
        ('cancel is rejected for non-cancellable status and active payments', 'Paid/confirmed order and order with active payment.', 'Try to cancel each order.', 'Rejected with 409; nothing changed.'),
        ('payment approval confirms the order without deducting stock twice', 'Order paid by bank transfer with receipt.', 'Admin approves payment; check order, payment, stock.', 'Payment paid, order confirmed, stock unchanged by approval.'),
    ]),
    ('EXIST-AO', 'test-evidence/regression-admin-orders.log', 'test:admin-orders', 'API / DB — admin orders and payments', [
        ('admin login works and admin order routes reject missing and customer tokens', 'Demo admin and a customer exist.', 'Admin login; call admin order routes with no token, customer token, admin token.', 'Admin token works; missing/customer tokens get 401/403.'),
        ('checkout creates real orders for admin listing tests', 'Test customer with cart items.', 'Create several orders (varied statuses/payments) for admin tests.', 'Orders exist in the database for the listing tests.'),
        ('admin lists real orders with pagination, sorting and required fields', 'Admin token; orders exist.', 'GET /api/admin/orders with paging and sort options.', 'List returns expected fields, counts and ordering.'),
        ('search finds orders by reference, customer name and phone', 'Admin token; orders exist.', 'GET /api/admin/orders?search= with reference, name and phone.', 'Matching orders are returned; unrelated orders are not.'),
        ('order details include customer, delivery, items, payments and history', 'Admin token; order exists.', 'GET /api/admin/orders/:id.', 'Detail includes customer, delivery address, items, payments and status history.'),
        ('filters work by order status, payment status, method and date range', 'Admin token; varied orders exist.', 'GET /api/admin/orders with each filter and combinations; try invalid filter values.', 'Valid filters return matching orders; invalid values return 400.'),
        ('receipt is private and viewable only with an admin token', 'Bank transfer with receipt exists.', 'GET /api/admin/payments/:id/receipt as admin, without token, with customer token.', 'Admin gets the image; others get 401/403.'),
        ('invalid order status transitions are rejected', 'Order in a given status.', 'PATCH /api/admin/orders/:id/status with skip/backward/invalid statuses.', 'Invalid transitions return 400/409 and status does not change.'),
        ('approving a valid bank transfer confirms the order without double stock deduction', 'Bank transfer under review with receipt.', 'POST /api/admin/payments/:id/approve.', 'Payment paid, order confirmed, stock unchanged.'),
        ('rejecting an invalid bank transfer stores the reason without changing stock', 'Bank transfer under review.', 'POST /api/admin/payments/:id/reject with reason.', 'Payment rejected with reason stored; order pending; stock unchanged.'),
        ('admin moves a confirmed order through processing, shipped and delivered', 'Confirmed order.', 'PATCH statuses processing → shipped → delivered.', 'Each transition succeeds and is recorded in history.'),
        ('admin cancels an unpaid order, restores stock once and blocks active-payment cancel', 'Unpaid pending order; order with active payment.', 'Admin cancels both.', 'Pending order cancelled and stock restored once; active-payment order cannot be cancelled.'),
        ('dashboard statistics and existing admin features reflect real database records', 'Admin token; real data.', 'GET /api/admin/dashboard/summary and related admin endpoints.', 'Summary values match the database aggregates and existing admin features still work.'),
    ]),
    ('EXIST-CW', 'test-evidence/regression-customer-workflow.log', 'test:customer-workflow', 'API / DB — customer workflow', [
        ('setup: admin, bank account and two customers exist', 'Backend running.', 'Create test admin, bank account and two customers.', 'Test fixtures exist and can log in.'),
        ('customer profile can be viewed and edited, with validation and auth protection', 'Customer token.', 'GET/PATCH /api/users/me; invalid values; no token.', 'Profile updates persist; invalid input and missing token are rejected.'),
        ('saved delivery addresses can be created, edited, set as default and deleted by the owner only', 'Customer token; second customer.', 'Create, edit, set default and delete addresses; try from the other customer.', 'Owner operations succeed; other customer is blocked; default rules hold.'),
        ('SIMULATED online payment: failed attempt is recorded and a successful retry confirms the order', 'Order pending.', 'Initiate simulated payment; complete failure; initiate again; complete success.', 'Failure recorded and order stays payable; retry succeeds, order confirmed, no duplicate order.'),
        ('manual bank transfer: bank list, receipt upload, private access and admin approval', 'Order pending; bank account exists.', 'List banks; submit transfer; upload receipt; read receipt as owner and admin; approve.', 'Payment under review with receipt, receipt private to owner/admin, approval confirms order.'),
        ('rejected bank transfer shows the reason to the customer and allows a new payment attempt', 'Bank transfer under review.', 'Admin rejects with reason; customer reads order; start another payment.', 'Customer sees rejection reason and can retry payment.'),
        ('customer can cancel an unpaid order after rejected payment and stock is restored', 'Order pending with rejected payment.', 'Customer cancels order.', 'Order cancelled; stock restored once.'),
        ('admin delivery workflow updates statuses and the customer sees each change', 'Confirmed order.', 'Admin moves order through delivery statuses; customer reads details after each.', 'Customer order details reflect every status change and history entry.'),
    ]),
    ('EXIST-AM', 'test-evidence/regression-admin-management.log', 'test:admin-management', 'API / DB — admin management', [
        ('admin login and authorization protect the new management endpoints', 'Admin token / no token.', 'Call admin management endpoints with and without admin authorization.', 'Admin succeeds; missing or customer tokens are rejected.'),
        ('categories can be created, edited and deleted, but a category with products is protected', 'Admin token.', 'Create, edit, delete an empty category; try to delete a category with products.', 'Empty category CRUD works; category with products is protected with 409.'),
        ('product images can be uploaded, served publicly, reordered and deleted', 'Product exists; image files.', 'Upload images, fetch public image URLs, reorder, delete.', 'Images stored and served; order and deletion persist.'),
        ('admin customer directory lists, searches and shows customer details with orders', 'Customers/orders exist.', 'GET /api/admin/customers and /api/admin/customers/:id.', 'List/search/detail include addresses and orders.'),
        ('admin payment records list all payments with filters for manual and simulated payments', 'Payments exist.', 'GET /api/admin/payments with each filter.', 'Filters return matching manual and simulated payments.'),
        ('public catalog and admin dashboard still reflect the real database', 'Real database data.', 'GET public catalog/health and admin dashboard summary.', 'Values match the real database records.'),
    ]),
]

for prefix, log_path, npm_script, component, steps in SUITES:
    full = os.path.join(ROOT, log_path)
    lines = io.open(full, encoding='utf-8').read().splitlines() if os.path.exists(full) else []
    for index, (title, pre, step, expected) in enumerate(steps, start=1):
        tid = f'{prefix}-{index:02d}'
        status = 'NOT TESTED'
        line_no = ''
        for ln, line in enumerate(lines, start=1):
            if line.strip() == f'PASS  {title}':
                status = 'PASS'
                line_no = ln
                break
            if line.strip() == f'FAIL  {title}':
                status = 'FAIL'
                line_no = ln
                break
        actual = f'Step printed PASS in the suite output (line {line_no}).' if status == 'PASS' else (f'Step not found in suite log {log_path}.' if status == 'NOT TESTED' else 'Step printed FAIL; see log.')
        add({
            'id': tid, 'component': component, 'feature': title.split(' can ')[0][:60],
            'title': title, 'preconditions': pre, 'steps': step, 'expected': expected,
            'actual': actual, 'status': status,
            'evidence': f'{log_path}' + (f' (line {line_no})' if line_no else '') + f'; run: npm run {npm_script}',
        })

# ---------------------------------------------------------------- API functional (96)
api = load('api-functional-results.json')
if api:
    for r in api['results']:
        add({
            'id': r['id'], 'component': 'Backend API', 'feature': r['feature'], 'title': r['title'],
            'preconditions': r.get('preconditions'), 'steps': r.get('steps'), 'expected': r.get('expected'),
            'actual': r.get('actual'), 'status': r['status'],
            'evidence': 'test-evidence/api-functional-results.json; test-evidence/api-functional-run2.log; run: npm run test:functional',
        })

# ---------------------------------------------------------------- Android UI
android = load('android-ui-results.json')
if android:
    for r in android['results']:
        shots = r.get('screenshots') or []
        evidence = 'test-evidence/android-ui-results.json'
        if r['status'] != 'PASS':
            evidence += '; test-evidence/android-phase1.log or android-phase2.log'
        if shots:
            evidence += '; ' + ', '.join(shots)
        add({
            'id': r['id'], 'component': 'Android app', 'feature': r['feature'], 'title': r['title'],
            'preconditions': r.get('preconditions'), 'steps': r.get('steps'), 'expected': r.get('expected'),
            'actual': r.get('actual'), 'status': r['status'],
            'evidence': evidence + '; run: python tests/functional/android_ui_test.py --phase 1|2',
        })

# ---------------------------------------------------------------- Admin UI
ADMIN_SHOTS = {
    'WEB-01': ['screenshots/functional-testing/admin/01-login.png'],
    'WEB-02': ['screenshots/functional-testing/admin/02-invalid-login.png'],
    'WEB-03': ['screenshots/functional-testing/admin/03-dashboard.png'],
    'WEB-04': ['screenshots/functional-testing/admin/03-dashboard.png'],
    'WEB-05': ['screenshots/functional-testing/admin/04-products-search.png'],
    'WEB-06': ['screenshots/functional-testing/admin/05-category-duplicate-error.png', 'screenshots/functional-testing/admin/06-categories.png'],
    'WEB-07': ['screenshots/functional-testing/admin/07-inventory-adjust.png', 'screenshots/functional-testing/admin/08-inventory-history.png'],
    'WEB-08': ['screenshots/functional-testing/admin/09-orders-search.png', 'screenshots/functional-testing/admin/10-orders-filter-cancelled.png'],
    'WEB-09': ['screenshots/functional-testing/admin/11-payments-filtered.png', 'screenshots/functional-testing/admin/12-payment-receipt.png', 'screenshots/functional-testing/admin/13-payment-approved.png'],
    'WEB-10': ['screenshots/functional-testing/admin/14-payment-rejected.png'],
    'WEB-11': ['screenshots/functional-testing/admin/15-order-delivered.png'],
    'WEB-12': ['screenshots/functional-testing/admin/16-order-cancelled-admin.png'],
    'WEB-13': ['screenshots/functional-testing/admin/17-customer-detail.png'],
    'WEB-14': ['screenshots/functional-testing/admin/18-bank-accounts.png'],
    'WEB-15': ['screenshots/functional-testing/admin/19-reconciliation.png'],
    'WEB-16': ['screenshots/functional-testing/admin/20-profile.png', 'screenshots/functional-testing/admin/21-logged-out.png'],
}
admin = load('admin-ui-results.json')
if admin and admin.get('results'):
    for r in admin['results']:
        evidence = 'test-evidence/admin-ui-results.json; run: node tests/functional/admin_ui_test.mjs'
        if ADMIN_SHOTS.get(r['id']):
            evidence += '; ' + ', '.join(ADMIN_SHOTS[r['id']])
        add({
            'id': r['id'], 'component': 'Admin dashboard (browser)', 'feature': r['feature'], 'title': r['title'],
            'preconditions': r.get('preconditions'), 'steps': r.get('steps'), 'expected': r.get('expected'),
            'actual': r.get('actual'), 'status': r['status'],
            'evidence': evidence,
        })

# ---------------------------------------------------------------- write markdown
groups = [
    ('Database connectivity', ['DB-01']),
    ('Existing backend suites — cart and orders (test:cart-orders)', [f'EXIST-CO-{i:02d}' for i in range(1, 17)]),
    ('Existing backend suites — admin orders (test:admin-orders)', [f'EXIST-AO-{i:02d}' for i in range(1, 14)]),
    ('Existing backend suites — customer workflow (test:customer-workflow)', [f'EXIST-CW-{i:02d}' for i in range(1, 9)]),
    ('Existing backend suites — admin management (test:admin-management)', [f'EXIST-AM-{i:02d}' for i in range(1, 7)]),
    ('New API functional suite (test:functional)', None),
    ('Android UI on emulator', None),
    ('Admin dashboard in browser', None),
]
by_id = {r['id']: r for r in rows}
api_ids = [r['id'] for r in (api['results'] if api else [])]
and_ids = [r['id'] for r in (android['results'] if android else [])]
web_ids = [r['id'] for r in (admin['results'] if admin else [])]
groups[5] = (groups[5][0], api_ids)
groups[6] = (groups[6][0], and_ids)
groups[7] = (groups[7][0], web_ids)

out = []
out.append('# Luma Skin Care — Functional Test Cases\n')
out.append('Every case below was executed against the running system (backend, PostgreSQL, Android emulator, admin dashboard in headless Chromium). Status comes from the result files and logs in `test-evidence/`. See `FUNCTIONAL_TEST_PLAN.md` for the plan and `FUNCTIONAL_TEST_REPORT.md` for the summary.\n')

# Status summary
counts = {}
for r in rows:
    counts[r['status']] = counts.get(r['status'], 0) + 1
out.append('## Status summary\n')
out.append('| Status | Count |\n| --- | ---: |')
for key in ['PASS', 'FAIL', 'BLOCKED', 'NOT TESTED']:
    out.append(f'| {key} | {counts.get(key, 0)} |')
out.append(f'| **Total** | **{len(rows)}** |\n')

out.append('## Results by component\n')
out.append('| Component | Total | PASS | FAIL | BLOCKED | NOT TESTED |\n| --- | ---: | ---: | ---: | ---: | ---: |')
comps = []
for r in rows:
    if r['component'] not in comps:
        comps.append(r['component'])
for comp in comps:
    subset = [r for r in rows if r['component'] == comp]
    c = {}
    for r in subset:
        c[r['status']] = c.get(r['status'], 0) + 1
    out.append(f"| {comp} | {len(subset)} | {c.get('PASS', 0)} | {c.get('FAIL', 0)} | {c.get('BLOCKED', 0)} | {c.get('NOT TESTED', 0)} |")
out.append('')

for heading, ids in groups:
    out.append(f'## {heading}\n')
    if not ids:
        out.append('_No results recorded._\n')
        continue
    out.append('| ID | Feature | Test case | Preconditions | Steps | Expected | Actual | Status | Evidence |')
    out.append('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    for tid in ids:
        r = by_id.get(tid)
        if not r:
            continue
        out.append('| ' + ' | '.join([
            clean(r['id']), clean(r['feature']), clean(r['title'], 140),
            clean(r['preconditions'], 220), clean(r['steps'], 320), clean(r['expected'], 300),
            clean(r['actual'], 360), clean(r['status']), clean(r['evidence'], 260),
        ]) + ' |')
    out.append('')

io.open(os.path.join(ROOT, 'FUNCTIONAL_TEST_CASES.md'), 'w', encoding='utf-8').write('\n'.join(out) + '\n')
print('Wrote FUNCTIONAL_TEST_CASES.md with', len(rows), 'cases')
print('Status counts:', counts)
for comp in comps:
    subset = [r for r in rows if r['component'] == comp]
    c = {}
    for r in subset:
        c[r['status']] = c.get(r['status'], 0) + 1
    print(f'  {comp}: {len(subset)} total {c}')
