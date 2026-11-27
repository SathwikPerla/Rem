// Creates (or reactivates) a console user: `npm run admin:create -- you@company.com "Your Name" [SUPER_ADMIN|OPS|SUPPORT]`.
// The first SUPER_ADMIN in production is made this way; after that, admins are managed in the console.
import { db } from '../db';

const [email, name, role = 'SUPER_ADMIN'] = process.argv.slice(2);
if (!email || !name || !['SUPER_ADMIN', 'OPS', 'SUPPORT'].includes(role)) {
  console.error('usage: npm run admin:create -- <email> "<name>" [SUPER_ADMIN|OPS|SUPPORT]');
  process.exit(1);
}
const e = email.toLowerCase();
const a = await db.adminUser.upsert({ where: { email: e }, create: { email: e, name, role: role as 'SUPER_ADMIN' }, update: { name, role: role as 'SUPER_ADMIN', active: true } });
console.log(`${a.email} is ${a.role}`);
await db.$disconnect();
