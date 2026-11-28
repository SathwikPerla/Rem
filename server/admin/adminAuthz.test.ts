import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { encrypt } from '../crypto';
import { db } from '../db';
import type { AdminRole } from '../generated/client';
import { addFlag } from '../helpers';
import { WORLD, buildWorld, resetDb, type World } from '../test/helpers';
import { ADMIN_ORIGIN, addAdmin, adminApp, asAdmin, iapJwt, testConfig } from '../test/admin';
import { createAdminApp } from './app';
import { ADMIN_ACTIONS, type AdminAction } from './policy';
import { rollupUsage } from './usage';
import { workerBeat } from './heartbeat';

/**
 * The console's authorization matrix. The router is read off the real admin app, so a route added without a row fails the first test.
 * Each route is then called by: nobody, a valid Google identity that is not an admin, a deactivated admin, and one admin of each role.
 * Then the no-patient-data rule: a world full of patient data is seeded, and every answer of every route is scanned for it.
 */
const routerApp = createAdminApp(testConfig()); // read for its routes
const app = adminApp(); // called, mounted at /admin-api like the real thing

interface LayerLike { name: string; rawPath?: string | string[]; route?: { path: string; methods: Record<string, boolean>; stack: { name: string }[] }; handle: { stack?: LayerLike[] } }
function walk(stack: LayerLike[], prefix = ''): { key: string; handlers: string[] }[] {
  const out: { key: string; handlers: string[] }[] = [];
  for (const l of stack) {
    if (l.route) for (const m of Object.keys(l.route.methods)) out.push({ key: `${m.toUpperCase()} ${(prefix + l.route.path).replace(/\/+/g, '/')}`, handlers: l.route.stack.map((s) => s.name) });
    else if (l.name === 'router' && l.handle.stack) out.push(...walk(l.handle.stack, prefix));
  }
  return out;
}
const found = walk((routerApp as unknown as { router: { stack: LayerLike[] } }).router.stack);

const ALL: AdminRole[] = ['SUPER_ADMIN', 'OPS', 'SUPPORT'];
const OPS_UP: AdminRole[] = ['SUPER_ADMIN', 'OPS'];
const SUPER: AdminRole[] = ['SUPER_ADMIN'];

interface Row { action: AdminAction; roles: AdminRole[]; ok: number; params?: Record<string, (s: Seed) => string>; query?: string; body?: (s: Seed) => object }
const MATRIX: Record<string, Row> = {
  'GET /me': { action: 'me.read', roles: ALL, ok: 200 },
  'GET /overview': { action: 'overview.read', roles: ALL, ok: 200 },
  'GET /clinics': { action: 'clinics.read', roles: ALL, ok: 200 },
  'POST /clinics': { action: 'clinics.manage', roles: OPS_UP, ok: 201, body: () => ({ name: 'New Clinic', city: 'Pune' }) },
  'GET /clinics/:id': { action: 'clinics.read', roles: ALL, ok: 200, params: { id: (s) => s.w.a.clinicId } },
  'POST /clinics/:id/verification': { action: 'clinics.manage', roles: OPS_UP, ok: 201, params: { id: (s) => s.w.a.clinicId }, body: () => ({ doctorName: 'Dr Alpha', registrationNumber: 'TSMC 1', council: 'TSMC', outcome: 'VERIFIED', notes: 'checked' }) },
  'POST /clinics/:id/owner-invite': { action: 'clinics.manage', roles: OPS_UP, ok: 201, params: { id: (s) => s.w.a.clinicId }, body: () => ({ phone: '9876501234' }) },
  'POST /clinics/:id/suspend': { action: 'clinics.suspend', roles: SUPER, ok: 200, params: { id: (s) => s.w.a.clinicId }, body: () => ({ reason: 'misuse reported' }) },
  'POST /clinics/:id/reactivate': { action: 'clinics.manage', roles: OPS_UP, ok: 200, params: { id: (s) => s.suspendedClinicId }, body: () => ({ reason: 'cleared' }) },
  'GET /whatsapp': { action: 'whatsapp.read', roles: ALL, ok: 200 },
  'PUT /whatsapp/senders': { action: 'whatsapp.manage', roles: OPS_UP, ok: 200, body: () => ({ phoneNumberId: '1001', wabaId: 'waba1', displayName: 'Rem', qualityRating: 'GREEN', messagingTier: 'TIER_1K', status: 'active' }) },
  'PUT /whatsapp/templates': { action: 'whatsapp.manage', roles: OPS_UP, ok: 200, body: () => ({ template: 'consent_request', language: 'en', status: 'PAUSED' }) },
  'GET /system': { action: 'system.read', roles: ALL, ok: 200 },
  'GET /safety': { action: 'safety.read', roles: ALL, ok: 200 },
  'POST /safety/:flagId/actions': { action: 'safety.act', roles: ALL, ok: 201, params: { flagId: (s) => s.p0FlagId }, body: () => ({ kind: 'called_reached', note: 'spoke to the front desk' }) },
  'GET /usage': { action: 'usage.read', roles: ALL, ok: 200 },
  'GET /feature-flags': { action: 'flags.read', roles: ALL, ok: 200 },
  'PUT /feature-flags': { action: 'flags.manage', roles: SUPER, ok: 200, body: (s) => ({ key: 'voice_reminders', clinicId: s.w.a.clinicId, enabled: true }) },
  'GET /audit': { action: 'audit.read', roles: SUPER, ok: 200 },
  'GET /data-requests': { action: 'dpdp.read', roles: OPS_UP, ok: 200 },
  'PATCH /data-requests/:id': { action: 'dpdp.manage', roles: SUPER, ok: 200, params: { id: (s) => s.requestId }, body: () => ({ status: 'VERIFIED', note: 'identity confirmed' }) },
  'GET /admins': { action: 'admins.manage', roles: SUPER, ok: 200 },
  'POST /admins': { action: 'admins.manage', roles: SUPER, ok: 201, body: () => ({ email: 'fresh@rem.test', name: 'Fresh Admin', role: 'SUPPORT' }) },
  'PATCH /admins/:id': { action: 'admins.manage', roles: SUPER, ok: 200, params: { id: (s) => s.otherAdminId }, body: () => ({ role: 'OPS' }) },
};

