// Inspect the real Chapa test receipt page after a test-mode payment.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Browser, sleep } from './sandbox_browser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const url = process.argv[2];
if (!url) throw new Error('Usage: sandbox_inspect_receipt.mjs <receipt-url>');
const browser = await Browser.launch({ port: 9222 });
try {
  await browser.goto(url, 5000);
  await browser.waitFor('document.readyState === "complete"', { timeout: 30000, label: 'load' });
  await browser.waitFor('document.body && document.body.innerText.trim().length > 20', { timeout: 30000, label: 'receipt content' });
  await sleep(2500);
  const info = await browser.eval(`(() => ({ url: location.href, title: document.title, text: document.body.innerText.slice(0, 4000) }))()`);
  console.log(JSON.stringify(info, null, 2));
  const shot = await browser.screenshot(path.join(ROOT, 'screenshots', 'functional-testing', 'sandbox', 'success-04-receipt.png'));
  console.log('SCREENSHOT', shot);
} catch (err) {
  console.error('FAILED:', err.message);
  console.log('CONSOLE:', browser.console.slice(-30).join('\n'));
  await browser.screenshot(path.join(ROOT, 'test-evidence', 'debug', 'sandbox-receipt-failure.png')).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
