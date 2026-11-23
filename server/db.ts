import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { env } from './config';
import { PrismaClient } from './generated/client';

export const db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: env.DATABASE_URL }) });
