// Complete a real Chapa TEST-mode hosted checkout page in headless Chromium.
// Usage: node tests/functional/sandbox_02_pay.mjs <context.json> <phone> <label>
// Test phone numbers from Chapa docs (Testing Mobile):
//   251900000000 success, 251911111111 insufficient funds, 251922222222 cancel.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, sleep } from './sandbox_browser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const [contextPath, phone, label] = process.argv.slice(2);
if (!contextPath || !phone || !label) throw new Error('Usage: sandbox_02_pay.mjs <context.json> <phone> <label>');
const ctx = JSON.parse(fs.readFileSync(contextPath, 'utf8'));
const SCREEN_DIR = path.join(ROOT, 'screenshots', 'functional-testing', 'sandbox');
const RESULT_FILE = path.join(ROOT, 'test-evidence', `sandbox-pay-${label}.json`);

const browser = await Browser.launch({ port: 9222 });
const result = { label, phone, checkoutUrl: ctx.checkoutUrl, startedAt: new Date().toISOString(), steps: [], screenshots: [] };
function note(step, detail) {
  result.steps.push({ step, detail, at: new Date().toISOString() });
  console.log(`STEP ${step}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}
try {
  await browser.goto(ctx.checkoutUrl, 5000);
  await browser.waitFor('document.readyState === "complete"', { timeout: 30000, label: 'checkout page load' });
  await browser.waitFor('document.body && /Pay using Test Mode/i.test(document.body.innerText)', { timeout: 30000, label: 'test checkout form' });
  note('page loaded', await browser.eval('location.href + " | " + document.title'));
  result.screenshots.push(await browser.screenshot(path.join(SCREEN_DIR, `${label}-01-form.png`)));

  // Fill the testing phone number input (React-controlled input).
  const filled = await browser.eval(`(() => {
    const el = [...document.querySelectorAll('input')].find((i) => /testing phone/i.test(i.placeholder || ''));
    if (!el) throw new Error('Testing phone number input not found');
    el.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(phone)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  })()`);
  if (filled !== phone) throw new Error(`Phone input value mismatch: ${filled}`);
  note('phone entered', filled);
  result.screenshots.push(await browser.screenshot(path.join(SCREEN_DIR, `${label}-02-phone.png`)));

  // Click "Pay using Test Mode".
  await browser.eval(`(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => /Pay using Test Mode/i.test(b.innerText || ''));
    if (!btn) throw new Error('Pay button not found');
    btn.click();
    return true;
  })()`);
  note('pay clicked', 'Pay using Test Mode');

  // Wait for the page to change from the form (success/failure/redirect/error).
  let lastText = '';
  let sawChange = false;
  const start = Date.now();
  while (Date.now() - start < 45000) {
    try {
      const state = await browser.eval(`(() => ({ url: location.href, text: document.body ? document.body.innerText : '' }))()`);
      lastText = state.text || '';
      if (!/Pay using Test Mode/i.test(lastText) || !/Testing phone number/i.test(lastText)) {
        sawChange = true;
        result.finalUrl = state.url;
        break;
      }
    } catch { /* page navigating */ }
    await sleep(600);
  }
  await sleep(2500);
  const finalState = await browser.eval(`(() => ({ url: location.href, title: document.title, text: document.body ? document.body.innerText : '' }))()`);
  result.finalUrl = finalState.url;
  result.finalTitle = finalState.title;
  result.pageText = finalState.text.slice(0, 4000);
  note('after pay', { changed: sawChange, url: finalState.url, title: finalState.title });
  result.screenshots.push(await browser.screenshot(path.join(SCREEN_DIR, `${label}-03-result.png`)));
  console.log('--- PAGE TEXT ---');
  console.log(result.pageText);
  console.log('--- END PAGE TEXT ---');
  result.ok = sawChange;
} catch (err) {
  result.ok = false;
  result.error = err.message;
  result.pageText = await browser.eval('document.body ? document.body.innerText : ""').catch(() => '');
  result.screenshots.push(await browser.screenshot(path.join(SCREEN_DIR, `${label}-failure.png`)).catch(() => null));
  console.error('PAY FAILED:', err.message);
  process.exitCode = 1;
} finally {
  result.finishedAt = new Date().toISOString();
  fs.writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2));
  console.log(`Result: ${RESULT_FILE}`);
  await browser.close();
}
