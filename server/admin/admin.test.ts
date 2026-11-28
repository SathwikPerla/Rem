import { ESLint } from 'eslint';
import request from 'supertest';
import { createApp } from '../app';
import { beforeEach, describe, expect, it } from 'vitest';
import { acceptInvite } from '../accounts';
import { db } from '../db';
import { encrypt } from '../crypto';
import { addFlag } from '../helpers';
import { addMember, buildWorld, resetDb, sessionCookie } from '../test/helpers';
import { ADMIN_ORIGIN, AUDIENCE, addAdmin, adminApp, asAdmin, iapJwt, otherKey, testConfig } from '../test/admin';
import { isFeatureEnabled } from './flags';
import { verifyIapJwt, googleKeys } from './iap';
import { rollupUsage } from './usage';
import { workerBeat } from './heartbeat';
import { adminConfigFromEnv } from './config';
import { createAdminApp } from './app';
import { systemHealth } from './system';

beforeEach(resetDb);

const app = adminApp();
const SUPER = 'root@rem.test';

describe('IAP signed header', () => {
  const keyFor = testConfig().keyFor!;
  const ok = (t: string) => verifyIapJwt(t, AUDIENCE, keyFor);
  it('accepts a correctly signed token and returns the email lower-cased', async () => {
    expect(await ok(iapJwt('Anita@Rem.test'))).toBe('anita@rem.test');
  });
  it.each([
    ['another audience', iapJwt('a@rem.test', { aud: '/projects/9/global/backendServices/9' })],
    ['another issuer', iapJwt('a@rem.test', { iss: 'https://accounts.google.com' })],
    ['expired', iapJwt('a@rem.test', { exp: Math.floor(Date.now() / 1000) - 300 })],
    ['issued in the future', iapJwt('a@rem.test', { iat: Math.floor(Date.now() / 1000) + 3600 })],
    ['no email', iapJwt('a@rem.test', { email: undefined })],
    ['signed with another key', iapJwt('a@rem.test', {}, otherKey.privateKey)],
    ['unknown key id', iapJwt('a@rem.test', {}, undefined, { kid: 'nope' })],
    ['alg none', iapJwt('a@rem.test', {}, undefined, { alg: 'none' })],
    ['alg HS256', iapJwt('a@rem.test', {}, undefined, { alg: 'HS256' })],
    ['not a jwt', 'abc.def'],
    ['empty parts', '..'],
  ])('rejects %s', async (_n, token) => {
    expect(await ok(token)).toBeNull();
  });
  it('rejects a payload that was changed after signing', async () => {
    const [h, p, s] = iapJwt('a@rem.test').split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), email: 'evil@rem.test' })).toString('base64url');
    expect(await ok(`${h}.${forged}.${s}`)).toBeNull();
  });
  it('googleKeys fetches once, caches, and refetches an unknown key at most once a minute', async () => {
    const { publicKey } = (await import('node:crypto')).generateKeyPairSync('ec', { namedCurve: 'P-256' });
    let calls = 0;
    const kf = googleKeys(async () => { calls++; return { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'g1' }] }; });
    expect(await kf('g1')).not.toBeNull();
    expect(await kf('g1')).not.toBeNull();
    expect(await kf('missing')).toBeNull();
    expect(await kf('missing')).toBeNull();
    expect(calls).toBe(1);
  });
});

