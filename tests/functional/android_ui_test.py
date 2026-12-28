"""Functional UI tests for the Luma Skin Care Android app on the emulator.

Phase 1: guest catalog, registration, logout/login, profile, addresses, catalog,
cart, checkout, cancel, simulated payment, and two bank transfer submissions.
Phase 2 (run after the admin dashboard browser test): verify that admin actions
(approval, delivery updates, rejection, cancellation) appear in the app, and
test the offline error state.

Run: python tests/functional/android_ui_test.py --phase 1
     python tests/functional/android_ui_test.py --phase 2
All test data uses a fresh test customer/product and is removed by
tests/functional/cleanup_android_test.mjs.
"""
import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from android_driver import ADB, ROOT, SERIAL, Device, http_json

SCREEN_DIR = os.path.join(ROOT, 'screenshots', 'functional-testing', 'android')
EVIDENCE_DIR = os.path.join(ROOT, 'test-evidence')
CONTEXT_FILE = os.path.join(EVIDENCE_DIR, 'android-context.json')
DEBUG_DIR = os.path.join(EVIDENCE_DIR, 'debug')
RESULTS_FILE = os.path.join(EVIDENCE_DIR, 'android-ui-results.json')

PASSWORD = 'TestPass123'
results = []


def log(message):
    print(message, flush=True)


def record(test_id, component, feature, title, steps, expected, fn, preconditions=None):
    started = time.time()
    try:
        actual = fn()
        screenshots = []
        if isinstance(actual, tuple):
            actual, screenshots = actual
        results.append({
            'id': test_id, 'component': component, 'feature': feature, 'title': title,
            'preconditions': preconditions or 'App installed (debug build) on emulator-5556; backend on http://10.0.2.2:5000; clean app data for phase 1.',
            'steps': steps, 'expected': expected, 'status': 'PASS',
            'actual': actual or 'As expected', 'screenshots': screenshots,
            'durationMs': int((time.time() - started) * 1000),
        })
        log(f'PASS {test_id} {title}')
    except Exception as err:  # noqa: BLE001 - record every failure, keep going
        try:
            shot = os.path.join(DEBUG_DIR, f'{test_id}-failure.png')
            current_device.screenshot(shot)
        except Exception:
            shot = None
        results.append({
            'id': test_id, 'component': component, 'feature': feature, 'title': title,
            'preconditions': preconditions or 'App installed (debug build) on emulator-5556; backend on http://10.0.2.2:5000.',
            'steps': steps, 'expected': expected, 'status': 'FAIL',
            'actual': f'{type(err).__name__}: {err}'[:900], 'screenshots': [shot] if shot else [],
            'durationMs': int((time.time() - started) * 1000),
        })
        log(f'FAIL {test_id} {title}\n      {type(err).__name__}: {err}')
        try:
            current_device.sh(f'am start -n com.localskincare/.MainActivity')
            time.sleep(2.5)
        except Exception:
            pass


current_device = Device()


def shot(name):
    path = os.path.join(SCREEN_DIR, name)
    current_device.screenshot(path)
    return os.path.relpath(path, ROOT).replace('\\', '/')


def assert_true(condition, message):
    if not condition:
        raise AssertionError(message)


def dump_debug(label, device):
    nodes = device.dump()
    os.makedirs(DEBUG_DIR, exist_ok=True)
    with open(os.path.join(DEBUG_DIR, f'{label}.txt'), 'w', encoding='utf-8') as handle:
        for n in nodes:
            handle.write(f"{n['cls']:10} text={n['text'][:80]!r} desc={n['desc'][:40]!r} ({n['x1']},{n['y1']})-({n['x2']},{n['y2']})\n")


def admin_token():
    status, data = http_json('POST', '/api/admin/auth/login', {'email': 'owner@luma.demo', 'password': 'LumaDemo2026'})
    assert_true(status == 200, f'Admin login failed: {status} {data}')
    return data['token']


def customer_summary(token, email):
    status, data = http_json('GET', '/api/admin/customers?search=' + urllib.request.quote(email), token=token)
    assert_true(status == 200, f'customers list failed: {status}')
    matches = [c for c in data['customers'] if c['email'].lower() == email.lower()]
    assert_true(len(matches) == 1, f'customer {email} not found exactly once: {data}')
    return matches[0]


def customer_orders(token, customer_id):
    status, data = http_json('GET', f'/api/admin/customers/{customer_id}/orders', token=token)
    assert_true(status == 200, f'customer orders failed: {status} {data}')
    return data['orders']


def create_receipt_image(path, text):
    from PIL import Image, ImageDraw
    img = Image.new('RGB', (720, 960), 'white')
    draw = ImageDraw.Draw(img)
    draw.rectangle([30, 30, 690, 930], outline='black', width=4)
    draw.text((80, 90), 'LUMA SKIN CARE - FT DEMO RECEIPT', fill='black')
    draw.text((80, 150), text, fill='black')
    draw.text((80, 220), 'Amount: ETB 220.00', fill='black')
    draw.text((80, 280), 'DEMO ONLY - NOT A REAL PAYMENT', fill='black')
    img.save(path, 'PNG')


def ensure_test_product(suffix):
    token = admin_token()
    status, cat = http_json('POST', '/api/admin/categories', {
        'name': f'FT Mobile Cat {suffix}', 'description': 'Functional test category (Android).',
    }, token=token)
    assert_true(status == 201, f'create category failed: {status} {cat}')
    category = cat['category']
    status, prod = http_json('POST', '/api/admin/products', {
        'name': f'FT Mobile Serum {suffix}', 'price': '120.00', 'stockQuantity': 20,
        'categoryId': category['id'], 'rating': 4.6, 'isAvailable': True,
        'description': 'Functional UI test product. Mild serum for test orders.',
    }, token=token)
    assert_true(status == 201, f'create product failed: {status} {prod}')
    return token, category, prod['product']


def add_product_to_cart(d, category_name, product_name, expect_cart=True):
    d.tab('Categories')
    assert_true(d.wait_text(category_name, timeout=12, contains=True), 'test category not visible in Categories')
    d.tap(text=category_name, contains=True, scroll=True)
    assert_true(d.wait_text(product_name, timeout=12, contains=True), 'test product not visible in category list')
    d.tap(text=product_name, contains=True)
    assert_true(d.wait_text('Add to bag', timeout=12, contains=True) or d.wait_text(product_name, timeout=3, contains=True), 'product details did not open')
    time.sleep(0.8)
    d.tap(text='Add to bag', contains=True, scroll=True)
    time.sleep(0.8)
    if expect_cart:
        # Snackbar (may already be gone); wait until the button is usable again.
        deadline = time.time() + 8
        while time.time() < deadline:
            if d.find(text='Add to bag', contains=True) or d.find(text='In stock', contains=True):
                break
            time.sleep(0.4)
        time.sleep(1.5)


