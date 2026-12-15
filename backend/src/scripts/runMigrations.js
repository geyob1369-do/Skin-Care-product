import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, closePool } from '../config/database.js';

// Migration runner: `npm run db:migrate`
// Applies every pending .sql file in src/database/migrations, in name order.
// Applied files are recorded in schema_migrations, so a second run skips them.
const migrationsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../database/migrations'
);

// Fixed key for a PostgreSQL advisory lock. It stops two runners from applying
// the same migration at the same time.
const MIGRATION_LOCK_KEY = 728351001;

async function runMigrations() {
  const files = (await readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql'))
    .sort();

  let client;
  try {
    client = await pool.connect();

    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const { rows } = await client.query('SELECT filename FROM schema_migrations');
    const applied = new Set(rows.map((row) => row.filename));

    let appliedCount = 0;
    for (const file of files) {
      if (applied.has(file)) {
        console.log(`Skipped (already applied): ${file}`);
        continue;
      }

      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1)',
        [file]
      );
      console.log(`Applied: ${file}`);
      appliedCount += 1;
    }

    await client.query('COMMIT');

    if (appliedCount === 0) {
      console.log('Database is up to date. No pending migrations.');
    } else {
      console.log(`Migration success. Applied ${appliedCount} migration(s).`);
    }
  } catch (err) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    console.error('Migration failed. Transaction rolled back.');
    console.error(`Reason: ${err.message || err.code || 'unknown error'}`);
    process.exitCode = 1;
  } finally {
    if (client) {
      client.release();
    }
  }
}

try {
  await runMigrations();
} finally {
  await closePool();
}