describe('who gets in', () => {
  beforeEach(async () => {
    await addAdmin(SUPER, 'SUPER_ADMIN');
    await addAdmin('gone@rem.test', 'OPS', false);
  });
  it('an active admin with a valid header gets in; /me says who and what role', async () => {
    const r = await asAdmin(app, SUPER, 'get', '/me').expect(200);
    expect(r.body.admin).toMatchObject({ email: SUPER, role: 'SUPER_ADMIN' });
  });
  it('no header, an unknown email, a deactivated admin and a forged header all get the same 401', async () => {
    const answers = await Promise.all([
      asAdmin(app, null, 'get', '/me'),
      asAdmin(app, 'stranger@rem.test', 'get', '/me'),
      asAdmin(app, 'gone@rem.test', 'get', '/me'),
      request(app).get('/admin-api/me').set('Host', 'admin.rem.test').set('x-goog-iap-jwt-assertion', iapJwt(SUPER, {}, otherKey.privateKey)),
    ]);
    for (const a of answers) {
      expect(a.status).toBe(401);
      expect(a.body).toEqual({ error: 'not_authorized' });
    }
  });
  it('a doctor session cookie opens nothing here', async () => {
    const o = await addMember('9000000001', 'OWNER');
    const cookie = await sessionCookie(o.user.id, o.clinicId);
    await request(app).get('/admin-api/clinics').set('Host', 'admin.rem.test').set('Cookie', cookie).expect(401);
  });
  it('production without IAP_AUDIENCE refuses everything (503), even with a header', async () => {
    const off = adminApp({ iapAudience: undefined });
    await asAdmin(off, SUPER, 'get', '/me').expect(503);
    await asAdmin(off, null, 'get', '/me').expect(503);
  });
  it('the dev fallback works only outside production and only when ADMIN_DEV_EMAIL is set', async () => {
    const dev = adminApp({ production: false, devEmail: 'dev@rem.test' });
    const r = await request(dev).get('/admin-api/me').set('Host', 'admin.rem.test').expect(200);
    expect(r.body.admin.email).toBe('dev@rem.test');
    await request(adminApp({ production: false })).get('/admin-api/me').expect(401);
    // production ignores it, whatever the config says
    await request(adminApp({ production: true, devEmail: 'dev@rem.test' })).get('/admin-api/me').set('Host', 'admin.rem.test').expect(401);
  });
  it('the environment never turns the fallback on in production or without ENABLE_DEV_ROUTES', () => {
    expect(adminConfigFromEnv({ ADMIN_DEV_EMAIL: 'dev@rem.test' }).devEmail).toBeUndefined(); // ENABLE_DEV_ROUTES is not true in the test env
  });
  it('in production the API answers only on the admin host', async () => {
    await request(app).get('/admin-api/me').set('Host', 'rem.test').set('x-goog-iap-jwt-assertion', iapJwt(SUPER)).expect(404);
  });
  it('is mounted at /admin-api in the real app and nowhere else', async () => {
    const real = createApp({ devRoutes: false, admin: testConfig() });
    await request(real).get('/api/clinics').expect(401);
    await asAdmin(real, SUPER, 'get', '/me').expect(200);
  });
  it('a tampered, but otherwise valid, request without a body still works for GET with a foreign Origin, and no CORS header is ever sent', async () => {
    const r = await request(app).get('/admin-api/me').set('Host', 'admin.rem.test').set('Origin', 'https://evil.test').set('x-goog-iap-jwt-assertion', iapJwt(SUPER));
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    expect(r.headers['cache-control']).toBe('no-store');
  });
});

describe('CSRF', () => {
  beforeEach(() => addAdmin(SUPER, 'SUPER_ADMIN'));
  const post = () => request(app).post('/admin-api/clinics').set('Host', 'admin.rem.test').set('x-goog-iap-jwt-assertion', iapJwt(SUPER));
  it('a state-changing call needs the admin Origin, the x-rem-admin header and JSON', async () => {
    const body = { name: 'Csrf Clinic' };
    expect((await post().send(body)).status).toBe(403); // no Origin
    expect((await post().set('Origin', 'https://evil.test').set('x-rem-admin', '1').send(body)).status).toBe(403);
    expect((await post().set('Origin', ADMIN_ORIGIN).send(body)).status).toBe(403); // no custom header
    expect((await post().set('Origin', ADMIN_ORIGIN).set('x-rem-admin', '1').set('Content-Type', 'text/plain').send('name=x')).status).toBe(415);
    expect(await db.clinic.count()).toBe(0);
    expect((await post().set('Origin', ADMIN_ORIGIN).set('x-rem-admin', '1').send(body)).status).toBe(201);
    expect(await db.clinic.count()).toBe(1);
  });
  it('a preflight is not answered with CORS headers', async () => {
    const r = await request(app).options('/admin-api/clinics').set('Host', 'admin.rem.test').set('Origin', 'https://evil.test').set('Access-Control-Request-Method', 'POST');
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    expect(r.status).toBeGreaterThanOrEqual(400);
  });
});

