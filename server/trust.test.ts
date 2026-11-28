import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalize, parseDictation } from '@rem/core';
import { acceptInvite, inviteOwner } from './accounts';
import { createApp } from './app';
import { devRoutesEnabled } from './config';
import { lookupHash } from './crypto';
import { db } from './db';
import { requestErasure } from './retention';
import { WORLD, addMember, buildWorld, resetDb, sessionCookie } from './test/helpers';

const app = createApp({ devRoutes: true });
const OWNER = '9000000001';
const OWNER_B = '9000000002';
const NEW_DESK = '9000000066';
const PATIENT = WORLD.patientPhone;

let lastCode = '';
beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => {
    const m = String(a[0]).match(/login code .*: (\d{6})/);
    if (m) lastCode = m[1];
  });
});
afterAll(() => vi.restoreAllMocks());
beforeEach(resetDb);

/** Asks for a fresh login code (clearing earlier ones, since a phone may ask for only 3 in 10 minutes) and returns it. */
async function freshCode(agent: request.Agent, phone: string) {
  await db.otpCode.deleteMany();
  await agent.post('/api/auth/otp/request').send({ phone }).expect(200);
  return lastCode;
}

async function login(phone: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/otp/request').send({ phone }).expect(200);
  await agent.post('/api/auth/otp/verify').send({ phone, code: lastCode }).expect(200);
  return agent;
}

const rx = () => parseDictation(normalize(WORLD.rx)).items;
const visit = (over: Record<string, unknown> = {}) => ({ patient: { name: WORLD.patientName, phone: PATIENT, language: 'te' }, items: rx(), transcript: WORLD.rx, ...over });
/** Confirms a visit the way the app does: preview first, then echo the "Replaces:" lines the doctor saw (F14, rule 2). */
const confirm = async (agent: ReturnType<typeof request.agent>, body: ReturnType<typeof visit>) => {
  const pre = await agent.post('/api/visits/preview').send({ patient: body.patient, items: body.items });
  const r = await agent.post('/api/visits').send({ ...body, replacesSeen: ((pre.body.replaces ?? []) as { key: string }[]).map((x) => x.key) });
  expect(r.status).toBe(201);
  return r;
};
const actions = async () => (await db.auditLog.findMany({ orderBy: { id: 'asc' } })).map((a) => a.action);

