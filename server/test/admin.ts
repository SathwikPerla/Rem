import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../app';
import type { AdminConfig } from '../admin/config';
import { db } from '../db';
import type { AdminRole } from '../generated/client';

export const ADMIN_ORIGIN = 'https://admin.rem.test';
export const AUDIENCE = '/projects/123/global/backendServices/456';
const kp = generateKeyPairSync('ec', { namedCurve: 'P-256' });
export const otherKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });

/** A signed IAP header as Google would send it (ES256, raw r||s signature). */
export function iapJwt(email: string, over: Record<string, unknown> = {}, key: KeyObject = kp.privateKey, header: Record<string, unknown> = {}): string {
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const h = enc({ alg: 'ES256', typ: 'JWT', kid: 'k1', ...header });
  const p = enc({ iss: 'https://cloud.google.com/iap', aud: AUDIENCE, email, iat: now - 5, exp: now + 600, ...over });
  const sig = sign('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${h}.${p}.${sig}`;
}

export const testConfig = (over: Partial<AdminConfig> = {}): AdminConfig => ({
  origin: ADMIN_ORIGIN, production: true, iapAudience: AUDIENCE, rates: { utility: 13, service: 13, auth: 13 },
  keyFor: async (kid) => (kid === 'k1' ? kp.publicKey : null), ...over,
});

export const adminApp = (over: Partial<AdminConfig> = {}) => createApp({ devRoutes: false, admin: testConfig(over) });

export async function addAdmin(email: string, role: AdminRole, active = true) {
  return db.adminUser.create({ data: { email, name: `${role} ${email.split('@')[0]}`, role, active } });
}

/** Calls the admin API as `email` (a real signed header), the way the console's own fetch does. */
export function asAdmin(app: ReturnType<typeof adminApp>, email: string | null, method: 'get' | 'post' | 'put' | 'patch', path: string, body?: object) {
  const req = request(app)[method](`/admin-api${path}`).set('Host', 'admin.rem.test');
  if (email) req.set('x-goog-iap-jwt-assertion', iapJwt(email));
  if (method !== 'get') req.set('Origin', ADMIN_ORIGIN).set('x-rem-admin', '1');
  return method === 'get' ? req : req.send(body ?? {});
}