describe('clinics: onboarding, verification, owner invite, suspend', () => {
  const sa = () => addAdmin(SUPER, 'SUPER_ADMIN');
  it('create -> verify activates -> invite owner -> the doctor can accept; every step is audited with the admin as actor', async () => {
    const admin = await sa();
    const { id } = (await asAdmin(app, SUPER, 'post', '/clinics', { name: 'Sharma Clinic', city: 'Hyderabad', phone: '04023456789' }).expect(201)).body;
    expect((await db.clinic.findUniqueOrThrow({ where: { id } })).status).toBe('PENDING');
    await asAdmin(app, SUPER, 'post', `/clinics/${id}/verification`, { doctorName: 'Dr Sharma', registrationNumber: 'TSMC 45678', council: 'Telangana State Medical Council', outcome: 'VERIFIED', notes: 'Found on register, called the clinic' }).expect(201);
    expect((await db.clinic.findUniqueOrThrow({ where: { id } })).status).toBe('ACTIVE');
    const inv = (await asAdmin(app, SUPER, 'post', `/clinics/${id}/owner-invite`, { phone: '9876501234' }).expect(201)).body;
    expect(inv.token.length).toBeGreaterThan(20);
    expect(JSON.stringify(inv)).not.toContain('9876501234');
    const accepted = await acceptInvite(inv.token, '9876501234', 'Dr Sharma');
    expect(accepted.ok).toBe(true);
    expect(await db.membership.count({ where: { clinicId: id, role: 'OWNER', status: 'ACTIVE' } })).toBe(1);

    const detail = (await asAdmin(app, SUPER, 'get', `/clinics/${id}`).expect(200)).body;
    expect(detail.verifications[0]).toMatchObject({ outcome: 'VERIFIED', council: 'Telangana State Medical Council', checkedBy: admin.name });
    const rows = await db.auditLog.findMany({ where: { actorType: 'ADMIN' }, orderBy: { id: 'asc' } });
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining(['admin.clinic.create', 'admin.clinic.verification', 'admin.clinic.owner_invite', 'admin.view']));
    expect(rows.every((r) => r.actorId === admin.id && r.requestId)).toBe(true);
    // the invite token and the invitee's phone are never written to the audit log
    const dump = JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? String(v) : v));
    expect(dump).not.toContain(inv.token);
    expect(dump).not.toContain('9876501234');
  });
  it('a rejected verification does not activate; a bad phone and a bad clinic are refused', async () => {
    await sa();
    const id = (await asAdmin(app, SUPER, 'post', '/clinics', { name: 'Doubtful Clinic' })).body.id;
    await asAdmin(app, SUPER, 'post', `/clinics/${id}/verification`, { doctorName: 'Dr X', registrationNumber: '123', council: 'MCI', outcome: 'REJECTED', notes: 'Not on register' }).expect(201);
    expect((await db.clinic.findUniqueOrThrow({ where: { id } })).status).toBe('PENDING');
    await asAdmin(app, SUPER, 'post', `/clinics/${id}/owner-invite`, { phone: '12345' }).expect(400);
    await asAdmin(app, SUPER, 'post', '/clinics/nope/verification', { doctorName: 'Dr X', registrationNumber: '123', council: 'MCI', outcome: 'VERIFIED' }).expect(404);
    await asAdmin(app, SUPER, 'post', '/clinics', { name: '' }).expect(400);
  });
  it('suspend blocks the doctors (no new plans) but patients keep their reminders; reactivate restores; ops cannot suspend', async () => {
    await sa();
    await addAdmin('ops@rem.test', 'OPS');
    const w = await buildWorld({ shared: true });
    const dose = await db.doseEvent.create({ data: { clinicId: w.a.clinicId, clinicPatientId: w.cp.id, visitId: w.visit.id, itemId: 'i1', scheduledTime: new Date(Date.now() + 3_600_000), entry: {} } });
    await asAdmin(app, 'ops@rem.test', 'post', `/clinics/${w.a.clinicId}/suspend`, { reason: 'fake doctor suspected' }).expect(403);
    expect(await request(createApp({ devRoutes: false })).get('/api/me').set('Cookie', w.cookies.ownerA).then((r) => r.status)).toBe(200);
    await asAdmin(app, SUPER, 'post', `/clinics/${w.a.clinicId}/suspend`, { reason: 'fake doctor suspected' }).expect(200);
    expect(await request(createApp({ devRoutes: false })).get('/api/me').set('Cookie', w.cookies.ownerA).then((r) => r.status)).toBe(401);
    expect((await db.doseEvent.findUniqueOrThrow({ where: { id: dose.id } })).status).toBe('pending');
    await asAdmin(app, SUPER, 'post', `/clinics/${w.a.clinicId}/suspend`, { reason: 'again again' }).expect(409);
    await asAdmin(app, SUPER, 'post', `/clinics/${w.a.clinicId}/owner-invite`, { phone: '9876501234' }).expect(409);
    await asAdmin(app, 'ops@rem.test', 'post', `/clinics/${w.a.clinicId}/reactivate`, { reason: 'cleared by review' }).expect(200);
    const list = (await asAdmin(app, SUPER, 'get', '/clinics?status=ACTIVE').expect(200)).body.clinics as { id: string; patients: number }[];
    expect(list.find((c) => c.id === w.a.clinicId)!.patients).toBe(1);
  });
});