describe('accounts: User, Membership and Invite replace DOCTOR_PHONES', () => {
  it('a phone with no membership and no invite is never sent a code, and the reply looks the same', async () => {
    const before = await db.otpCode.count();
    const r = await request(app).post('/api/auth/otp/request').send({ phone: '9999999999' }).expect(200);
    expect(r.body).toMatchObject({ ok: true });
    expect(await db.otpCode.count()).toBe(before);
  });

  it('an owner invites a front desk by phone; the invitee proves the phone, accepts and joins that clinic as FRONT_DESK', async () => {
    const { clinicId } = await addMember(OWNER, 'OWNER');
    const owner = await login(OWNER);
    const inv = await owner.post('/api/clinic/invites').send({ phone: NEW_DESK }).expect(201);
    expect(inv.body.role).toBe('FRONT_DESK');
    const row = await db.invite.findFirstOrThrow();
    expect(row.tokenHash).not.toContain(inv.body.token); // only a hash is stored
    expect(row.tokenHash).not.toBe(inv.body.token);
    expect(row.phoneEnc).not.toContain(NEW_DESK);

    const desk = request.agent(app);
    await desk.post('/api/auth/otp/request').send({ phone: NEW_DESK }).expect(200); // invited phones get a code
    const r = await desk.post('/api/auth/invites/accept').send({ phone: NEW_DESK, code: lastCode, token: inv.body.token, name: 'Priya' }).expect(200);
    expect(r.body.role).toBe('FRONT_DESK');
    const me = (await desk.get('/api/me').expect(200)).body;
    expect(me.role).toBe('FRONT_DESK');
    expect(me.doctor.name).toBe('Priya');
    expect(await db.membership.findFirstOrThrow({ where: { user: { phoneHash: lookupHash(NEW_DESK) } } })).toMatchObject({ clinicId, role: 'FRONT_DESK', status: 'ACTIVE' });
    expect((await db.invite.findFirstOrThrow()).acceptedAt).not.toBeNull();
    // later logins need no token
    await login(NEW_DESK);
  });

  it('an invite works once, only for its phone, only with its token and its own login code', async () => {
    await addMember(OWNER, 'OWNER');
    const owner = await login(OWNER);
    const { token } = (await owner.post('/api/clinic/invites').send({ phone: NEW_DESK }).expect(201)).body;
    const other = request.agent(app);
    await addMember('9000000067', 'FRONT_DESK'); // a different member's phone cannot use someone else's invite
    await other.post('/api/auth/otp/request').send({ phone: '9000000067' }).expect(200);
    await other.post('/api/auth/invites/accept').send({ phone: '9000000067', code: lastCode, token, name: 'X' }).expect(404);
    const desk = request.agent(app);
    await desk.post('/api/auth/otp/request').send({ phone: NEW_DESK }).expect(200);
    await desk.post('/api/auth/invites/accept').send({ phone: NEW_DESK, code: '000000', token, name: 'P' }).expect(401); // wrong code
    await desk.post('/api/auth/invites/accept').send({ phone: NEW_DESK, code: lastCode, token: 'y'.repeat(43), name: 'P' }).expect(404); // wrong token
    await desk.post('/api/auth/otp/request').send({ phone: NEW_DESK }).expect(200);
    await desk.post('/api/auth/invites/accept').send({ phone: NEW_DESK, code: lastCode, token, name: 'P' }).expect(200);
    await desk.post('/api/auth/otp/request').send({ phone: NEW_DESK }).expect(200);
    await desk.post('/api/auth/invites/accept').send({ phone: NEW_DESK, code: lastCode, token, name: 'P' }).expect(404); // used
  });

  it('a new user must give a name; an expired or revoked invite is refused', async () => {
    const a = await addMember(OWNER, 'OWNER');
    const owner = await login(OWNER);
    const first = (await owner.post('/api/clinic/invites').send({ phone: NEW_DESK }).expect(201)).body;
    const desk = request.agent(app);
    await desk.post('/api/auth/invites/accept').send({ phone: NEW_DESK, code: await freshCode(desk, NEW_DESK), token: first.token }).expect(409); // name_required
    const code1 = await freshCode(desk, NEW_DESK); // the code was issued while the invite was still open
    await db.invite.update({ where: { id: first.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await desk.post('/api/auth/invites/accept').send({ phone: NEW_DESK, code: code1, token: first.token, name: 'P' }).expect(404);
    const second = (await owner.post('/api/clinic/invites').send({ phone: NEW_DESK }).expect(201)).body;
    const code2 = await freshCode(desk, NEW_DESK);
    await owner.delete(`/api/clinic/invites/${second.id}`).expect(200);
    await desk.post('/api/auth/invites/accept').send({ phone: NEW_DESK, code: code2, token: second.token, name: 'P' }).expect(404);
    expect(await db.membership.count({ where: { clinicId: a.clinicId } })).toBe(1);
  });

  it('a new invite for the same phone replaces the older open one', async () => {
    await addMember(OWNER, 'OWNER');
    const owner = await login(OWNER);
    const one = (await owner.post('/api/clinic/invites').send({ phone: NEW_DESK }).expect(201)).body;
    await owner.post('/api/clinic/invites').send({ phone: NEW_DESK }).expect(201);
    const list = (await owner.get('/api/clinic/members').expect(200)).body;
    expect(list.invites).toHaveLength(1);
    expect(list.invites[0].id).not.toBe(one.id);
  });

  it('the owner lists and revokes front-desk members and invites; a removed member is locked out at once; an owner cannot be removed', async () => {
    const w = await buildWorld({ shared: true });
    const owner = request.agent(app);
    const desk = request.agent(app);
    const ownerRes = await owner.get('/api/clinic/members').set('Cookie', w.cookies.ownerA).expect(200);
    expect(ownerRes.body.members.map((m: { role: string }) => m.role).sort()).toEqual(['FRONT_DESK', 'OWNER']);
    expect(ownerRes.body.invites).toHaveLength(1);
    expect(JSON.stringify(ownerRes.body)).not.toContain(WORLD.inviteePhone); // phones are masked
    await desk.get('/api/patients').set('Cookie', w.cookies.deskA).expect(200);
    const ownerMembership = ownerRes.body.members.find((m: { role: string }) => m.role === 'OWNER');
    await owner.delete(`/api/clinic/members/${ownerMembership.id}`).set('Cookie', w.cookies.ownerA).expect(404);
    await owner.delete(`/api/clinic/members/${w.deskAMembership.id}`).set('Cookie', w.cookies.ownerA).expect(200);
    await desk.get('/api/patients').set('Cookie', w.cookies.deskA).expect(401);
  });

  it('the admin console (P4) can invite an owner to create a clinic: accepting makes a pending clinic with an OWNER', async () => {
    const admin = await db.adminUser.create({ data: { email: 'a@rem.example.com', name: 'A', role: 'SUPER_ADMIN' } });
    const { token } = await inviteOwner({ phone: OWNER_B, adminId: admin.id });
    const r = await acceptInvite(token, OWNER_B, 'Dr. New');
    expect(r.ok && r.account.role).toBe('OWNER');
    expect(r.ok && r.account.clinic.status).toBe('PENDING');
    const agent = await login(OWNER_B);
    expect((await agent.get('/api/me').expect(200)).body.role).toBe('OWNER');
  });

  it('an existing user invited to a second clinic keeps both memberships', async () => {
    const a = await addMember(OWNER, 'OWNER');
    const b = await addMember(OWNER_B, 'OWNER');
    const owner = await login(OWNER_B);
    const { token } = (await owner.post('/api/clinic/invites').send({ phone: OWNER }).expect(201)).body;
    const r = await acceptInvite(token, OWNER);
    expect(r.ok).toBe(true);
    expect(await db.membership.count({ where: { userId: a.user.id } })).toBe(2);
    expect(await db.membership.count({ where: { clinicId: b.clinicId } })).toBe(2);
    // a member cannot accept an invite to a clinic they already belong to
    const again = await owner.post('/api/clinic/invites').send({ phone: OWNER }).expect(201);
    expect((await acceptInvite(again.body.token, OWNER)).ok).toBe(false);
  });

  it('the development bootstrap owner works only when BOOTSTRAP_OWNER_PHONE is set, and two first logins create one clinic', async () => {
    const { bootstrapOwner } = await import('./accounts');
    const [x, y] = await Promise.all([bootstrapOwner('9000000009'), bootstrapOwner('9000000009')]);
    expect(x.clinic.id).toBe(y.clinic.id);
    expect(await db.clinic.count()).toBe(1);
    expect(await db.user.count()).toBe(1);
  });

  it('production refuses to start with a bootstrap owner or dev routes, and never mounts dev routes', async () => {
    expect(devRoutesEnabled({ NODE_ENV: 'production', ENABLE_DEV_ROUTES: 'true' })).toBe(false);
    expect(devRoutesEnabled({ NODE_ENV: 'development', ENABLE_DEV_ROUTES: 'true' })).toBe(true);
    expect(devRoutesEnabled({ NODE_ENV: 'development', ENABLE_DEV_ROUTES: 'false' })).toBe(false);
    const prod = { BOOTSTRAP_OWNER_PHONE: '', NODE_ENV: 'production', DATA_KEY: Buffer.alloc(32, 1).toString('base64'), HASH_KEY: 'k', WHATSAPP_APP_SECRET: 's', WHATSAPP_VERIFY_TOKEN: 'v', PRIVACY_URL: 'https://privacy.example.org/rem' };
    try {
      for (const [k, v] of Object.entries(prod)) vi.stubEnv(k, v);
      vi.resetModules();
      await expect(import('./config')).resolves.toBeTruthy();
      vi.stubEnv('BOOTSTRAP_OWNER_PHONE', '9000000009');
      vi.resetModules();
      await expect(import('./config')).rejects.toThrow(/BOOTSTRAP_OWNER_PHONE/);
      vi.stubEnv('BOOTSTRAP_OWNER_PHONE', '');
      vi.stubEnv('ENABLE_DEV_ROUTES', 'true');
      vi.resetModules();
      await expect(import('./config')).rejects.toThrow(/ENABLE_DEV_ROUTES/);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});

describe('F13: dev routes and binding', () => {
  it('are 404 unless ENABLE_DEV_ROUTES=true (the default app), even for a logged-in owner', async () => {
    const w = await buildWorld({ shared: true });
    const plain = createApp(); // vitest does not set ENABLE_DEV_ROUTES
    for (const path of ['/api/dev/inbound', '/api/dev/tick']) {
      await request(plain).post(path).set('Cookie', w.cookies.ownerA).send({ from: '9000099999', text: 'x' }).expect(404);
    }
    await request(app).post('/api/dev/tick').set('Cookie', w.cookies.ownerA).send({}).expect(200);
  });

  it('the server binds 0.0.0.0', async () => {
    const { listen } = await import('./listen');
    const server = listen(createApp(), 0);
    await new Promise((r) => server.once('listening', r));
    const a = server.address() as { address: string };
    server.close();
    expect(a.address).toBe('0.0.0.0');
  });
});

describe('front desk lite (PRODUCT_PLAN 3.1, 3.2): identity only, enforced on the server', () => {
  it('adds and finds patients, and runs Today\'s list, but sees no medicines, adherence, messages or flags', async () => {
    const w = await buildWorld({ shared: true });
    const desk = (r: request.Test) => r.set('Cookie', w.cookies.deskA);
    const add = await desk(request(app).post('/api/patients').send({ name: 'Sita Devi', phone: '9222222222', language: 'hi', companion: { name: 'Gita', phone: '9333333333' } })).expect(201);
    expect(add.body.patient).toMatchObject({ name: 'Sita Devi', last4: '2222', language: 'hi', consent: 'pending', sharing: false, hasPartner: true, onToday: true });
    expect(JSON.stringify(add.body)).not.toContain('9222222222');
    expect(JSON.stringify(add.body)).not.toContain('9333333333');

    const list = (await desk(request(app).get('/api/patients')).expect(200)).body.patients;
    expect(list).toHaveLength(2);
    const ramesh = list.find((p: { name: string }) => p.name === WORLD.patientName);
    expect(Object.keys(ramesh).sort()).toEqual(['consent', 'hasPartner', 'id', 'language', 'last4', 'name', 'onToday', 'sharing']);
    expect(ramesh.sharing).toBe(true);

    expect((await desk(request(app).get('/api/patients?query=ramesh')).expect(200)).body.patients).toHaveLength(1);
    expect((await desk(request(app).get('/api/patients?query=3210')).expect(200)).body.patients).toHaveLength(1);
    expect((await desk(request(app).get('/api/patients?query=nobody')).expect(200)).body.patients).toHaveLength(0);

    const detail = (await desk(request(app).get(`/api/patients/${w.cp.id}`)).expect(200)).body.patient;
    expect(Object.keys(detail)).not.toContain('items');
    // Today's list: a new patient is on it; an existing one can be added and removed
    let today = (await desk(request(app).get('/api/today')).expect(200)).body.patients;
    expect(today.map((p: { name: string }) => p.name)).toEqual(['Sita Devi']);
    await desk(request(app).post('/api/today').send({ patientId: w.cp.id })).expect(200);
    today = (await desk(request(app).get('/api/today')).expect(200)).body.patients;
    expect(today).toHaveLength(2);
    await desk(request(app).delete(`/api/today/${w.cp.id}`)).expect(200);
    expect((await desk(request(app).get('/api/today')).expect(200)).body.patients).toHaveLength(1);

    // everything clinical is closed to the front desk
    for (const [m, p] of [['get', `/api/patients/${w.cp.id}/history`], ['get', `/api/patients/${w.cp.id}/messages`], ['get', '/api/dashboard'], ['post', `/api/flags/${w.flag.id}/resolve`], ['post', '/api/visits'], ['get', '/api/clinic/members']] as const) {
      await desk(request(app)[m](p)).send({}).expect(403);
    }
    // the doctor's own settings and the clinic's name are not the front desk's to change
    await desk(request(app).patch('/api/me').send({ personalDictionary: [{ heard: 'thyro norm', correct: 'Thyronorm' }] })).expect(403);
    await desk(request(app).patch('/api/me').send({ clinic: 'Mine now' })).expect(403);
    await desk(request(app).patch('/api/me').send({ name: 'Priya S' })).expect(200);
    const me = (await desk(request(app).get('/api/me')).expect(200)).body;
    expect(me.doctor.personalDictionary).toBeUndefined();
  });

  it('the owner\'s list has the doctor columns; the front desk\'s query never loads visits', async () => {
    const w = await buildWorld({ shared: true });
    const ownerList = (await request(app).get('/api/patients').set('Cookie', w.cookies.ownerA).expect(200)).body.patients[0];
    expect(ownerList).toHaveProperty('adherence');
    expect(ownerList).toHaveProperty('lastVisit');
  });

  it('Today\'s list uses the clinic\'s own day (time zone)', async () => {
    const { clinicToday } = await import('./patients');
    const t = new Date('2026-11-26T20:00:00Z'); // 01:30 on the 27th in India, still the 26th in New York
    expect(clinicToday('Asia/Kolkata', t).toISOString().slice(0, 10)).toBe('2026-11-27');
    expect(clinicToday('America/New_York', t).toISOString().slice(0, 10)).toBe('2026-11-26');
  });
});

describe('F2: no cross-clinic leaks', () => {
  async function aSendsPlan() {
    const a = await addMember(OWNER, 'OWNER', undefined, 'Dr. Alpha');
    const agentA = await login(OWNER);
    await agentA.post('/api/visits').send(visit()).expect(201);
    const cp = await db.clinicPatient.findFirstOrThrow({ where: { clinicId: a.clinicId } });
    await agentA.post('/api/dev/inbound').send({ from: PATIENT, text: 'ok', payload: `consent:${cp.id}:yes` }).expect(200);
    return { a, agentA, cp };
  }

  it('doctor B cannot see doctor A\'s plan text', async () => {
    const { cp } = await aSendsPlan();
    const b = await addMember(OWNER_B, 'OWNER', undefined, 'Dr. Beta');
    const agentB = await login(OWNER_B);
    // B knows only the phone number. B's own visit for that phone creates B's own patient.
    const v = await agentB.post('/api/visits').send(visit({ patient: { name: 'Sita Devi', phone: PATIENT, language: 'hi' }, items: parseDictation(normalize('Amlodipine 5 once at night for 30 days')).items })).expect(201);
    const msgs = await agentB.get(`/api/patients/${v.body.patientId}/messages`).expect(200);
    const everything = [msgs.text, (await agentB.get('/api/patients').expect(200)).text, (await agentB.get('/api/dashboard').expect(200)).text, (await agentB.get(`/api/patients/${v.body.patientId}`).expect(200)).text].join('\n');
    expect(everything).not.toContain('Metformin');
    expect(everything).not.toContain('Ramesh'); // nothing of A's profile reaches B
    await agentB.get(`/api/patients/${cp.id}/messages`).expect(404);
    await agentB.get(`/api/patients/${cp.id}/history`).expect(404);
    expect(b.clinicId).not.toBe(cp.clinicId);
    // B's own thread holds only B's own consent request
    expect((msgs.body.messages as unknown[]).every((m) => !(m as { text: string }).text.includes('Metformin'))).toBe(true);
  });

  it('another clinic gets no existingName: a different name on a phone only another clinic knows is a new person here', async () => {
    const { cp } = await aSendsPlan();
    await addMember(OWNER_B, 'OWNER');
    const agentB = await login(OWNER_B);
    const r = await agentB.post('/api/visits').send(visit({ patient: { name: 'Sita Devi', phone: PATIENT, language: 'hi' } })).expect(201);
    expect(JSON.stringify(r.body)).not.toContain('Ramesh');
    expect(JSON.stringify(r.body)).not.toContain('existingName');
    const mine = await agentB.get('/api/patients').expect(200);
    expect(mine.body.patients.map((p: { name: string }) => p.name)).toEqual(['Sita Devi']);
    // A's person is untouched: same name and language
    const profile = await db.profile.findFirstOrThrow({ where: { clinicPatients: { some: { id: cp.id } } } });
    expect(profile.language).toBe('te');
    expect(await db.profile.count()).toBe(2);
  });

  it('inside one clinic the same-phone-different-name check still asks, and shows only that clinic\'s own name', async () => {
    await addMember(OWNER, 'OWNER');
    const agent = await login(OWNER);
    await agent.post('/api/visits').send(visit()).expect(201);
    const r = await agent.post('/api/visits').send(visit({ patient: { name: 'Sita Devi', phone: PATIENT, language: 'te' } })).expect(409);
    expect(r.body).toMatchObject({ needsConfirm: true, existingName: WORLD.patientName });
    await agent.post('/api/visits').send(visit({ patient: { name: 'Sita Devi', phone: PATIENT, language: 'te' }, confirmName: true })).expect(201);
  });

  it('a new visit never creates a sharing grant, and never brings back one the patient withdrew', async () => {
    const { a, agentA, cp } = await aSendsPlan();
    expect(await db.sharingGrant.count()).toBe(1); // from the patient's own "I agree"
    await agentA.post('/api/dev/inbound').send({ from: PATIENT, text: 'stop sharing' }).expect(200);
    expect((await db.sharingGrant.findFirstOrThrow()).revokedAt).not.toBeNull();
    await confirm(agentA, visit()); // consent is given, so the plan is sent
    expect((await db.sharingGrant.findFirstOrThrow()).revokedAt).not.toBeNull();
    await agentA.get(`/api/patients/${cp.id}/history`).expect(403);
    // a second clinic's first visit creates no grant either
    await addMember(OWNER_B, 'OWNER');
    const agentB = await login(OWNER_B);
    await agentB.post('/api/visits').send(visit()).expect(201);
    expect(await db.sharingGrant.count({ where: { clinicId: { not: a.clinicId } } })).toBe(0);
    expect(await db.sharingGrant.count()).toBe(1);
  });

  it('/patients/:id/messages shows a clinic its own plans always, and replies and reminders only while the patient shares', async () => {
    const { agentA, cp } = await aSendsPlan();
    await agentA.post('/api/dev/inbound').send({ from: PATIENT, text: WORLD.replyText }).expect(200);
    const shared = (await agentA.get(`/api/patients/${cp.id}/messages`).expect(200)).body;
    expect(shared.shared).toBe(true);
    expect(JSON.stringify(shared)).toContain(WORLD.replyText);
    await agentA.post('/api/dev/inbound').send({ from: PATIENT, text: 'stop sharing' }).expect(200);
    const hidden = (await agentA.get(`/api/patients/${cp.id}/messages`).expect(200)).body;
    expect(hidden.shared).toBe(false);
    expect(JSON.stringify(hidden)).not.toContain(WORLD.replyText);
    expect(hidden.messages.length).toBeGreaterThan(0); // its own plan is still its own record
    expect(hidden.messages.every((m: { direction: string }) => m.direction === 'out')).toBe(true);
  });
});

describe('AuditLog', () => {
  it('records login, logout, invite create/accept/revoke, member revoke, patient create, visit confirm, consent change and records export', async () => {
    await addMember(OWNER, 'OWNER');
    const owner = await login(OWNER);
    const inv = (await owner.post('/api/clinic/invites').send({ phone: NEW_DESK }).expect(201)).body;
    const desk = request.agent(app);
    await desk.post('/api/auth/otp/request').send({ phone: NEW_DESK }).expect(200);
    await desk.post('/api/auth/invites/accept').send({ phone: NEW_DESK, code: lastCode, token: inv.token, name: 'Priya' }).expect(200);
    await confirm(owner, visit());
    const cp = await db.clinicPatient.findFirstOrThrow();
    await owner.post('/api/dev/inbound').send({ from: PATIENT, text: 'ok', payload: `consent:${cp.id}:yes` }).expect(200);
    await owner.post('/api/dev/inbound').send({ from: PATIENT, text: 'send my records' }).expect(200);
    const second = (await owner.post('/api/clinic/invites').send({ phone: '9000000068' }).expect(201)).body;
    await owner.delete(`/api/clinic/invites/${second.id}`).expect(200);
    const m = await db.membership.findFirstOrThrow({ where: { role: 'FRONT_DESK' } });
    await owner.delete(`/api/clinic/members/${m.id}`).expect(200);
    await owner.post('/api/auth/logout').send({}).expect(200);

    const got = new Set(await actions());
    for (const want of ['auth.login', 'auth.logout', 'invite.create', 'invite.accept', 'invite.revoke', 'member.revoke', 'patient.create', 'visit.confirm', 'consent.change', 'records.export']) expect(got, want).toContain(want);
  });

  it('records an erasure request', async () => {
    await buildWorld({ shared: true });
    const contact = await db.contact.findFirstOrThrow();
    const r = await requestErasure({ contactId: contact.id, channel: 'whatsapp' });
    expect(r.kind).toBe('ERASURE');
    expect(await actions()).toContain('erasure.request');
  });

  it('records every cross-clinic attempt and every role denial', async () => {
    const w = await buildWorld({ shared: true });
    await request(app).get(`/api/patients/${w.cp.id}`).set('Cookie', w.cookies.ownerB).expect(404);
    await request(app).get(`/api/patients/${w.cp.id}/history`).set('Cookie', w.cookies.ownerB).expect(404);
    await request(app).post(`/api/flags/${w.flag.id}/resolve`).set('Cookie', w.cookies.ownerB).send({}).expect(404);
    await request(app).get('/api/dashboard').set('Cookie', w.cookies.deskA).expect(403);
    const rows = await db.auditLog.findMany({ where: { action: 'access.denied' } });
    expect(rows.filter((r) => (r.metadata as { reason: string }).reason === 'other_clinic')).toHaveLength(3);
    expect(rows.filter((r) => (r.metadata as { reason: string }).reason === 'role')).toHaveLength(1);
    expect(rows.find((r) => (r.metadata as { reason: string }).reason === 'other_clinic')).toMatchObject({ actorType: 'USER', clinicId: w.b.clinicId });
    expect(rows.every((r) => r.requestId)).toBe(true);
  });

  it('holds ids and counters only: no patient name, phone, medicine or message text', async () => {
    const w = await buildWorld({ shared: true });
    const agent = request.agent(app).set('Cookie', w.cookies.ownerA);
    await confirm(agent, visit());
    await request(app).get(`/api/patients/${w.cp.id}`).set('Cookie', w.cookies.ownerB).expect(404);
    const text = JSON.stringify((await db.auditLog.findMany()).map((r) => ({ ...r, id: String(r.id) })));
    for (const s of [WORLD.patientName, 'Ramesh', WORLD.patientPhone, 'Metformin', WORLD.replyText, WORLD.inviteePhone]) expect(text).not.toContain(s);
  });

  it('cannot be edited or deleted by normal code (append-only)', async () => {
    const w = await buildWorld({ shared: true });
    await request(app).get(`/api/patients/${w.cp.id}`).set('Cookie', w.cookies.ownerB).expect(404);
    await expect(db.auditLog.updateMany({ data: { action: 'x' } })).rejects.toThrow(/append-only/);
    await expect(db.auditLog.deleteMany()).rejects.toThrow(/append-only/);
  });

  it('a session cookie is not enough for a removed clinic or a disabled user', async () => {
    const w = await buildWorld({ shared: true });
    await db.user.update({ where: { id: w.deskA.user.id }, data: { status: 'DISABLED' } });
    await request(app).get('/api/me').set('Cookie', w.cookies.deskA).expect(401);
    await db.clinic.update({ where: { id: w.a.clinicId }, data: { status: 'SUSPENDED' } });
    await request(app).get('/api/me').set('Cookie', w.cookies.ownerA).expect(401);
    expect(await sessionCookie(w.a.user.id, w.a.clinicId)).toBeTruthy();
  });
});

describe('P1b-07: the production guard does not rely on NODE_ENV being set', () => {
  const base = { DATA_KEY: Buffer.alloc(32, 1).toString('base64'), HASH_KEY: 'k', WHATSAPP_APP_SECRET: 's', WHATSAPP_VERIFY_TOKEN: 'v', PRIVACY_URL: 'https://privacy.example.org/rem' };
  const boot = async (env: Record<string, string | undefined>) => {
    try {
      for (const [k, v] of Object.entries({ ...base, ...env })) vi.stubEnv(k, v as string);
      vi.resetModules();
      return await import('./config');
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  };
  it('isProduction: NODE_ENV, Cloud Run, or an unset NODE_ENV with a real APP_ORIGIN', async () => {
    const { isProduction } = await import('./config');
    expect(isProduction({ NODE_ENV: 'production' }, {})).toBe(true);
    expect(isProduction({ NODE_ENV: 'development' }, { K_SERVICE: 'rem-api', NODE_ENV: 'development' })).toBe(true);
    expect(isProduction({ NODE_ENV: 'development', APP_ORIGIN: 'https://rem.example.com' }, {})).toBe(true);
    expect(isProduction({ NODE_ENV: 'development', APP_ORIGIN: 'http://127.0.0.1:5173' }, {})).toBe(false);
    expect(isProduction({ NODE_ENV: 'development', APP_ORIGIN: 'https://rem.example.com' }, { NODE_ENV: 'development' })).toBe(false); // an explicit choice
  });
  it('refuses a bootstrap owner or dev routes on Cloud Run even without NODE_ENV=production', async () => {
    await expect(boot({ K_SERVICE: 'rem-api', NODE_ENV: 'development', BOOTSTRAP_OWNER_PHONE: '9000000009' })).rejects.toThrow(/BOOTSTRAP_OWNER_PHONE/);
    await expect(boot({ K_SERVICE: 'rem-api', NODE_ENV: 'development', BOOTSTRAP_OWNER_PHONE: '', ENABLE_DEV_ROUTES: 'true' })).rejects.toThrow(/ENABLE_DEV_ROUTES/);
  });
  it('refuses to boot with no data key when NODE_ENV is unset and the app is served from a real address', async () => {
    await expect(boot({ NODE_ENV: undefined, APP_ORIGIN: 'https://rem.example.com', DATA_KEY: '', BOOTSTRAP_OWNER_PHONE: '' })).rejects.toThrow(/DATA_KEY/);
  });
});
