// Chapa hosted-checkout (TEST MODE) tests, plus customer auth/checkout checks
// that confirm email verification is not required.
// Run with: npm run test:chapa
//
// MOCKED: Chapa API v2 (local HTTP mock).
// REAL: Express app, PostgreSQL, auth, stock reservation, orders, payments.
// See chapaHarness.js for the full explanation and results JSON path.
import { harness } from './chapaHarness.js';
import { runAuthCases } from './chapaAuthCases.js';
import { runChapaCases } from './chapaCases.js';
import { runChapaWebhookCases } from './chapaWebhookCases.js';

await harness.setup();
await runAuthCases(harness);
await runChapaCases(harness);
await runChapaWebhookCases(harness);
await harness.finish();