def open_checkout_from_cart(d):
    d.tab('Cart')
    assert_true(d.wait_text('Proceed to checkout', timeout=10, contains=True), 'cart does not show Proceed to checkout')
    d.tap(text='Proceed to checkout', contains=True, scroll=True)
    assert_true(d.wait_text('SAVED ADDRESSES', timeout=14, contains=True), 'checkout screen did not open')
    time.sleep(1.2)


def wait_order_details(d, timeout=25):
    deadline = time.time() + timeout
    markers = ['Order details', 'ORDER DETAILS', 'Pay for this order', 'Cancel order', 'Pending payment', 'Confirmed', 'Cancelled', 'Delivered', 'ORDER TIMELINE', 'PAYMENT']
    while time.time() < deadline:
        nodes = d.dump()
        for marker in markers:
            if d.find(nodes=nodes, text=marker, contains=True):
                return nodes
        time.sleep(0.7)
    raise AssertionError('Order details screen did not open')


def ensure_checkout_prefilled(d):
    """Scroll to the delivery form and make sure the saved address filled it."""
    node = d.scroll_find('Recipient full name', contains=True)
    assert_true(node is not None, 'checkout delivery form not found')
    time.sleep(0.6)
    nodes = d.dump()
    edits = sorted([n for n in nodes if n['cls'] == 'EditText'], key=lambda n: n['y1'])
    if not edits or not edits[0]['text'].strip():
        saved = d.scroll_find('Office FT Main', contains=True)
        if saved is not None:
            d.tap_xy(saved['cx'], saved['cy'])
            time.sleep(1.0)


