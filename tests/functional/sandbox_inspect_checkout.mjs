// Inspect the real Chapa test checkout page in headless Chromium.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, sleep } from './sandbox_browser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const ctxFile = process.argv[2] || path.join(ROOT, 'test-evidence', 'sandbox-context.json');
const ctx = JSON.parse(fs.readFileSync(path.resolve(ROOT, ctxFile), 'utf8'));
const shotName = process.argv[3] || '01-checkout-page.png';

const browser = await Browser.launch({ port: 9222 });
try {
  await browser.goto(ctx.checkoutUrl, 5000);
  await browser.waitFor('document.readyState === "complete"', { timeout: 30000, label: 'page load' });
  await sleep(4000);
  const info = await browser.eval(`(() => ({
    url: location.href,
    title: document.title,
    text: document.body ? document.body.innerText.slice(0, 6000) : '',
    inputs: [...document.querySelectorAll('input,select,textarea,button')].map((el) => ({
      tag: el.tagName, type: el.type || null, name: el.name || null, id: el.id || null,
      placeholder: el.placeholder || null, text: (el.innerText || '').trim().slice(0, 80) || null,
      aria: el.getAttribute('aria-label') || null, disabled: el.disabled || false,
    })).slice(0, 80),
    iframes: [...document.querySelectorAll('iframe')].map((f) => ({ src: f.src, title: f.title })),
    links: [...document.querySelectorAll('a')].map((a) => ({ text: (a.innerText || '').trim().slice(0, 60), href: a.href })).slice(0, 30),
  }))()`);
  console.log(JSON.stringify(info, null, 2));
  const shot = await browser.screenshot(path.join(ROOT, 'screenshots', 'functional-testing', 'sandbox', shotName));
  console.log('SCREENSHOT', shot);
} catch (err) {
  const shot = await browser.screenshot(path.join(ROOT, 'test-evidence', 'debug', 'sandbox-checkout-inspect-failure.png')).catch(() => null);
  console.error('INSPECT FAILED:', err.message, shot ? `shot=${shot}` : '');
  console.log('CONSOLE:', browser.console.slice(-20).join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
}