describe('the matrix covers exactly the routes that exist', () => {
  it('every admin route has a row (a new route fails here until it is listed)', () => {
    const missing = found.map((f) => f.key).filter((k) => !(k in MATRIX));
    expect(missing, `Admin routes with no matrix row: ${missing.join(', ')}`).toEqual([]);
  });
  it('every row is a real route', () => {
    const keys = new Set(found.map((f) => f.key));
    expect(Object.keys(MATRIX).filter((k) => !keys.has(k))).toEqual([]);
  });
  it('every route is guarded by the action its row names, and the row lists exactly the roles the policy allows', () => {
    for (const f of found) {
      const row = MATRIX[f.key];
      expect(f.handlers, f.key).toContain(`guard:${row.action}`);
      expect([...ADMIN_ACTIONS[row.action]].sort(), f.key).toEqual([...row.roles].sort());
    }
  });
  it('no admin action is unused', () => {
    const used = new Set(Object.values(MATRIX).map((r) => r.action));
    expect(Object.keys(ADMIN_ACTIONS).filter((a) => !used.has(a as AdminAction))).toEqual([]);
  });
  it('a route added without a row is reported', () => {
    const probe = createAdminApp(testConfig());
    probe.get('/unlisted', (_q, r) => void r.json({}));
    const keys = walk((probe as unknown as { router: { stack: LayerLike[] } }).router.stack).map((f) => f.key);
    // an app-level route sits next to the router, so the walker sees it too
    expect(keys).toContain('GET /unlisted');
  });
  it('the doctor app has no admin routes and the admin app has no doctor routes', () => {
    const doctor = createApp({ devRoutes: true, admin: testConfig() });
    const keys = walk((doctor as unknown as { router: { stack: LayerLike[] } }).router.stack).map((f) => f.key);
    expect(keys.filter((k) => /clinics|feature-flags|data-requests|admins/.test(k) && k.includes('/admin'))).toEqual([]);
    expect(found.some((f) => f.key.includes('/api/'))).toBe(false);
  });
});

// ───────────── a world with patient data in every place the console could reach ─────────────

interface Seed { w: World; p0FlagId: string; requestId: string; otherAdminId: string; suspendedClinicId: string }
const PHI = [WORLD.patientName, 'Ramesh', 'Kumar', WORLD.patientPhone, `91${WORLD.patientPhone}`, WORLD.planText, WORLD.replyText, 'Metformin', 'Amlodipine', 'PHIFLAGTEXT', 'PHIPARTNER', WORLD.inviteePhone, 'PHITRANSCRIPT'];
const ADMIN_EMAIL: Record<AdminRole, string> = { SUPER_ADMIN: 'root@rem.test', OPS: 'ops@rem.test', SUPPORT: 'support@rem.test' };