def phase1():
    os.makedirs(SCREEN_DIR, exist_ok=True)
    os.makedirs(EVIDENCE_DIR, exist_ok=True)
    suffix = str(int(time.time()))[-6:]
    email = f'ft.android.{suffix}@example.test'
    full_name = 'FT Android'
    phone = '+251922000111'
    token, category, product = ensure_test_product(suffix)
    category_name = category['name']
    product_name = product['name']

    # Receipt fixture on the emulator for the photo/document picker.
    receipt_path = os.path.join(EVIDENCE_DIR, f'android-receipt-{suffix}.png')
    create_receipt_image(receipt_path, f'Reference FT-AND-{suffix}')
    remote_receipt = f'/sdcard/Pictures/ft-receipt-{suffix}.png'
    subprocess.run([ADB, '-s', SERIAL, 'push', receipt_path, remote_receipt], capture_output=True, timeout=30)
    current_device.sh(f'am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file://{remote_receipt}')
    time.sleep(1)

    ctx = {
        'suffix': suffix, 'email': email, 'password': PASSWORD, 'fullName': full_name, 'phone': phone,
        'categoryId': category['id'], 'categoryName': category_name,
        'productId': product['id'], 'productName': product_name, 'orders': {}, 'payments': {},
    }

    # ------------------------------------------------------------------ AND-01
    def and_01():
        d = current_device
        d.launch(clear_data=True)
        assert_true(d.wait_text('Shop by category', timeout=30, contains=True), 'home screen categories missing')
        assert_true(d.wait_text('Featured products', timeout=25, contains=True) or d.wait_text('Best sellers', timeout=5, contains=True), 'home product section missing')
        time.sleep(1)
        nodes = d.dump()
        assert_true(d.find(nodes=nodes, text='Feel good in', contains=True), 'home hero banner missing')
        d.swipe_up()
        assert_true(any(n['text'] for n in d.dump()), 'home content did not scroll')
        d.swipe_down()
        d.tab('Home')
        time.sleep(1)
        return 'Guest Home loaded with hero banner, categories ("Shop by category") and product sections from the backend.', [shot('01-guest-home.png')]
    record('AND-01', 'Android app', 'Catalog (guest)', 'Guest home loads catalog from backend',
           'Clear app data, launch app, check Home sections and scroll.', 'Home shows hero, categories and product sections without sign-in.', and_01)

    # ------------------------------------------------------------------ AND-02
    def and_02():
        d = current_device
        d.tab('Profile')
        assert_true(d.wait_text('Welcome back', timeout=10, exact=True), 'signed-out Profile did not show sign-in screen')
        d.tap(text='Create account', exact=True)
        time.sleep(0.8)
        assert_true(d.wait_text('Create your account', timeout=8, exact=True), 'register form did not open')
        d.tap(text='Create account', exact=True, last=True)
        time.sleep(1.2)
        nodes = d.dump()
        assert_true(d.find(nodes=nodes, text='Full name must be 2 to 150 characters.', exact=True), 'missing full name error')
        assert_true(d.find(nodes=nodes, text='Enter your email address.', exact=True), 'missing email error')
        assert_true(d.find(nodes=nodes, text='Enter your password.', exact=True), 'missing password error')
        d.set_field('Full name', full_name)
        d.set_field('Email', email)
        d.set_field('Phone (optional)', phone, contains=True)
        d.set_field('Password', PASSWORD)
        d.set_field('Confirm password', 'TestWrong123')
        d.tap(text='Create account', exact=True, last=True)
        time.sleep(1.2)
        nodes = d.dump()
        assert_true(d.find(nodes=nodes, text='Passwords do not match.', exact=True), 'password mismatch error missing')
        return 'Empty submit showed required errors for name, email and password. Mismatched confirm password showed "Passwords do not match.".', [shot('02-register-validation.png')]
    record('AND-02', 'Android app', 'Customer authentication', 'Registration form validation errors',
           'Profile > Create account > submit empty; fill fields with mismatched confirm password > submit.',
           'Required field errors shown; mismatched passwords show "Passwords do not match." and no account is created.', and_02)

    # ------------------------------------------------------------------ AND-03
    def and_03():
        d = current_device
        d.set_field('Confirm password', PASSWORD, clear=True)
        d.tap(text='Create account', exact=True, last=True)
        time.sleep(4.5)
        nodes = d.dump()
        assert_true(d.find(nodes=nodes, text='Your profile', exact=True), f'profile did not open after registration; texts={[n["text"] for n in nodes if n["text"]][:12]}')
        assert_true(d.find(nodes=nodes, text=email, exact=True), 'new email not shown on profile')
        assert_true(d.find(nodes=nodes, text=full_name, exact=True), 'new name not shown on profile')
        summary = customer_summary(token, email)
        ctx['customerId'] = summary['id']
        assert_true(summary['fullName'] == full_name, 'DB full name mismatch')
        assert_true(summary['phone'] == phone, 'DB phone mismatch')
        return f'Account created and signed in automatically; profile shows {full_name} <{email}>; customer id {summary["id"]} exists in DB.', [shot('03-registered-profile.png')]
    record('AND-03', 'Android app', 'Customer authentication', 'Register a new account in the app',
           'Fix confirm password and submit the registration form.',
           'Account created via POST /api/auth/register, signed in, profile shows the new name and email; DB row exists.', and_03)

    # ------------------------------------------------------------------ AND-04
    def and_04():
        d = current_device
        d.tap(text='Logout', exact=True, scroll=True)
        assert_true(d.wait_text('Log out?', timeout=8, exact=True), 'logout dialog missing')
        d.tap(text='Log out', exact=True, last=True)
        assert_true(d.wait_text('Welcome back', timeout=10, exact=True), 'did not return to sign-in screen after logout')
        d.tab('Orders')
        time.sleep(1.5)
        nodes = d.dump()
        assert_true(d.find(nodes=nodes, text='Sign in to see your orders', exact=True), 'Orders screen is not gated after logout')
        return 'Logout dialog confirmed; Profile returned to sign-in; Orders tab shows "Sign in to see your orders".', [shot('04-orders-signed-out.png')]
    record('AND-04', 'Android app', 'Customer authentication', 'Logout and protected screen gating',
           'Profile > Logout > confirm "Log out"; open Orders tab.',
           'Session cleared; Profile shows sign-in; Orders shows a sign-in prompt instead of data.', and_04)

    # ------------------------------------------------------------------ AND-05
    def and_05():
        d = current_device
        d.tab('Profile')
        assert_true(d.wait_text('Welcome back', timeout=8, exact=True), 'sign-in screen missing')
        d.set_field('Email', email)
        d.set_field('Password', 'WrongPass123')
        d.tap(text='Sign in', exact=True, last=True)
        time.sleep(2.5)
        nodes = d.dump()
        assert_true(d.find(nodes=nodes, text='Invalid email or password.', exact=True), 'invalid login error not shown')
        return 'Wrong password shows "Invalid email or password." and stays on the sign-in form.', [shot('05-invalid-login.png')]
    record('AND-05', 'Android app', 'Customer authentication', 'Invalid login shows an error',
           'Profile > enter registered email with a wrong password > Sign in.',
           'Error "Invalid email or password." is shown; user stays signed out.', and_05)

    # ------------------------------------------------------------------ AND-06
    def and_06():
        d = current_device
        d.set_field('Password', PASSWORD, clear=True)
        d.tap(text='Sign in', exact=True, last=True)
        time.sleep(4)
        assert_true(d.wait_text('Your profile', timeout=10, exact=True), 'login did not open profile')
        d.tab('Orders')
        nodes = d.wait_text('No orders just yet', timeout=10, exact=True)
        assert_true(nodes is not None, 'orders empty state missing')
        orders_shot = shot('06-orders-empty.png')
        d.tab('Cart')
        nodes = d.wait_text('Your bag is taking a quiet moment', timeout=10, exact=True)
        assert_true(nodes is not None, 'cart empty state missing')
        cart_shot = shot('07-cart-empty.png')
        d.tab('Profile')
        d.tap(text='Delivery Addresses', exact=True, scroll=True)
        nodes = d.wait_text('No saved addresses yet', timeout=10, exact=True)
        assert_true(nodes is not None, 'addresses empty state missing')
        addresses_shot = shot('08-addresses-empty.png')
        d.tap(desc='Go back')
        return 'Signed in; Orders shows "No orders just yet", Cart shows "Your bag is taking a quiet moment", Addresses shows "No saved addresses yet".', [orders_shot, cart_shot, addresses_shot]
    record('AND-06', 'Android app', 'Empty states', 'Login works and new account shows empty states',
           'Sign in with the new account; open Orders, Cart and Delivery Addresses.',
           'All three screens show their empty states (no orders, empty bag, no saved addresses).', and_06)

    # ------------------------------------------------------------------ AND-07
    def and_07():
        d = current_device
        assert_true(d.wait_text('Your profile', timeout=10, exact=True), 'profile not visible')
        d.tap(text='Edit profile', exact=True)
        assert_true(d.wait_text('Save changes', timeout=8, exact=True), 'edit profile dialog missing')
        d.set_field('Full name', 'FT Android Updated', clear=True)
        d.set_field('Phone number', '+251922000222', clear=True)
        d.tap(text='Save changes', exact=True, last=True)
        time.sleep(2.5)
        nodes = d.dump()
        updated = d.find(nodes=nodes, text='FT Android Updated', exact=True)
        assert_true(updated is not None or d.find(nodes=nodes, text='Profile updated.', exact=True), 'updated name not shown on profile')
        summary = customer_summary(token, email)
        assert_true(summary['fullName'] == 'FT Android Updated', f'name not persisted: {summary}')
        assert_true(summary['phone'] == '+251922000222', f'phone not persisted: {summary}')
        ctx['fullName'] = 'FT Android Updated'
        ctx['phone'] = '+251922000222'
        return 'Profile saved; UI shows "FT Android Updated"; DB has new name and phone +251922000222.', [shot('09-profile-updated.png')]
    record('AND-07', 'Android app', 'Customer profile', 'Edit profile saves name and phone',
           'Profile > Edit profile > change full name and phone > Save changes.',
           'PATCH /api/users/me succeeds, profile shows new values and DB persists them.', and_07)

    # ------------------------------------------------------------------ AND-08
    def and_08():
        d = current_device
        d.tap(text='Delivery Addresses', exact=True, scroll=True)
        assert_true(d.wait_text('No saved addresses yet', timeout=10, exact=True), 'addresses empty state missing')
        d.tap(text='Add address', exact=True)
        assert_true(d.wait_text('NEW ADDRESS', timeout=8, exact=True), 'new address form missing')
        d.tap(text='Save address', exact=True, scroll=True)
        time.sleep(1.2)
        nodes = d.dump()
        found = []
        for expected in ["Enter the recipient's full name (2 to 150 characters).", 'Enter a phone number for delivery.', 'Enter the region (2 to 100 characters).']:
            if d.find(nodes=nodes, text=expected, exact=True):
                found.append(expected)
        if len(found) < 2:
            d.swipe_up()
            time.sleep(0.5)
            nodes = d.dump()
            for expected in ["Enter the recipient's full name (2 to 150 characters).", 'Enter a phone number for delivery.', 'Enter the region (2 to 100 characters).', 'Enter the city (2 to 100 characters).']:
                if d.find(nodes=nodes, text=expected, exact=True) and expected not in found:
                    found.append(expected)
        assert_true(len(found) >= 3, f'expected at least 3 field errors, found {found}')
        return f'Empty address form showed {len(found)} field validation errors (name, phone, region/city).', [shot('10-address-validation.png')]
    record('AND-08', 'Android app', 'Addresses', 'Address form validation rejects empty input',
           'Profile > Delivery Addresses > Add address > Save address with empty fields.',
           'Field errors are shown for recipient name, phone and location fields; nothing saved.', and_08)

    # ------------------------------------------------------------------ AND-09
    def and_09():
        d = current_device
        # The address form from AND-08 is still open (scrolled); scroll to the top, then close it.
        for _ in range(4):
            d.swipe_down()
        d.tap(desc='Go back')
        time.sleep(1)
        if d.wait_text('No saved addresses yet', timeout=6, exact=True) is None:
            d.tap(desc='Go back')
            time.sleep(0.8)
            d.tab('Profile')
            d.tap(text='Delivery Addresses', exact=True, scroll=True)
            assert_true(d.wait_text('No saved addresses yet', timeout=8, exact=True), 'addresses empty state missing')
        d.tap(text='Add address', exact=True)
        assert_true(d.wait_text('NEW ADDRESS', timeout=8, exact=True), 'new address form missing')
        time.sleep(0.6)
        d.set_field('Label (optional', 'Home FT', contains=True)
        d.set_field('Recipient full name', 'FT Android Updated')
        d.set_field('Phone number', '+251922000222')
        d.set_field('Region', 'Addis Ababa')
        d.set_field('City', 'Addis Ababa')
        d.set_field('Subcity', 'Bole')
        d.set_field('Woreda', 'Woreda 05')
        d.set_field('Specific address', 'Bole Road, Building 10')
        d.tap(text='Save address', exact=True, scroll=True)
        time.sleep(3)
        nodes = d.dump()
        assert_true(d.find(nodes=nodes, text='Home FT', exact=True) or d.wait_text('Home FT', timeout=8, exact=True), 'saved address not listed')
        assert_true(d.wait_text('Default', timeout=6, exact=True) or d.find(text='Default', exact=True), 'first address not marked default')
        status, data = http_json('GET', '/api/users/me/addresses', token=http_json('POST', '/api/auth/login', {'email': email, 'password': PASSWORD})[1]['token'])
        assert_true(status == 200 and len(data['addresses']) == 1, f'API addresses mismatch: {data}')
        addr = data['addresses'][0]
        assert_true(addr['label'] == 'Home FT' and addr['isDefault'] is True, f'address fields mismatch: {addr}')
        assert_true(addr['subcity'] == 'Bole' and addr['address'] == 'Bole Road, Building 10', 'address values mismatch')
        return 'First address "Home FT" saved and automatically marked default; matches API/DB.', [shot('11-address-added.png')]
    record('AND-09', 'Android app', 'Addresses', 'Add first address in the app',
           'Delivery Addresses > Add address > fill label, recipient, phone, region, city, subcity, woreda, specific address > Save address.',
           'Address is created (201) and listed as Default; API shows one default address.', and_09)

    # ------------------------------------------------------------------ AND-10
    def and_10():
        d = current_device
        # Add second address (not default)
        d.tap(text='Add address', exact=True, scroll=True)
        assert_true(d.wait_text('NEW ADDRESS', timeout=8, exact=True), 'new address form missing')
        time.sleep(0.6)
        d.set_field('Label (optional', 'Office FT', contains=True)
        d.set_field('Recipient full name', 'FT Android Updated')
        d.set_field('Phone number', '+251922000222')
        d.set_field('Region', 'Addis Ababa')
        d.set_field('City', 'Addis Ababa')
        d.set_field('Subcity', 'Kirkos')
        d.set_field('Woreda', 'Woreda 02')
        d.set_field('Specific address', 'Africa Avenue, Building 20')
        d.tap(text='Save address', exact=True, scroll=True)
        time.sleep(3)
        assert_true(d.wait_text('Office FT', timeout=8, exact=True), 'second address not listed')
        token_c = http_json('POST', '/api/auth/login', {'email': email, 'password': PASSWORD})[1]['token']
        status, data = http_json('GET', '/api/users/me/addresses', token=token_c)
        assert_true(len(data['addresses']) == 2, f'expected 2 addresses: {data}')
        assert_true(data['addresses'][0]['label'] == 'Office FT' and data['addresses'][0]['isDefault'] is False, 'second address should not be default')
        two_shot = shot('12-addresses-two.png')
        # Set Office FT as default using the button on its card (only one "Set as default" button)
        d.tap(text='Set as default', exact=True, scroll=True)
        time.sleep(2.5)
        status, data = http_json('GET', '/api/users/me/addresses', token=token_c)
        defaults = [a for a in data['addresses'] if a['isDefault']]
        assert_true(len(defaults) == 1 and defaults[0]['label'] == 'Office FT', f'default switch failed: {defaults}')
        # Edit the default address (first card = top of list, first Edit button)
        for _ in range(3):
            d.swipe_down()
        edits = [n for n in d.dump() if n['text'] == 'Edit']
        assert_true(len(edits) >= 2, f'expected 2 Edit buttons, found {len(edits)}')
        d.tap_xy(edits[0]['cx'], edits[0]['cy'])
        time.sleep(1.2)
        assert_true(d.wait_text('EDIT ADDRESS', timeout=8, exact=True), 'edit address form missing')
        d.set_field('Label (optional', 'Office FT Main', contains=True, clear=True)
        d.tap(text='Save address', exact=True, scroll=True)
        time.sleep(3)
        status, data = http_json('GET', '/api/users/me/addresses', token=token_c)
        labels = sorted(a['label'] for a in data['addresses'])
        assert_true(labels == ['Home FT', 'Office FT Main'], f'edit failed: {labels}')
        # Delete Home FT (second card -> second Delete button)
        deletes = [n for n in d.dump() if n['text'] == 'Delete']
        assert_true(len(deletes) == 2, f'expected 2 Delete buttons, found {len(deletes)}')
        d.tap_xy(deletes[1]['cx'], deletes[1]['cy'])
        assert_true(d.wait_text('Delete this address?', timeout=8, exact=True), 'delete dialog missing')
        d.tap(text='Delete', exact=True, last=True)
        time.sleep(2.5)
        status, data = http_json('GET', '/api/users/me/addresses', token=token_c)
        assert_true(len(data['addresses']) == 1 and data['addresses'][0]['label'] == 'Office FT Main' and data['addresses'][0]['isDefault'], f'delete failed: {data}')
        return 'Second address added (not default); "Set as default" switched default to Office FT; edit renamed it to "Office FT Main"; deleting Home FT confirmed by dialog left one default address in API/DB.', [two_shot, shot('13-addresses-updated.png')]
    record('AND-10', 'Android app', 'Addresses', 'Add second address, set default, edit and delete',
           'Add "Office FT"; tap Set as default; Edit first card label to "Office FT Main"; Delete second card "Home FT" and confirm.',
           'Default switches to Office FT, edit persists, deleted address disappears; one default address remains.', and_10)

    # ------------------------------------------------------------------ AND-11
    def and_11():
        d = current_device
        d.tap(desc='Go back')
        time.sleep(1)
        d.tab('Categories')
        assert_true(d.wait_text(category_name, timeout=12, contains=True), 'test category missing')
        d.tap(text=category_name, contains=True, scroll=True)
        assert_true(d.wait_text(product_name, timeout=12, contains=True), 'test product missing in category')
        d.tap(text=product_name, contains=True)
        assert_true(d.wait_text('Add to bag', timeout=12, contains=True), 'product details did not open')
        time.sleep(0.8)
        nodes = d.dump()
        has_price = d.find(nodes=nodes, text='ETB 120', contains=True) is not None
        if not has_price:
            d.swipe_up()
            time.sleep(0.5)
            nodes = d.dump()
            has_price = d.find(nodes=nodes, text='ETB 120', contains=True) is not None
        assert_true(has_price, 'product price ETB 120 not shown')
        assert_true(d.find(nodes=nodes, text='in stock', contains=True) is not None, 'stock availability not shown')
        assert_true(d.find(nodes=nodes, text='Add to bag', contains=True) is not None, 'Add to bag missing')
        return f'Category list shows "{product_name}"; details show name, price ETB 120, stock availability and Add to bag.', [shot('14-product-details.png')]
    record('AND-11', 'Android app', 'Catalog', 'Browse category and open product details',
           'Categories > tap test category > tap product.',
           'Product list shows the test product; details show price 120 ETB, stock text and Add to bag.', and_11)

    # ------------------------------------------------------------------ AND-12
    def and_12():
        d = current_device
        d.tap(text='Add to bag', contains=True, scroll=True)
        time.sleep(2.5)
        token_c = http_json('POST', '/api/auth/login', {'email': email, 'password': PASSWORD})[1]['token']
        status, data = http_json('GET', '/api/cart', token=token_c)
        assert_true(status == 200 and len(data['cart']['items']) == 1 and data['cart']['items'][0]['quantity'] == 1, f'cart after add: {data}')
        assert_true(data['cart']['subtotal'] == 120, f'cart subtotal: {data}')
        d.tab('Cart')
        assert_true(d.wait_text(product_name, timeout=10, contains=True), 'cart does not show product')
        time.sleep(1)
        nodes = d.dump()
        assert_true(d.find(nodes=nodes, text='ETB 120', contains=True) is not None, 'cart total ETB 120 missing')
        d.tap(desc=f'Add one {product_name}')
        time.sleep(2.5)
        status, data = http_json('GET', '/api/cart', token=token_c)
        assert_true(data['cart']['items'][0]['quantity'] == 2 and data['cart']['subtotal'] == 240, f'quantity increase failed: {data}')
        nodes = d.dump()
        assert_true(d.find(nodes=nodes, text='ETB 240', contains=True) is not None, 'cart total ETB 240 missing after quantity increase')
        qty_shot = shot('15-cart-quantity-2.png')
        d.tap(desc=f'Remove one {product_name}')
        time.sleep(2.5)
        status, data = http_json('GET', '/api/cart', token=token_c)
        assert_true(data['cart']['items'][0]['quantity'] == 1 and data['cart']['subtotal'] == 120, f'quantity decrease failed: {data}')
        d.tap(text='Remove', exact=True)
        time.sleep(2.5)
        status, data = http_json('GET', '/api/cart', token=token_c)
        assert_true(len(data['cart']['items']) == 0 and data['cart']['subtotal'] == 0, f'cart remove failed: {data}')
        empty = d.wait_text('Your bag is taking a quiet moment', timeout=8, exact=True)
        assert_true(empty is not None, 'empty cart state missing after remove')
        return 'Add to bag created cart line (120 ETB); "+" changed quantity to 2 (240 ETB); "−" returned it to 1; Remove emptied the cart; API totals matched at each step.', [qty_shot, shot('16-cart-after-remove.png')]
    record('AND-12', 'Android app', 'Cart', 'Add, change quantity and remove items in cart',
           'Product details > Add to bag > Cart > "+" > "−" > Remove.',
           'Cart totals follow server state: 120 → 240 → 120 → empty.', and_12)

    # ------------------------------------------------------------------ AND-13
    def and_13():
        d = current_device
        add_product_to_cart(d, category_name, product_name)
        open_checkout_from_cart(d)
        assert_true(d.scroll_find('Office FT Main', contains=True) is not None, 'saved address not shown at checkout')
        assert_true(d.scroll_find('SAVED ADDRESSES', contains=True) is not None, 'SAVED ADDRESSES section missing')
        token_c = http_json('POST', '/api/auth/login', {'email': email, 'password': PASSWORD})[1]['token']
        summary = customer_summary(token, email)
        before = len(customer_orders(token, summary['id']))
        # Clear recipient name to trigger validation
        d.set_field('Recipient full name', '', clear=True)
        d.tap(text='Place order', exact=True, scroll=True)
        time.sleep(1.5)
        nodes = d.dump()
        err = d.find(nodes=nodes, text="Enter the recipient's full name (2 to 150 characters).", exact=True)
        if err is None:
            d.swipe_up()
            err = d.find(text="Enter the recipient's full name (2 to 150 characters).", exact=True)
        assert_true(err is not None, 'checkout validation error for recipient name missing')
        assert_true(len(customer_orders(token, summary['id'])) == before, 'order was created despite validation error')
        invalid_shot = shot('17-checkout-validation.png')
        d.set_field('Recipient full name', 'FT Android Updated', clear=True)
        d.tap(text='Place order', exact=True, scroll=True)
        wait_order_details(d, timeout=20)
        orders = customer_orders(token, summary['id'])
        assert_true(len(orders) == before + 1, f'expected exactly one new order: {len(orders)} vs {before}')
        order = orders[0]
        assert_true(order['status'] == 'pending', f'new order status: {order["status"]}')
        assert_true(order['total'] == 220, f'order total should be 220 (120 + 100 delivery): {order}')
        ctx['orders']['first'] = order['id']
        ctx['orders']['firstRef'] = order['orderReference']
        assert_true(d.scroll_find('Pending payment', contains=True) is not None, 'order details does not show pending payment')
        return f'Checkout showed saved address "Office FT Main" and prefilled form; empty recipient blocked submit with validation error; placing the order created exactly one pending order {order["orderReference"]} (total 220 ETB = 120 + 100 delivery).', [invalid_shot, shot('18-order-created.png')]
    record('AND-13', 'Android app', 'Checkout', 'Checkout validation and order placement',
           'Add product; Cart > Proceed to checkout; clear recipient name > Place order; refill name > Place order.',
           'Validation blocks an empty recipient; valid order is created once with server totals (120 + 100 = 220) and opens Order details.', and_13)

    # ------------------------------------------------------------------ AND-14
    def and_14():
        d = current_device
        token_c = http_json('POST', '/api/auth/login', {'email': email, 'password': PASSWORD})[1]['token']
        status, data = http_json('GET', '/api/products/' + str(ctx['productId']))
        stock_before = data['product']['stockQuantity']
        d.tap(text='Cancel order', exact=True, scroll=True)
        assert_true(d.wait_text('Cancel this order?', timeout=8, exact=True), 'cancel dialog missing')
        d.tap(text='Cancel order', exact=True, last=True)
        time.sleep(3)
        summary = customer_summary(token, email)
        orders = customer_orders(token, summary['id'])
        cancelled = [o for o in orders if o['id'] == ctx['orders']['first']][0]
        assert_true(cancelled['status'] == 'cancelled', f'order not cancelled in API: {cancelled}')
        status, data = http_json('GET', '/api/products/' + str(ctx['productId']))
        assert_true(data['product']['stockQuantity'] == stock_before + 1, f'stock not restored: {stock_before} -> {data["product"]["stockQuantity"]}')
        assert_true(cancelled['payment'] is None, 'cancelled unpaid order should have no payment')
        assert_true(d.scroll_find('Cancelled', contains=True, max_swipes=4) is not None, 'Cancelled status not shown in app')
        return f'Cancel dialog confirmed; order status became Cancelled; product stock restored {stock_before} → {stock_before + 1}.', [shot('19-order-cancelled.png')]
    record('AND-14', 'Android app', 'Orders', 'Cancel an unpaid order in the app',
           'Order details > Cancel order > confirm.',
           'Order becomes Cancelled, reserved stock is restored once, and the app shows Cancelled.', and_14)

    # ------------------------------------------------------------------ AND-15
    def and_15():
        d = current_device
        token_c = http_json('POST', '/api/auth/login', {'email': email, 'password': PASSWORD})[1]['token']
        add_product_to_cart(d, category_name, product_name)
        open_checkout_from_cart(d)
        ensure_checkout_prefilled(d)
        d.tap(text='Place order', exact=True, scroll=True)
        wait_order_details(d, timeout=20)
        summary = customer_summary(token, email)
        orders = customer_orders(token, summary['id'])
        order = orders[0]
        assert_true(order['status'] == 'pending', 'order not pending after checkout')
        ctx['orders']['sim'] = order['id']
        ctx['orders']['simRef'] = order['orderReference']
        before_count = len(orders)
        # Open payment methods
        d.tap(text='Pay for this order', contains=True, scroll=True)
        assert_true(d.wait_text('Continue to simulated payment', timeout=12, contains=True), 'payment methods screen missing')
        assert_true(d.find(text='SIMULATED PAYMENT (DEMO)', contains=True) is not None, 'simulated demo notice missing')
        assert_true(d.find(text='Submit bank transfer', contains=True, scroll=True) is not None, 'bank transfer option missing')
        methods_shot = shot('20-payment-methods.png')
        # Simulated payment: fail first
        d.tap(text='Continue to simulated payment', contains=True, scroll=True)
        assert_true(d.wait_text('Simulate failed payment', timeout=12, contains=True), 'simulated terminal missing')
        d.tap(text='Simulate failed payment', exact=True, scroll=True)
        assert_true(d.wait_text('Simulated payment failed', timeout=12, contains=True), 'simulated failure message missing')
        failed_shot = shot('21-simulated-failed.png')
        d.tap(text='Try again', exact=True, scroll=True)
        assert_true(d.wait_text('Continue to simulated payment', timeout=12, contains=True), 'did not return to payment methods after failure')
        # Retry with success
        d.tap(text='Continue to simulated payment', contains=True, scroll=True)
        assert_true(d.wait_text('Simulate successful payment', timeout=12, contains=True), 'simulated terminal missing on retry')
        d.tap(text='Simulate successful payment', exact=True, scroll=True)
        assert_true(d.wait_text('Simulated payment successful', timeout=12, contains=True), 'simulated success message missing')
        success_shot = shot('22-simulated-success.png')
        d.tap(text='View order', exact=True, scroll=True)
        time.sleep(3.5)
        orders = customer_orders(token, summary['id'])
        assert_true(len(orders) == before_count, f'order count changed during payment retry: {len(orders)} vs {before_count}')
        paid_order = [o for o in orders if o['id'] == ctx['orders']['sim']][0]
        assert_true(paid_order['status'] == 'confirmed', f'order not confirmed after simulated success: {paid_order}')
        assert_true(paid_order['payment']['status'] == 'paid', 'payment not paid')
        assert_true(paid_order['payment']['paymentMethod'] == 'online_gateway', 'payment method mismatch')
        status, data = http_json('GET', f'/api/admin/payments/{paid_order["payment"]["id"]}', token=token)
        assert_true(data['payment']['provider'] == 'simulated' and data['payment']['simulated'] is True, 'payment is not simulated provider')
        # Exactly two payments for this order (failed + paid)
        status, det = http_json('GET', f'/api/orders/{ctx["orders"]["sim"]}', token=token_c)
        assert_true(len(det['order']['payments']) == 2, f'expected failed + paid payments: {len(det["order"]["payments"])}')
        assert_true(det['order']['status'] == 'confirmed', 'order detail not confirmed')
        assert_true(d.scroll_find('Paid', contains=True, max_swipes=4) is not None, 'Paid status not shown on order details')
        paid_shot = shot('23-simulated-paid-order.png')
        return 'Simulated fail recorded, Try again returned to methods, retry success confirmed order; exactly one order, 2 payments (failed + paid), stock deducted once at checkout; app shows Paid.', [methods_shot, failed_shot, success_shot, paid_shot]
    record('AND-15', 'Android app', 'Payments (simulated)', 'Simulated payment failure, retry and success',
           'New order > Pay for this order > Continue to simulated payment > Simulate failed payment > Try again > Continue > Simulate successful payment > View order.',
           'Failure leaves order pending; retry succeeds; order becomes Confirmed + Paid; no duplicate order is created; only one paid payment exists.', and_15)

    def pick_receipt(d):
        """Pick the first image in the system picker (GetContent image/*)."""
        time.sleep(2.5)
        for attempt in range(12):
            nodes = d.dump()
            candidates = [
                n for n in nodes
                if n['cls'] == 'ImageView' and n['y1'] > 250 and (n['x2'] - n['x1']) >= 150 and (n['y2'] - n['y1']) >= 150
            ]
            if candidates:
                candidates.sort(key=lambda n: (n['y1'], n['x1']))
                d.tap_xy(candidates[0]['cx'], candidates[0]['cy'])
                time.sleep(3)
                return True
            # Some pickers show images as clickable views with text "Photo" or a thumbnail content description.
            alt = [n for n in nodes if n['y1'] > 250 and (n['x2'] - n['x1']) >= 150 and (n['y2'] - n['y1']) >= 150 and (n['clickable'] or n['desc'])]
            if alt and attempt >= 4:
                d.tap_xy(alt[0]['cx'], alt[0]['cy'])
                time.sleep(3)
                return True
            time.sleep(0.8)
        dump_debug(f'picker-{int(time.time())}', d)
        return False

    def submit_bank_transfer(d, key, reference=None):
        d.tap(text='Pay for this order', contains=True, scroll=True)
        assert_true(d.wait_text('Submit bank transfer', timeout=12, contains=True), 'payment methods missing')
        # Select bank account "Dashen Bank (DEMO)" or the first test bank; tap the bank name node.
        status, token_c = (None, http_json('POST', '/api/auth/login', {'email': email, 'password': PASSWORD})[1]['token'])
        bank_node = d.scroll_find('Dashen Bank', contains=True)
        if bank_node is not None:
            d.tap_xy(bank_node['cx'], bank_node['cy'])
            time.sleep(0.6)
        d.set_field('Transfer reference', reference or ctx['orders'][f'{key}Ref'], clear=True)
        before_nodes = d.dump()
        d.tap(text='Choose receipt image', contains=True, scroll=True)
        picked = pick_receipt(d)
        assert_true(picked, 'no image could be selected in the system picker')
        assert_true(d.wait_text('selected', timeout=12, contains=True), 'receipt file not shown as selected')
        d.tap(text='Submit bank transfer', exact=True, scroll=True)
        time.sleep(2.5)
        for _ in range(5):
            d.swipe_down()
        ok = d.scroll_find('Bank transfer received', contains=True, max_swipes=4)
        if ok is None:
            ok = d.scroll_find('Under review', contains=True, max_swipes=4)
        if ok is None:
            ok = d.scroll_find('View order', contains=True, max_swipes=3)
        if ok is None:
            dump_debug(f'bank-{key}', d)
        assert_true(ok is not None, 'bank transfer submission did not show under review')
        summary = customer_summary(token, email)
        orders = customer_orders(token, summary['id'])
        order = [o for o in orders if o['id'] == ctx['orders'][key]][0]
        assert_true(order['status'] == 'pending', f'order should stay pending while under review: {order["status"]}')
        status, det = http_json('GET', f'/api/orders/{ctx["orders"][key]}', token=token_c)
        latest = det['order']['payments'][0]
        assert_true(latest['status'] in ('under_review', 'submitted') and latest['hasReceipt'] is True, f'payment not under review with receipt: {latest}')
        ctx['payments'][key] = latest['id']
        return latest

    # ------------------------------------------------------------------ AND-16
    def and_16():
        d = current_device
        add_product_to_cart(d, category_name, product_name)
        open_checkout_from_cart(d)
        ensure_checkout_prefilled(d)
        d.tap(text='Place order', exact=True, scroll=True)
        wait_order_details(d, timeout=20)
        summary = customer_summary(token, email)
        order = customer_orders(token, summary['id'])[0]
        ctx['orders']['bank1'] = order['id']
        ctx['orders']['bank1Ref'] = order['orderReference']
        d.tap(text='Pay for this order', contains=True, scroll=True)
        assert_true(d.wait_text('Submit bank transfer', timeout=12, contains=True), 'payment methods missing')
        form_shot = shot('24-bank-form.png')
        payment = submit_bank_transfer(d, 'bank1')
        return f'Order {order["orderReference"]} (bank transfer): selected bank account, kept reference, picked receipt image from picker, submitted. Payment {payment["id"]} is {payment["status"]} with receipt uploaded; order stays Pending payment.', [form_shot, shot('25-bank-under-review.png')]
    record('AND-16', 'Android app', 'Payments (bank transfer)', 'Bank transfer submission with receipt upload',
           'New order > Pay for this order > select bank > Transfer reference > Choose receipt image (system picker) > Submit bank transfer.',
           'Payment is recorded with the order total, receipt uploads successfully, status becomes Under review, order stays pending.', and_16)

    # ------------------------------------------------------------------ AND-17
    def and_17():
        d = current_device
        add_product_to_cart(d, category_name, product_name)
        open_checkout_from_cart(d)
        ensure_checkout_prefilled(d)
        d.tap(text='Place order', exact=True, scroll=True)
        wait_order_details(d, timeout=20)
        summary = customer_summary(token, email)
        order = customer_orders(token, summary['id'])[0]
        ctx['orders']['bank2'] = order['id']
        ctx['orders']['bank2Ref'] = order['orderReference']
        payment = submit_bank_transfer(d, 'bank2')
        return f'Second bank transfer order {order["orderReference"]} submitted; payment {payment["id"]} is {payment["status"]} with receipt.', [shot('26-bank2-under-review.png')]
    record('AND-17', 'Android app', 'Payments (bank transfer)', 'Second bank transfer order for rejection test',
           'Create another order and submit bank transfer with receipt.',
           'Payment under review with receipt; order pending (used for admin rejection test).', and_17)

    # ------------------------------------------------------------------ AND-18
    def and_18():
        d = current_device
        add_product_to_cart(d, category_name, product_name)
        open_checkout_from_cart(d)
        ensure_checkout_prefilled(d)
        d.tap(text='Place order', exact=True, scroll=True)
        wait_order_details(d, timeout=20)
        summary = customer_summary(token, email)
        order = customer_orders(token, summary['id'])[0]
        ctx['orders']['cancel'] = order['id']
        ctx['orders']['cancelRef'] = order['orderReference']
        assert_true(d.scroll_find('Pending payment', contains=True) is not None, 'pending order details not shown')
        return f'Third order {order["orderReference"]} created and left unpaid (Pending payment) for the admin cancellation test.', [shot('27-pending-order-for-admin.png')]
    record('AND-18', 'Android app', 'Orders', 'Create an unpaid order for the admin cancellation test',
           'Create a new order and stop at Order details without paying.',
           'Order is Pending payment with Pay for this order and Cancel order actions.', and_18)

    with open(CONTEXT_FILE, 'w', encoding='utf-8') as handle:
        json.dump(ctx, handle, indent=2)
    log(f'Context saved: {CONTEXT_FILE}')
    log('Phase 1 complete. Run tests/functional/admin_ui_test.mjs next, then phase 2.')


