import { defineConfig } from 'prisma/config';

try {
  process.loadEnvFile('.env');
} catch {
  /* no .env: use defaults */
}

export default defineConfig({
  schema: 'server/prisma/schema.prisma',
  migrations: { path: 'server/prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? 'file:./server/data/rem.db' },
});
