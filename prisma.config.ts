import { defineConfig } from 'prisma/config';

import { DEV_DATABASE_URL, loadDotEnv } from './server/dbDefaults';

loadDotEnv();

export default defineConfig({
  schema: 'server/prisma/schema.prisma',
  migrations: { path: 'server/prisma/migrations', seed: 'tsx server/scripts/seed.ts' },
  datasource: { url: process.env.DATABASE_URL ?? DEV_DATABASE_URL },
});