describe('WhatsApp health', () => {
  beforeEach(() => addAdmin(SUPER, 'SUPER_ADMIN'));
  it('the template matrix starts as NOT_SUBMITTED; a paused template raises the alert; a language is offered only when all its templates are approved', async () => {
    const m0 = (await asAdmin(app, SUPER, 'get', '/whatsapp').expect(200)).body.templates;
    expect(m0.cells.length).toBeGreaterThan(10);
    expect(m0.cells.every((c: { status: string }) => c.status === 'NOT_SUBMITTED')).toBe(true);
    expect(m0.languages.every((l: { offered: boolean }) => !l.offered)).toBe(true);
    for (const c of m0.cells as { template: string; language: string }[]) await asAdmin(app, SUPER, 'put', '/whatsapp/templates', { template: c.template, language: c.language, status: 'APPROVED' }).expect(200);
    const m1 = (await asAdmin(app, SUPER, 'get', '/whatsapp')).body.templates;
    expect(m1.languages.every((l: { offered: boolean }) => l.offered)).toBe(true);
    expect(m1.alerts).toEqual([]);
    await asAdmin(app, SUPER, 'put', '/whatsapp/templates', { template: 'dose_reminder', language: 'hi', status: 'PAUSED' }).expect(200);
    await asAdmin(app, SUPER, 'put', '/whatsapp/templates', { template: 'partner_check', language: 'en', status: 'REJECTED', rejectionReason: 'wrong category' }).expect(200);
    const m2 = (await asAdmin(app, SUPER, 'get', '/whatsapp')).body.templates;
    expect(m2.alerts).toEqual(expect.arrayContaining([{ kind: 'template_paused', template: 'dose_reminder', language: 'hi', status: 'PAUSED' }, { kind: 'template_rejected', template: 'partner_check', language: 'en', status: 'REJECTED' }]));
    expect(m2.languages.find((l: { language: string }) => l.language === 'hi').offered).toBe(false);
    await asAdmin(app, SUPER, 'put', '/whatsapp/templates', { template: 'nope', language: 'hi', status: 'PAUSED' }).expect(404);
    expect((await db.auditLog.findFirstOrThrow({ where: { action: 'admin.whatsapp.template_status' }, orderBy: { id: 'desc' } })).metadata).toMatchObject({ from: 'APPROVED' });
  });
  it('sender quality is recorded and listed; the token reference is never returned', async () => {
    await asAdmin(app, SUPER, 'put', '/whatsapp/senders', { phoneNumberId: '1001', wabaId: 'waba1', displayName: 'Rem', qualityRating: 'GREEN', messagingTier: 'TIER_1K', status: 'active' }).expect(200);
    const body = (await asAdmin(app, SUPER, 'get', '/whatsapp')).body;
    expect(body.senders[0]).toMatchObject({ qualityRating: 'GREEN', messagingTier: 'TIER_1K' });
    expect(JSON.stringify(body)).not.toContain('tokenSecretRef');
    expect(JSON.stringify(body)).not.toContain('env:WHATSAPP_TOKEN');
  });
  it('delivery failure rate by error code and clinic, with the alert above 2% (and not on a tiny sample)', async () => {
    const w = await buildWorld({ shared: true });
    const mk = (status: 'sent' | 'delivered' | 'failed', n: number, errorCode?: string) =>
      db.message.createMany({ data: Array.from({ length: n }, () => ({ clinicId: w.a.clinicId, contactId: w.cp.id && (null as unknown as string), recipientPhoneEnc: encrypt('9000000000'), direction: 'out' as const, side: 'patient' as const, language: 'en' as const, status, errorCode })) });
    await mk('delivered', 3);
    await mk('failed', 1, '131026');
    expect((await asAdmin(app, SUPER, 'get', '/whatsapp')).body.delivery.alert).toBe(false); // 4 messages: too few to alert
    await mk('delivered', 40);
    await mk('failed', 4, '131047');
    const d = (await asAdmin(app, SUPER, 'get', '/whatsapp')).body.delivery;
    expect(d).toMatchObject({ attempted: 49, failed: 5, alert: true });
    expect(d.byErrorCode).toEqual([{ code: '131047', count: 4 }, { code: '131026', count: 1 }]);
    expect(d.byClinic[0]).toMatchObject({ clinicId: w.a.clinicId, failed: 5 });
  });
});

