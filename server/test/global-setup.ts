import Database from 'better-sqlite3';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** Fresh database for the server tests, built from the real migrations. */
export default function setup() {
  mkdirSync('server/data', { recursive: true });
  for (const f of ['server/data/test.db', 'server/data/test.db-journal']) if (existsSync(f)) rmSync(f);
  const db = new Database('server/data/test.db');
  const dir = 'server/prisma/migrations';
  for (const m of readdirSync(dir).filter((x) => !x.endsWith('.toml')).sort()) {
    const file = join(dir, m, 'migration.sql');
    if (existsSync(file)) db.exec(readFileSync(file, 'utf8'));
  }
  db.close();
}
