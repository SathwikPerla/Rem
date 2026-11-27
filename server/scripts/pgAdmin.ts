// Database housekeeping shared by `npm run db:create` and the test setup. Plain `pg`, no Prisma, so it can run before the client exists.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

export { DEV_DATABASE_URL, TEST_DATABASE_URL } from '../dbDefaults';

const MIGRATIONS_DIR = 'server/prisma/migrations';

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

function assertTestDatabase(url: string): void {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));
  if (!/test/i.test(name)) throw new Error(`Refusing to wipe "${name}": test databases must have "test" in their name`);
}

/** Creates the database named in `url` if it does not exist (connects to the server's `postgres` database to do it). */
export async function ensureDatabase(url: string): Promise<void> {
  const u = new URL(url);
  const name = decodeURIComponent(u.pathname.slice(1));
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`Refusing to create a database named "${name}"`);
  u.pathname = '/postgres';
  await withClient(u.toString(), async (c) => {
    const found = await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!found.rowCount) await c.query(`CREATE DATABASE "${name}"`);
  });
}

/** Drops everything in the public schema and applies every migration in order. Test databases only. */
export async function resetAndMigrate(url: string): Promise<void> {
  assertTestDatabase(url);
  await withClient(url, async (c) => {
    await c.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    const migrations = readdirSync(MIGRATIONS_DIR).filter((m) => existsSync(join(MIGRATIONS_DIR, m, 'migration.sql'))).sort();
    for (const m of migrations) await c.query(readFileSync(join(MIGRATIONS_DIR, m, 'migration.sql'), 'utf8'));
  });
}

/** Empties every table (keeps the schema). Used between tests. */
export async function truncateAll(url: string): Promise<void> {
  assertTestDatabase(url);
  await withClient(url, async (c) => {
    const { rows } = await c.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'");
    if (rows.length) await c.query(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  });
}