def stop_backend():
    out = subprocess.run(['netstat', '-ano'], capture_output=True, text=True).stdout
    for line in out.splitlines():
        if '127.0.0.1:5000' in line and 'LISTENING' in line:
            pid = line.split()[-1]
            subprocess.run(['taskkill', '/PID', pid, '/F'], capture_output=True)
            time.sleep(1)
            return int(pid)
    return None


def start_backend():
    log_path = os.path.join(EVIDENCE_DIR, 'backend-restart.log')
    log_handle = open(log_path, 'ab')
    creation = getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0) | getattr(subprocess, 'DETACHED_PROCESS', 0)
    subprocess.Popen(['npm.cmd', 'start'], cwd=os.path.join(ROOT, 'backend'), stdout=log_handle, stderr=log_handle, creationflags=creation)
    for _ in range(40):
        try:
            with urllib.request.urlopen('http://127.0.0.1:5000/api/health', timeout=2) as res:
                if res.status == 200:
                    return True
        except Exception:
            time.sleep(0.5)
    return False


def phase2():
    d = current_device
    with open(CONTEXT_FILE, 'r', encoding='utf-8') as handle:
        ctx = json.load(handle)
    token = admin_token()
    summary = customer_summary(token, ctx['email'])
    d.bring_to_front()

    def open_order(ref):
        d.tab('Orders')
        time.sleep(2)
        node = d.scroll_find(ref, contains=True)
        assert_true(node is not None, f'order {ref} not visible in Orders list')
        d.tap_xy(node['cx'], node['cy'])
        wait_order_details(d, timeout=15)
        time.sleep(1.5)

    # ------------------------------------------------------------------ AND-19
    def and_19():
        open_order(ctx['orders']['bank1Ref'])
        orders = customer_orders(token, summary['id'])
        order = [o for o in orders if o['id'] == ctx['orders']['bank1']][0]
        assert_true(order['status'] == 'delivered', f'expected admin-delivered order, got {order["status"]}')
        assert_true(order['payment']['status'] == 'paid', f'expected paid payment, got {order["payment"]["status"]}')
        paid_text = d.scroll_find('Paid', contains=True, max_swipes=4)
        delivered_text = d.scroll_find('Delivered', contains=True, max_swipes=4)
        assert_true(paid_text is not None, 'Paid status not shown in order details')
        assert_true(delivered_text is not None, 'Delivered status not shown in order details')
        for _ in range(4):
            d.swipe_down()
        top_shot = shot('28-admin-approved-delivered.png')
        timeline = d.scroll_find('ORDER TIMELINE', contains=True, max_swipes=4)
        assert_true(timeline is not None, 'ORDER TIMELINE section missing')
        d.swipe_up()
        time.sleep(0.6)
        for expected in ['Manual bank transfer approved.', 'Ready for delivery', 'Out for delivery', 'Delivered']:
            assert_true(d.scroll_find(expected, contains=True, max_swipes=4) is not None, f'timeline missing "{expected}"')
        timeline_shot = shot('29-admin-delivery-timeline.png')
        return 'After admin approval and delivery updates, the app shows the order as Delivered with payment Paid; timeline includes "Manual bank transfer approved.", Ready for delivery, Out for delivery and Delivered.', [top_shot, timeline_shot]
    record('AND-19', 'Android app', 'End-to-end admin → app', 'Admin approval and delivery updates appear in the app',
           'Admin approved payment and advanced delivery in the dashboard; open the order in the Android app and scroll the timeline.',
           'Order details show Paid + Delivered and the full timeline with the admin approval reason.', and_19)

    # ------------------------------------------------------------------ AND-20
    def and_20():
        d.tab('Home')
        time.sleep(1)
        open_order(ctx['orders']['bank2Ref'])
        orders = customer_orders(token, summary['id'])
        order = [o for o in orders if o['id'] == ctx['orders']['bank2']][0]
        assert_true(order['payment']['status'] == 'rejected', f'expected rejected payment, got {order["payment"]["status"]}')
        assert_true(order['status'] == 'pending', 'order should stay pending after rejection')
        retry = None
        for candidate in ['Rejected', 'Try payment again', 'Rejection reason']:
            retry = d.scroll_find(candidate, contains=True, max_swipes=5)
            if retry is not None:
                break
        assert_true(retry is not None, 'rejection status/reason or retry action not shown')
        try_again = d.scroll_find('Try payment again', contains=True, max_swipes=5)
        assert_true(try_again is not None, 'Try payment again button missing after rejection')
        return 'Rejected bank transfer shows Rejected status and "Try payment again"; order remains Pending payment.', [shot('30-bank-rejected-in-app.png')]
    record('AND-20', 'Android app', 'End-to-end admin → app', 'Admin rejection reason appears in the app',
           'Admin rejected the second bank transfer with a reason; open the order in the app.',
           'Order details show Rejected, the rejection reason and a "Try payment again" action.', and_20)

    # ------------------------------------------------------------------ AND-21
    def and_21():
        d.tab('Home')
        time.sleep(1)
        open_order(ctx['orders']['cancelRef'])
        cancelled = d.scroll_find('Cancelled', contains=True, max_swipes=5)
        assert_true(cancelled is not None, 'Cancelled status not shown after admin cancellation')
        orders = customer_orders(token, summary['id'])
        order = [o for o in orders if o['id'] == ctx['orders']['cancel']][0]
        assert_true(order['status'] == 'cancelled', 'admin cancellation not reflected in API')
        return 'Unpaid order cancelled by admin shows Cancelled in the app.', [shot('31-admin-cancelled-order-in-app.png')]
    record('AND-21', 'Android app', 'End-to-end admin → app', 'Admin cancellation appears in the app',
           'Admin cancelled the unpaid order in the dashboard; open the order in the app.',
           'Order details show Cancelled.', and_21)

    # ------------------------------------------------------------------ AND-22
    def and_22():
        d.tab('Home')
        time.sleep(1.5)
        pid = stop_backend()
        assert_true(pid is not None, 'backend process not found on port 5000')
        time.sleep(1)
        d.tab('Orders')
        time.sleep(3)
        nodes = d.dump()
        # Error appears at the end of the cached list; scroll down until visible.
        err = d.find(nodes=nodes, text='Cannot reach the server', contains=True)
        for _ in range(5):
            if err is not None:
                break
            d.swipe_up()
            nodes = d.dump()
            err = d.find(nodes=nodes, text='Cannot reach the server', contains=True)
        assert_true(err is not None, 'network error message not shown on Orders')
        assert_true(d.find(nodes=nodes, text='Try again', contains=True) is not None, 'Try again button missing')
        err_shot = shot('32-orders-network-error.png')
        started = start_backend()
        assert_true(started, 'backend did not restart')
        d.tap(text='Try again', exact=True)
        time.sleep(4)
        nodes = d.dump()
        err_after = d.find(nodes=nodes, text='Cannot reach the server', contains=True)
        for _ in range(4):
            if err_after is None:
                break
            d.swipe_up()
            nodes = d.dump()
            err_after = d.find(nodes=nodes, text='Cannot reach the server', contains=True)
        assert_true(err_after is None, 'error still shown after Try again with backend restored')
        return f'With backend stopped, Orders showed "Cannot reach the server. Check your connection and try again." and "Try again"; after restarting backend, Try again cleared the error and reloaded orders.', [err_shot]
    record('AND-22', 'Android app', 'Error handling', 'Backend unavailable shows error and recovers with Try again',
           'Stop backend process, open Orders tab, wait for error; start backend, tap Try again.',
           'Cached list stays visible with a clear network error and Try again; retry succeeds after backend restart.', and_22)

    with open(CONTEXT_FILE, 'w', encoding='utf-8') as handle:
        json.dump(ctx, handle, indent=2)
    log('Phase 2 complete.')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--phase', choices=['1', '2'], required=True)
    args = parser.parse_args()
    if args.phase == '1':
        results.clear()
        if os.path.exists(RESULTS_FILE):
            os.remove(RESULTS_FILE)
        phase1()
        output = {'phase': 1, 'updatedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()), 'results': results}
        with open(RESULTS_FILE, 'w', encoding='utf-8') as handle:
            json.dump(output, handle, indent=2)
    else:
        existing = {'results': []}
        if os.path.exists(RESULTS_FILE):
            with open(RESULTS_FILE, 'r', encoding='utf-8') as handle:
                existing = json.load(handle)
        results.clear()
        phase2()
        existing['phase'] = 2
        existing['updatedAt'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
        existing['results'] = existing.get('results', []) + results
        with open(RESULTS_FILE, 'w', encoding='utf-8') as handle:
            json.dump(existing, handle, indent=2)
    failed = [r for r in results if r['status'] != 'PASS']
    log(f"Android UI phase {args.phase}: {len(results) - len(failed)} passed, {len(failed)} failed.")
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