describe('system health', () => {
  it('reports scheduler lag, outbox backlog and age, webhook errors and the worker heartbeat; each problem is an alert', async () => {
    const now = new Date();
    const ago = (m: number) => new Date(now.getTime() - m * 60_000);
    const quiet = await systemHealth(now);
    expect(quiet.alerts.map((a) => a.kind)).toEqual(['worker_silent']); // nothing has beaten yet
    await workerBeat();
    expect((await systemHealth(now)).alerts).toEqual([]);

    const w = await buildWorld({ shared: true });
    await db.reminderGroup.create({ data: { clinicId: w.a.clinicId, clinicPatientId: w.cp.id, scheduledAt: ago(12), nextActionAt: ago(10) } });
    await db.message.create({ data: { clinicId: w.a.clinicId, recipientPhoneEnc: encrypt('9000000000'), direction: 'out', side: 'patient', language: 'en', status: 'queued', notBefore: ago(8) } });
    await db.webhookEvent.create({ data: { payloadEnc: encrypt('{}'), externalId: 'e1', receivedAt: ago(3) } });
    await db.webhookEvent.create({ data: { payloadEnc: encrypt('{}'), externalId: 'e2', processedAt: now, error: 'Error', attempts: 5 } });
    const h = await systemHealth(new Date(now.getTime() + 90_000));
    expect(h.scheduler.lagSeconds).toBeGreaterThanOrEqual(600);
    expect(h.outbox).toMatchObject({ queued: 1 });
    expect(h.outbox.oldestSeconds).toBeGreaterThanOrEqual(480);
    expect(h.webhook).toMatchObject({ backlog: 1, errors24h: 1, parked24h: 1 });
    expect(h.worker.ageSeconds).toBeGreaterThanOrEqual(89);
    expect(h.alerts.map((a) => a.kind).sort()).toEqual(['outbox_backlog', 'scheduler_lag', 'webhook_parked', 'worker_silent']);
  });
});

describe('P0 board and the on-call log', () => {
  beforeEach(() => addAdmin(SUPER, 'SUPER_ADMIN'));
  it('lists only unacknowledged, unresolved P0s with clinic, age, level and clinic phone, and nothing else', async () => {
    const w = await buildWorld({ shared: true });
    await db.clinic.update({ where: { id: w.a.clinicId }, data: { phone: '04023456789' } });
    const mk = (over: object, text = 'chest pain PHIFLAG') => addFlag({ kind: 'emergency', priority: 'P0', clinicId: w.a.clinicId, clinicPatientId: w.cp.id, text, ...over });
    const open = await mk({});
    await db.flag.update({ where: { id: open.id }, data: { createdAt: new Date(Date.now() - 20 * 60_000), escalationLevel: 3 } });
    const acked = await mk({});
    await db.flag.update({ where: { id: acked.id }, data: { acknowledgedAt: new Date() } });
    await addFlag({ kind: 'question', clinicId: w.a.clinicId, text: 'a question' }); // not P0
    await db.opsEscalation.create({ data: { clinicId: w.a.clinicId, flagId: open.id, afterHours: true } });
    const board = (await asAdmin(app, SUPER, 'get', '/safety').expect(200)).body;
    expect(board.open).toHaveLength(1);
    expect(Object.keys(board.open[0]).sort()).toEqual(['afterHours', 'ageMinutes', 'clinic', 'clinicId', 'clinicPhone', 'escalationLevel', 'flagId', 'lastAction', 'onCallRaised']);
    expect(board.open[0]).toMatchObject({ clinicPhone: '04023456789', escalationLevel: 3, onCallRaised: true, afterHours: true });
    expect(board.open[0].ageMinutes).toBeGreaterThanOrEqual(20);
    expect(JSON.stringify(board)).not.toContain('PHIFLAG');

    await asAdmin(app, SUPER, 'post', `/safety/${open.id}/actions`, { kind: 'called_no_answer', note: 'rang twice' }).expect(201);
    await asAdmin(app, SUPER, 'post', `/safety/${open.id}/actions`, { kind: 'called_reached', note: 'doctor is on it' }).expect(201);
    const after = (await asAdmin(app, SUPER, 'get', '/safety')).body;
    expect(after.open[0].lastAction.kind).toBe('called_reached');
    expect(after.log.map((l: { kind: string }) => l.kind)).toEqual(['called_reached', 'called_no_answer']);
    expect(after.log[0]).toMatchObject({ by: 'SUPER_ADMIN root', note: 'doctor is on it' });
    // acknowledging at the clinic takes it off the board
    await db.flag.update({ where: { id: open.id }, data: { acknowledgedAt: new Date() } });
    expect((await asAdmin(app, SUPER, 'get', '/safety')).body.open).toHaveLength(0);
  });
  it('a log entry needs a real P0 flag', async () => {
    const w = await buildWorld({ shared: true });
    const q = await db.flag.findFirstOrThrow({ where: { clinicId: w.a.clinicId } });
    await asAdmin(app, SUPER, 'post', `/safety/${q.id}/actions`, { kind: 'other', note: '' }).expect(404);
    await asAdmin(app, SUPER, 'post', '/safety/nope/actions', { kind: 'bad' }).expect(400);
  });
});

