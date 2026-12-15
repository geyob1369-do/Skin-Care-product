import { testDatabaseConnection, closePool } from '../config/database.js';

// Standalone connection check: `npm run db:test`
// Verifies PostgreSQL with SELECT NOW() without starting Express.
try {
  const result = await testDatabaseConnection();

  if (result.connected) {
    console.log('PostgreSQL connection: OK');
    console.log(`Database: ${result.database}`);
    console.log(`SELECT NOW(): ${new Date(result.serverTime).toISOString()}`);
  } else {
    console.error('PostgreSQL connection: FAILED');
    console.error(`Reason: ${result.error}`);
    process.exitCode = 1;
  }
} finally {
  await closePool();
}
