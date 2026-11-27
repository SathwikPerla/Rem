// Default database URLs: they match docker-compose.yml (user rem, password rem), so a clean machine works with `docker compose up -d`.
// Using your own local Postgres instead? Set DATABASE_URL and TEST_DATABASE_URL in .env (see .env.example).
export const DEV_DATABASE_URL = 'postgresql://rem:rem@localhost:5432/rem_dev';
export const TEST_DATABASE_URL = 'postgresql://rem:rem@localhost:5432/rem_test';

/** Loads .env into process.env (existing variables win). Called before any URL is read, by the app, vitest and the scripts alike. */
export function loadDotEnv(): void {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* no .env file: rely on the environment */
  }
}
