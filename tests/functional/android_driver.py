"""Small UI driver for the Luma Skin Care Android app on an emulator.

Uses adb input events and `uiautomator dump` XML. This is test tooling only;
the app under test is never modified.
"""
import os
import re
import subprocess
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
ADB = os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Android', 'Sdk', 'platform-tools', 'adb.exe')
SERIAL = os.environ.get('ANDROID_SERIAL', 'emulator-5556')
PACKAGE = 'com.localskincare'
ACTIVITY = f'{PACKAGE}/.MainActivity'
API = os.environ.get('FT_API_BASE', 'http://127.0.0.1:5000')


def http_json(method, path, body=None, token=None):
    url = API + path
    headers = {'Accept': 'application/json'}
    data = None
    if token:
        headers['Authorization'] = f'Bearer {token}'
    if body is not None:
        data = __import__('json').dumps(body).encode('utf-8')
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            text = res.read().decode('utf-8')
            return res.status, (__import__('json').loads(text) if text else None)
    except urllib.error.HTTPError as err:
        text = err.read().decode('utf-8')
        try:
            payload = __import__('json').loads(text) if text else None
        except Exception:
            payload = text
        return err.code, payload


class Device:
    def __init__(self, serial=SERIAL):
        self.serial = serial

    # ---------- adb primitives ----------
    def sh(self, command, timeout=40):
        result = subprocess.run(
            [ADB, '-s', self.serial, 'shell', command],
            capture_output=True, timeout=timeout,
        )
        return result.stdout.decode('utf-8', errors='replace')

    def sh_bytes(self, args, timeout=60):
        result = subprocess.run([ADB, '-s', self.serial] + args, capture_output=True, timeout=timeout)
        return result.stdout

    def tap_xy(self, x, y):
        self.sh(f'input tap {int(x)} {int(y)}')
        time.sleep(0.35)

    def swipe_up(self, duration=350):
        self.sh(f'input swipe 540 1850 540 750 {duration}')
        time.sleep(0.9)

    def swipe_down(self, duration=350):
        self.sh(f'input swipe 540 750 540 1850 {duration}')
        time.sleep(0.9)

    def key(self, code):
        self.sh(f'input keyevent {code}')
        time.sleep(0.35)

    def back(self):
        self.key(4)

    def screenshot(self, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        data = self.sh_bytes(['exec-out', 'screencap', '-p'])
        with open(path, 'wb') as handle:
            handle.write(data)
        return path

    # ---------- UI hierarchy ----------
    def dump(self):
        for _ in range(4):
            self.sh('rm -f /sdcard/ui.xml')
            self.sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1')
            raw = self.sh('cat /sdcard/ui.xml')
            start = raw.find('<?xml')
            if start >= 0:
                try:
                    tree = ET.fromstring(raw[start:])
                except ET.ParseError:
                    time.sleep(0.4)
                    continue
                nodes = []
                for node in tree.iter('node'):
                    bounds = node.attrib.get('bounds', '')
                    match = re.match(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]', bounds)
                    if not match:
                        continue
                    x1, y1, x2, y2 = (int(v) for v in match.groups())
                    nodes.append({
                        'text': node.attrib.get('text', ''),
                        'desc': node.attrib.get('content-desc', ''),
                        'cls': node.attrib.get('class', '').split('.')[-1],
                        'clickable': node.attrib.get('clickable') == 'true',
                        'focused': node.attrib.get('focused') == 'true',
                        'x1': x1, 'y1': y1, 'x2': x2, 'y2': y2,
                        'cx': (x1 + x2) // 2, 'cy': (y1 + y2) // 2,
                    })
                return nodes
            time.sleep(0.5)
        return []

    def handle_system_dialog(self, nodes):
        """Dismiss the Android 'isn't responding' dialog by choosing Wait."""
        if any("isn't responding" in n['text'] for n in nodes):
            for node in nodes:
                if node['text'] == 'Wait':
                    self.tap_xy(node['cx'], node['cy'])
                    time.sleep(2.5)
                    break
            return True
        return False

    def find(self, nodes=None, text=None, contains=None, desc=None, exact=True):
        """Find a node by text, substring, or description.

        contains=True is accepted as a flag meaning "text is a substring match";
        contains="some text" searches text and description for that substring.
        """
        if nodes is None:
            nodes = self.dump()
            if self.handle_system_dialog(nodes):
                nodes = self.dump()
        substring = (contains is True) or (text is not None and not exact)
        if text is not None:
            needle = text.lower()
            for node in nodes:
                value = node['text']
                if (needle in value.lower()) if substring else (value == text):
                    return node
        if isinstance(contains, str):
            for node in nodes:
                hay = (node['text'] + ' ' + node['desc']).lower()
                if contains.lower() in hay:
                    return node
        if desc is not None:
            for node in nodes:
                if node['desc'] == desc or desc in node['desc']:
                    return node
        return None

    def has_text(self, text, exact=False):
        return self.find(text=text, exact=exact) is not None

    def wait_text(self, text, timeout=14, exact=False, contains=None):
        deadline = time.time() + timeout
        while time.time() < deadline:
            nodes = self.dump()
            if self.handle_system_dialog(nodes):
                continue
            node = self.find(nodes=nodes, text=text, exact=exact, contains=contains)
            if node:
                return node
            time.sleep(0.8)
        return None

    def scroll_find(self, text, contains=None, max_swipes=6, exact=False):
        """Find a node, scrolling down then back up if needed."""
        node = self.find(text=text, contains=contains, exact=exact)
        if node:
            return node
        for _ in range(max_swipes):
            self.swipe_up()
            node = self.find(text=text, contains=contains, exact=exact)
            if node:
                return node
        for _ in range(max_swipes + 2):
            self.swipe_down()
            node = self.find(text=text, contains=contains, exact=exact)
            if node:
                return node
        return None

    def tap(self, text=None, contains=None, exact=False, timeout=12, desc=None, scroll=False, last=False):
        deadline = time.time() + timeout
        while time.time() < deadline:
            nodes = self.dump()
            if self.handle_system_dialog(nodes):
                continue
            if last:
                matches = [n for n in nodes if (text is not None and ((n['text'] == text) if exact else text.lower() in n['text'].lower()))]
                node = matches[-1] if matches else None
            else:
                node = self.find(nodes=nodes, text=text, contains=contains, desc=desc, exact=exact)
            if node:
                self.tap_xy(node['cx'], node['cy'])
                return node
            if scroll:
                s = self.scroll_find(text, contains=contains, exact=exact)
                if s:
                    self.tap_xy(s['cx'], s['cy'])
                    return s
            time.sleep(0.5)
        raise AssertionError(f'Could not find tappable text={text!r} contains={contains!r} desc={desc!r}')

    # ---------- text input ----------
    def keyboard_shown(self):
        out = self.sh('dumpsys input_method | grep -c mInputShown=true')
        return out.strip().splitlines()[-1].strip() not in ('', '0')

    def hide_keyboard(self):
        if self.keyboard_shown():
            self.key(4)
            time.sleep(0.3)

    def _encode_text(self, value):
        out = []
        for ch in value:
            if ch == ' ':
                out.append('%s')
            elif ch in "'\"\\()<>|;&*~`$!?#[]{}":
                out.append('\\' + ch)
            else:
                out.append(ch)
        return ''.join(out)

    def type_text(self, value):
        encoded = self._encode_text(value)
        self.sh(f"input text '{encoded}'")
        time.sleep(0.35)

    def clear_focused(self, count=45):
        self.sh('input keyevent 123')
        keys = ' '.join(['67'] * count)
        self.sh(f'input keyevent {keys}')
        time.sleep(0.3)

    def set_field(self, label_text, value, clear=False, contains=False, index=0):
        """Tap the label of a text field, optionally clear it, then type."""
        nodes = self.dump()
        match = None
        if contains:
            matches = [n for n in nodes if label_text.lower() in n['text'].lower()]
        else:
            matches = [n for n in nodes if n['text'] == label_text]
        if len(matches) > index:
            match = matches[index]
        if match is None:
            match = self.scroll_find(label_text, contains=contains, max_swipes=5)
        if match is None:
            raise AssertionError(f'Field label not found: {label_text!r}')
        self.tap_xy(match['cx'], match['cy'])
        time.sleep(0.5)
        if clear:
            self.clear_focused()
        self.type_text(value)
        self.hide_keyboard()

    def set_field_at(self, field_index, value, clear=False):
        """Type into the Nth EditText currently visible (sorted top-to-bottom)."""
        nodes = self.dump()
        edits = sorted([n for n in nodes if n['cls'] == 'EditText'], key=lambda n: (n['y1'], n['x1']))
        if field_index >= len(edits):
            raise AssertionError(f'EditText index {field_index} not visible (found {len(edits)})')
        node = edits[field_index]
        self.tap_xy(node['cx'], node['cy'])
        time.sleep(0.4)
        if clear:
            self.clear_focused()
        self.type_text(value)
        self.hide_keyboard()

    # ---------- app navigation ----------
    def launch(self, clear_data=False):
        if clear_data:
            self.sh(f'pm clear {PACKAGE}')
        self.sh(f'am start -n {ACTIVITY}')
        time.sleep(8)
        deadline = time.time() + 170
        while time.time() < deadline:
            nodes = self.dump()
            if self.handle_system_dialog(nodes):
                time.sleep(3)
                continue
            if self.find(nodes=nodes, text='Shop by category', contains=True) or self.find(nodes=nodes, text='Your ritual starts', contains=True):
                return
            time.sleep(1.5)
        raise AssertionError('App home screen did not load in time')

    def bring_to_front(self):
        self.sh(f'am start -n {ACTIVITY}')
        time.sleep(2.5)

    def tab(self, label):
        """Tap a bottom navigation item."""
        deadline = time.time() + 10
        while time.time() < deadline:
            nodes = self.dump()
            if self.handle_system_dialog(nodes):
                continue
            matches = [n for n in nodes if n['text'] == label and n['y1'] > 2080]
            if matches:
                self.tap_xy(matches[0]['cx'], matches[0]['cy'])
                time.sleep(1.5)
                return
            time.sleep(0.5)
        raise AssertionError(f'Bottom tab not found: {label}')

    def go_home(self):
        # Relaunch the activity; Navigation keeps the current tab, so also press back to the root if needed.
        for _ in range(4):
            nodes = self.dump()
            if self.find(nodes=nodes, text='SHOP BY CATEGORY', exact=False) or self.find(nodes=nodes, text='Your ritual starts', contains=True):
                return
            self.tab('Home')
            time.sleep(1)
        raise AssertionError('Could not return to Home')

    def admin_token(self):
        status, data = http_json('POST', '/api/admin/auth/login', {'email': 'owner@luma.demo', 'password': 'LumaDemo2026'})
        if status != 200:
            raise AssertionError(f'Admin login failed: {status} {data}')
        return data['token']