describe('usage metering and cost', () => {
  it('rolls outbound messages up by cost category, counts distinct active patients, skips mock and failed, and is idempotent', async () => {
    const w = await buildWorld({ shared: true });
    const base = { clinicId: w.a.clinicId, recipientPhoneEnc: encrypt('9000000000'), direction: 'out' as const, side: 'patient' as const, language: 'en' as const };
    const row = (o: object) => db.message.create({ data: { ...base, status: 'sent', clinicPatientId: w.cp.id, ...o } });
    await row({ kind: 'template', templateName: 'dose_reminder' });
    await row({ kind: 'template', templateName: 'dose_reminder' });
    await row({ kind: 'text' });
    await row({ kind: 'template', class: 'otp' });
    await row({ kind: 'template', mock: true });
    await row({ kind: 'text', status: 'failed' });
    await row({ kind: 'text', pricingCategory: 'utility' });
    const rates = { utility: 13, service: 10, auth: 20 };
    await rollupUsage(new Date(), rates);
    await rollupUsage(new Date(), rates);
    const recs = await db.usageRecord.findMany({ where: { clinicId: w.a.clinicId } });
    const q = (m: string) => Number(recs.find((r) => r.metric === m)?.quantity ?? 0);
    expect({ utility: q('WA_UTILITY'), service: q('WA_SERVICE'), auth: q('WA_AUTH'), active: q('ACTIVE_PATIENTS'), visits: q('VISITS') }).toEqual({ utility: 3, service: 2, auth: 1, active: 1, visits: 1 });
    expect(Number(recs.find((r) => r.metric === 'WA_UTILITY')!.costEstimatePaise)).toBe(39);

    await addAdmin(SUPER, 'SUPER_ADMIN');
    const rep = (await asAdmin(app, SUPER, 'get', '/usage?days=7').expect(200)).body;
    expect(rep.rows).toHaveLength(1);
    expect(rep.rows[0]).toMatchObject({ clinicId: w.a.clinicId, utility: 3, service: 2, auth: 1, activePatients: 1 });
    expect(rep.rows[0].costPaise).toBeGreaterThan(0);
  });
  it('flags a clinic whose cost per active patient is above 20 rupees a month', async () => {
    const w = await buildWorld({ shared: true });
    await db.usageRecord.create({ data: { clinicId: w.a.clinicId, day: new Date(), metric: 'WA_UTILITY', quantity: 200, costEstimatePaise: 2600 } });
    await db.message.create({ data: { clinicId: w.a.clinicId, clinicPatientId: w.cp.id, recipientPhoneEnc: encrypt('9000000000'), direction: 'out', side: 'patient', language: 'en', status: 'sent' } });
    await addAdmin(SUPER, 'SUPER_ADMIN');
    const rep = (await asAdmin(app, SUPER, 'get', '/usage')).body;
    expect(rep.rows[0]).toMatchObject({ activePatients: 1, costPerActivePatientPaise: 2600, overBudget: true });
  });
});

