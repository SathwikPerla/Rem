import { TEST_DATABASE_URL, loadDotEnv } from '../dbDefaults';
import { ensureDatabase, resetAndMigrate } from '../scripts/pgAdmin';

/** Fresh Postgres database for the server tests, built from the real migrations. Set TEST_DATABASE_URL to use another one. */
export default async function setup() {
  loadDotEnv();
  const url = process.env.TEST_DATABASE_URL ?? TEST_DATABASE_URL;
  await ensureDatabase(url);
  await resetAndMigrate(url);
}
