import { Pool } from 'pg';
import { config } from './env.js';

// One shared pool for the whole backend. Render uses DATABASE_URL; local
// development can continue using the split DB_HOST/DB_PORT settings.
const connectionOptions = config.db.connectionString
  ? { connectionString: config.db.connectionString }
  : {
      host: config.db.host,
      port: config.db.port,
      database: config.db.name,
      user: config.db.user,
      password: config.db.password,
    };

export const pool = new Pool({
  ...connectionOptions,
  ...(config.db.ssl ? { ssl: { rejectUnauthorized: false } } : {}),
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

// Idle clients can lose their connection. Log it instead of crashing.
pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err.message);
});

/**
 * Build a readable reason from a driver error. Connection refusals can arrive
 * as an AggregateError with no message, so fall back to its inner errors or code.
 * Driver messages do not contain the password.
 */
function describeError(err) {
  if (err?.message) {
    return err.message;
  }
  if (Array.isArray(err?.errors) && err.errors.length > 0) {
    return err.errors
      .map((inner) => inner?.message || inner?.code || 'unknown error')
      .join('; ');
  }
  if (err?.code) {
    return `Connection error (${err.code})`;
  }
  return 'Unknown database connection error.';
}

/**
 * Run a quick query to check that PostgreSQL is reachable.
 * Never throws: returns a result object so callers can decide what to report.
 */
export async function testDatabaseConnection() {
  let client;
  try {
    client = await pool.connect();
    const result = await client.query(
      'SELECT NOW() AS server_time, current_database() AS database_name'
    );
    const row = result.rows[0];

    return {
      connected: true,
      database: row.database_name,
      serverTime: row.server_time,
    };
  } catch (err) {
    return {
      connected: false,
      error: describeError(err),
    };
  } finally {
    if (client) {
      client.release();
    }
  }
}

export async function closePool() {
  await pool.end();
}