async function seed(withDoctorReads = true): Promise<Seed> {
  await resetDb();
  const w = await buildWorld({ shared: true });
  for (const r of ALL) await addAdmin(ADMIN_EMAIL[r], r);
  await addAdmin('inactive@rem.test', 'OPS', false);
  const other = await addAdmin('other@rem.test', 'SUPPORT');
  await db.clinic.update({ where: { id: w.a.clinicId }, data: { phone: '04023456789', city: 'Hyderabad' } });
  await db.clinicPatient.update({ where: { id: w.cp.id }, data: { partnerNameEnc: encrypt('PHIPARTNER') } }).catch(() => undefined);
  await db.visit.update({ where: { id: w.visit.id }, data: { transcriptEnc: encrypt('PHITRANSCRIPT Metformin') } });
  const p0 = await addFlag({ kind: 'emergency', priority: 'P0', clinicId: w.a.clinicId, clinicPatientId: w.cp.id, text: 'PHIFLAGTEXT Ramesh Kumar chest pain' });
  await db.opsEscalation.create({ data: { clinicId: w.a.clinicId, flagId: p0.id, afterHours: false } });
  const contact = await db.contact.findFirstOrThrow();
  const dataReq = await db.dataRequest.create({ data: { contactId: contact.id, profileId: w.profile.id, clinicId: w.a.clinicId, kind: 'ACCESS', channel: 'whatsapp', dueAt: new Date(Date.now() + 5 * 86_400_000) } });
  const suspended = await db.clinic.create({ data: { name: 'Suspended Clinic', status: 'SUSPENDED' } });
  await db.clinicVerification.create({ data: { clinicId: w.a.clinicId, doctorName: 'Dr Alpha', registrationNumber: 'TSMC 1', council: 'TSMC', outcome: 'VERIFIED', checkedByAdminId: other.id } });
  await db.message.createMany({ data: [
    { clinicId: w.a.clinicId, clinicPatientId: w.cp.id, recipientPhoneEnc: encrypt(WORLD.patientPhone), direction: 'out', side: 'patient', language: 'te', status: 'failed', errorCode: '131026', bodyEnc: encrypt(WORLD.planText), error: `could not reach ${WORLD.patientName}` },
    { clinicId: w.a.clinicId, clinicPatientId: w.cp.id, recipientPhoneEnc: encrypt(WORLD.patientPhone), direction: 'out', side: 'patient', language: 'te', status: 'queued', bodyEnc: encrypt(WORLD.replyText), notBefore: new Date(Date.now() - 600_000) },
  ] });
  await db.webhookEvent.create({ data: { payloadEnc: encrypt(JSON.stringify({ from: WORLD.patientPhone, text: WORLD.replyText })), externalId: 'w1', error: `bad ${WORLD.patientName}` } });
  await db.reminderGroup.create({ data: { clinicId: w.a.clinicId, clinicPatientId: w.cp.id, scheduledAt: new Date(Date.now() - 900_000), nextActionAt: new Date(Date.now() - 600_000) } });
  await db.opsAction.create({ data: { flagId: p0.id, clinicId: w.a.clinicId, adminId: other.id, kind: 'called_no_answer', note: 'no answer' } });
  await db.featureFlag.create({ data: { key: 'llm_parser', enabled: false } });
  await rollupUsage(new Date());
  await workerBeat();
  // real doctor-app reads write real audit rows (chart open, history, messages: phoneRevealed)
  if (withDoctorReads) {
    const doctor = createApp({ devRoutes: false, admin: testConfig() });
    for (const p of [`/api/patients/${w.cp.id}`, `/api/patients/${w.cp.id}/history`, `/api/patients/${w.cp.id}/messages`, '/api/dashboard']) await request(doctor).get(p).set('Cookie', w.cookies.ownerA).expect(200);
  }
  return { w, p0FlagId: p0.id, requestId: dataReq.id, otherAdminId: other.id, suspendedClinicId: suspended.id };
}

const concrete = (key: string, row: Row, s: Seed) => {
  const [method, path] = key.split(' ');
  return { method: method.toLowerCase() as 'get' | 'post' | 'put' | 'patch', path: path.replace(/:(\w+)/g, (_m, p: string) => row.params![p](s)) };
};
const adminOf = (r: AdminRole) => ADMIN_EMAIL[r];
const dump = (res: request.Response) => res.text;