describe('feature flags', () => {
  it('resolves clinic override, then global row, then the default; a null clears an override; unknown keys are refused', async () => {
    await addAdmin(SUPER, 'SUPER_ADMIN');
    await addAdmin('ops@rem.test', 'OPS');
    const w = await buildWorld({ shared: true });
    expect(await isFeatureEnabled('voice_reminders', w.a.clinicId)).toBe(false); // default
    await asAdmin(app, SUPER, 'put', '/feature-flags', { key: 'voice_reminders', enabled: true }).expect(200);
    expect(await isFeatureEnabled('voice_reminders', w.a.clinicId)).toBe(true); // global
    await asAdmin(app, SUPER, 'put', '/feature-flags', { key: 'voice_reminders', clinicId: w.a.clinicId, enabled: false }).expect(200);
    expect(await isFeatureEnabled('voice_reminders', w.a.clinicId)).toBe(false); // clinic override
    expect(await isFeatureEnabled('voice_reminders', w.b.clinicId)).toBe(true);
    const listed = (await asAdmin(app, 'ops@rem.test', 'get', '/feature-flags').expect(200)).body.flags.find((f: { key: string }) => f.key === 'voice_reminders');
    expect(listed).toMatchObject({ global: true, clinics: [{ clinicId: w.a.clinicId, enabled: false }] });
    await asAdmin(app, SUPER, 'put', '/feature-flags', { key: 'voice_reminders', clinicId: w.a.clinicId, enabled: null }).expect(200);
    expect(await isFeatureEnabled('voice_reminders', w.a.clinicId)).toBe(true);
    await asAdmin(app, SUPER, 'put', '/feature-flags', { key: 'voice_reminders', enabled: null }).expect(200);
    expect(await isFeatureEnabled('voice_reminders', w.a.clinicId)).toBe(false);
    await asAdmin(app, SUPER, 'put', '/feature-flags', { key: 'made_up', enabled: true }).expect(400);
    await asAdmin(app, 'ops@rem.test', 'put', '/feature-flags', { key: 'llm_parser', enabled: false }).expect(403);
    const audited = await db.auditLog.findMany({ where: { action: 'admin.flag.set' }, orderBy: { id: 'asc' } });
    expect(audited[1].metadata).toMatchObject({ from: null, to: false, scope: 'clinic' });
  });
});

describe('audit viewer', () => {
  it('pages newest first, filters, names admins by email, and shows no raw text values', async () => {
    await addAdmin(SUPER, 'SUPER_ADMIN');
    const w = await buildWorld({ shared: true });
    await db.auditLog.create({ data: { actorType: 'USER', actorId: w.a.user.id, clinicId: w.a.clinicId, action: 'patient.read', targetType: 'ClinicPatient', targetId: w.cp.id, metadata: { phoneRevealed: true, note: 'call 9876543210 about Ramesh', count: 2, nested: { x: 1 } } } });
    const r = (await asAdmin(app, SUPER, 'get', '/audit?action=patient.read').expect(200)).body;
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ action: 'patient.read', clinic: 'Dr. Alpha Clinic', actor: w.a.user.id });
    expect(r.rows[0].metadata).toMatchObject({ phoneRevealed: true, count: 2 });
    expect(r.rows[0].metadata.nested).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('9876543210');
    for (let i = 0; i < 4; i++) await asAdmin(app, SUPER, 'get', '/me');
    const p1 = (await asAdmin(app, SUPER, 'get', '/audit?actorType=ADMIN&limit=2')).body;
    expect(p1.rows).toHaveLength(2);
    expect(p1.rows[0].actor).toBe(SUPER);
    const p2 = (await asAdmin(app, SUPER, 'get', `/audit?actorType=ADMIN&limit=2&before=${p1.next}`)).body;
    expect(Number(p2.rows[0].id)).toBeLessThan(Number(p1.next));
  });
  it('the console never edits or deletes audit rows (the table refuses it)', async () => {
    await addAdmin(SUPER, 'SUPER_ADMIN');
    await asAdmin(app, SUPER, 'get', '/me');
    await expect(db.auditLog.deleteMany({})).rejects.toThrow();
  });
});

