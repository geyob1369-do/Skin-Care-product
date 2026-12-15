import dotenv from 'dotenv';

// Let the project .env define the local configuration, even if the host
// shell has an unrelated PORT variable set.
dotenv.config({ override: true });

function parsePort(value, fallback, name) {
  const parsed = Number.parseInt(value ?? String(fallback), 10);
  if (Number.isNaN(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`${name} must be a number between 1 and 65535.`);
  }
  return parsed;
}

export const config = Object.freeze({
  port: parsePort(process.env.PORT, 5000, 'PORT'),
  db: Object.freeze({
    host: process.env.DB_HOST ?? 'localhost',
    port: parsePort(process.env.DB_PORT, 5432, 'DB_PORT'),
    name: process.env.DB_NAME ?? 'local_skincare',
    user: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? '',
  }),
});