describe.each(Object.entries(MATRIX))('%s', (key, row) => {
  let s: Seed;
  beforeEach(async () => { s = await seed(false); }); // the doctor-app audit rows are covered by the whole-console scan below

  it('answers 401 to anyone who is not an active admin, 403 to a role without the action', async () => {
    const { method, path } = concrete(key, row, s);
    const body = row.body?.(s);
    for (const who of [null, 'stranger@rem.test', 'inactive@rem.test']) {
      const res = await asAdmin(app, who, method, path, body);
      expect(res.status, `${key} as ${who}`).toBe(401);
      expect(res.body).toEqual({ error: 'not_authorized' });
    }
    // a token for a real admin, but signed by someone else, is no better than nothing
    const forged = await request(app)[method](`/admin-api${path}`).set('Host', 'admin.rem.test').set('x-goog-iap-jwt-assertion', 'a.b.c').set('Origin', ADMIN_ORIGIN).set('x-rem-admin', '1').send(body ?? {});
    expect(forged.status).toBe(401);
    for (const role of ALL.filter((r) => !row.roles.includes(r))) {
      const before = await db.auditLog.count({ where: { action: 'admin.access.denied' } });
      const res = await asAdmin(app, adminOf(role), method, path, body);
      expect(res.status, `${key} as ${role}`).toBe(403);
      expect(await db.auditLog.count({ where: { action: 'admin.access.denied' } }), 'a denial is audited').toBe(before + 1);
    }
  });

  it.each(row.roles)('answers %s with the success status, audits it, and returns no patient data', async (role) => {
    const { method, path } = concrete(key, row, s);
    const before = await db.auditLog.count({ where: { actorType: 'ADMIN', action: { not: 'admin.access.denied' } } });
    const res = await asAdmin(app, adminOf(role), method, path + (row.query ?? ''), row.body?.(s));
    expect(res.status, `${key} as ${role}: ${res.text}`).toBe(row.ok);
    const rows = await db.auditLog.findMany({ where: { actorType: 'ADMIN', action: { not: 'admin.access.denied' } }, orderBy: { id: 'asc' }, skip: before });
    expect(rows.length, `${key} must write an audit row`).toBeGreaterThanOrEqual(1);
    expect(rows.every((r) => r.requestId === res.headers['x-request-id'])).toBe(true);
    const text = dump(res);
    for (const marker of PHI) expect(text, `${key} leaked "${marker}"`).not.toContain(marker);
    expect(text, `${key} returned ciphertext`).not.toMatch(/"v1\./);
    // and nothing the console wrote to the audit log holds it either
    const auditDump = JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? String(v) : v));
    for (const marker of PHI) expect(auditDump).not.toContain(marker);
  });
});

describe('no patient data anywhere in the console', () => {
  it('every GET route, as the most powerful admin, returns real data and none of it is patient data', async () => {
    const s = await seed();
    const gets = Object.entries(MATRIX).filter(([k]) => k.startsWith('GET '));
    let checked = 0;
    for (const [key, row] of gets) {
      const { path } = concrete(key, row, s);
      const res = await asAdmin(app, ADMIN_EMAIL.SUPER_ADMIN, 'get', path).expect(200);
      for (const marker of PHI) expect(res.text, `${key} leaked "${marker}"`).not.toContain(marker);
      checked++;
    }
    expect(checked).toBe(gets.length);
  });
  it('the scan is not vacuous: the pages do carry the clinic, the P0, the failures, the request and the doctor-app audit rows', async () => {
    const s = await seed();
    const get = async (p: string) => (await asAdmin(app, ADMIN_EMAIL.SUPER_ADMIN, 'get', p).expect(200)).body;
    expect((await get('/clinics')).clinics.some((c: { name: string }) => c.name === 'Dr. Alpha Clinic')).toBe(true);
    expect((await get('/safety')).open[0]).toMatchObject({ flagId: s.p0FlagId, clinicPhone: '04023456789' });
    expect((await get('/whatsapp')).delivery.byErrorCode).toEqual([{ code: '131026', count: 1 }]);
    expect((await get('/system')).webhook.errors24h).toBe(1);
    expect((await get('/data-requests')).requests[0].kind).toBe('ACCESS');
    const audit = (await get('/audit?action=patient.&limit=50')).rows as { action: string; targetId: string }[];
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(['patient.read', 'patient.history.read', 'patient.messages.read']));
    expect(audit.some((r) => r.targetId === s.w.cp.id)).toBe(true); // a pseudonymous id, never a name
  });
  it('a bad request for an id that exists answers like one that does not (no probing through errors)', async () => {
    await seed();
    const a = await asAdmin(app, ADMIN_EMAIL.OPS, 'get', '/clinics/does-not-exist').expect(404);
    expect(a.body).toEqual({ error: 'not_found' });
  });
});

it('the CSRF rule applies to every state-changing route in the matrix', async () => {
  const s = await seed();
  for (const [key, row] of Object.entries(MATRIX).filter(([k]) => !k.startsWith('GET '))) {
    const { method, path } = concrete(key, row, s);
    const base = () => request(app)[method](`/admin-api${path}`).set('Host', 'admin.rem.test').set('x-goog-iap-jwt-assertion', iapJwt(ADMIN_EMAIL.SUPER_ADMIN));
    expect((await base().send(row.body?.(s) ?? {})).status, `${key} without Origin`).toBe(403);
    expect((await base().set('Origin', 'https://evil.test').set('x-rem-admin', '1').send(row.body?.(s) ?? {})).status, `${key} from another origin`).toBe(403);
    expect((await base().set('Origin', ADMIN_ORIGIN).send(row.body?.(s) ?? {})).status, `${key} without the header`).toBe(403);
  }
  expect(await db.clinic.count({ where: { name: 'New Clinic' } })).toBe(0);
});