describe('DPDP request queue', () => {
  const mk = async (kind: 'ACCESS' | 'ERASURE', status: 'RECEIVED' | 'IN_PROGRESS' = 'RECEIVED', dueMs = 7 * 86_400_000) => {
    const w = await buildWorld({ shared: true });
    return db.dataRequest.create({ data: { contactId: (await db.contact.findFirstOrThrow()).id, clinicId: w.a.clinicId, kind, channel: 'whatsapp', status, dueAt: new Date(Date.now() + dueMs) } });
  };
  it('lists status, due date and overdue; moves along the allowed steps only; an erasure can be held or rejected but never completed here', async () => {
    await addAdmin(SUPER, 'SUPER_ADMIN');
    const access = await mk('ACCESS', 'RECEIVED', -1000);
    const erasure = await mk('ERASURE');
    const list = (await asAdmin(app, SUPER, 'get', '/data-requests?open=true').expect(200)).body.requests as { id: string; overdue: boolean; next: string[]; clinic: string }[];
    expect(list.find((x) => x.id === access.id)).toMatchObject({ overdue: true, clinic: 'Dr. Alpha Clinic' });
    expect(Object.keys(list[0]).sort()).toEqual(['ackDueAt', 'channel', 'clinic', 'completedAt', 'dueAt', 'handledBy', 'id', 'kind', 'next', 'note', 'overdue', 'receivedAt', 'status']);
    await asAdmin(app, SUPER, 'patch', `/data-requests/${access.id}`, { status: 'COMPLETED' }).expect(409); // RECEIVED -> COMPLETED skips verification
    await asAdmin(app, SUPER, 'patch', `/data-requests/${access.id}`, { status: 'VERIFIED' }).expect(200);
    await asAdmin(app, SUPER, 'patch', `/data-requests/${access.id}`, { status: 'COMPLETED', note: 'Records sent to the patient' }).expect(200);
    expect(await db.dataRequest.findUniqueOrThrow({ where: { id: access.id } })).toMatchObject({ status: 'COMPLETED', resolutionNote: 'Records sent to the patient' });
    await asAdmin(app, SUPER, 'patch', `/data-requests/${access.id}`, { status: 'REJECTED' }).expect(409); // finished
    await asAdmin(app, SUPER, 'patch', `/data-requests/${erasure.id}`, { status: 'COMPLETED' }).expect(409);
    await asAdmin(app, SUPER, 'patch', `/data-requests/${erasure.id}`, { status: 'IN_PROGRESS' }).expect(409);
    await asAdmin(app, SUPER, 'patch', `/data-requests/${erasure.id}`, { status: 'LEGAL_HOLD', note: 'Clinic record-keeping duty' }).expect(200);
    await asAdmin(app, SUPER, 'patch', `/data-requests/${erasure.id}`, { status: 'VERIFIED' }).expect(200);
    await asAdmin(app, SUPER, 'patch', '/data-requests/nope', { status: 'VERIFIED' }).expect(404);
  });
});

describe('admin users', () => {
  it('create, change role, deactivate; never your own row; a deactivated admin is out at once', async () => {
    const me = await addAdmin(SUPER, 'SUPER_ADMIN');
    const id = (await asAdmin(app, SUPER, 'post', '/admins', { email: 'New@Rem.test', name: 'New Person', role: 'SUPPORT' }).expect(201)).body.id;
    expect((await db.adminUser.findUniqueOrThrow({ where: { id } })).email).toBe('new@rem.test');
    await asAdmin(app, SUPER, 'post', '/admins', { email: 'new@rem.test', name: 'Dup', role: 'OPS' }).expect(409);
    await asAdmin(app, 'new@rem.test', 'get', '/clinics').expect(200);
    await asAdmin(app, 'new@rem.test', 'get', '/admins').expect(403);
    await asAdmin(app, SUPER, 'patch', `/admins/${me.id}`, { active: false }).expect(409);
    await asAdmin(app, SUPER, 'patch', `/admins/${id}`, { role: 'OPS' }).expect(200);
    await asAdmin(app, 'new@rem.test', 'get', '/safety').expect(200);
    await asAdmin(app, SUPER, 'patch', `/admins/${id}`, { active: false }).expect(200);
    await asAdmin(app, 'new@rem.test', 'get', '/safety').expect(401);
    await asAdmin(app, SUPER, 'patch', '/admins/nope', { active: false }).expect(404);
    await asAdmin(app, SUPER, 'patch', `/admins/${id}`, {}).expect(400);
  });
});

describe('lint: no decrypt path and no patient-data module in admin code', () => {
  const lint = async (code: string, filePath: string) => (await new ESLint().lintText(code, { filePath }))[0].messages.map((m) => m.ruleId);
  it.each([
    ["import { decrypt } from '../crypto';", 'server/admin/probe.ts'],
    ["import { patientName } from '../people';", 'server/admin/probe.ts'],
    ["import { decryptItems } from '../helpers';", 'server/http/admin/probe.ts'],
    ["import { db } from '../../db';", 'server/http/admin/probe.ts'],
  ])('rejects %s in %s', async (code, file) => {
    expect(await lint(`${code}\nexport const x = 1;\n`, file)).toContain('no-restricted-imports');
  });
  it('still allows the db in an admin service and lookupHash from crypto', async () => {
    expect(await lint("import { db } from '../db';\nimport { lookupHash } from '../crypto';\nexport const x = [db, lookupHash];\n", 'server/admin/probe.ts')).toEqual([]);
  });
});

describe('the admin app is isolated', () => {
  it('createAdminApp can be built from the environment without throwing', () => {
    expect(() => createAdminApp()).not.toThrow();
  });
});
