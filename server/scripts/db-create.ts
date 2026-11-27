// `npm run db:create`: creates the development database if it does not exist yet. Then run `npm run db:deploy`.
import { DEV_DATABASE_URL, loadDotEnv } from '../dbDefaults';
import { ensureDatabase } from './pgAdmin';

loadDotEnv();
const url = process.env.DATABASE_URL ?? DEV_DATABASE_URL;
await ensureDatabase(url);
console.log(`[rem] database ready: ${new URL(url).pathname.slice(1)}`);
