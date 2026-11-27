// `npm run db:seed`: demo data for local development. Synthetic only; refuses to run in production.
import { isProd, whatsappLive } from '../config';
import { db } from '../db';
import { DEMO, seedDemo } from '../seedDemo';

if (isProd) throw new Error('The demo seed is for development only');
if (whatsappLive) throw new Error('Refusing to seed demo patients while WHATSAPP_TOKEN is set: the scheduler would try to message their made-up numbers');
const { clinicId } = await seedDemo();
console.log(`[rem] seeded demo clinic ${clinicId}`);
console.log(`[rem] log in as the owner with ${DEMO.ownerPhone} (the code is printed in the server log)`);
await db.$disconnect();
