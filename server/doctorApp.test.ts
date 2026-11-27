import request from 'supertest';
import { normalize, parseDictation } from '@rem/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app';
import { decrypt, encrypt } from './crypto';
import { db } from './db';
import { addFlag, encryptItems } from './helpers';
import { setPushTransport, sendPush, PUSH_TEXT } from './push';
import { QUICK_REPLY_KEYS, quickReplyText } from './quickReplies';
import { buildWorld, outTo, resetDb, seedClinic, seedPatient, sessionCookie, type World } from './test/helpers';

const app = createApp({ devRoutes: false });
const ORIGIN = 'http://127.0.0.1:5173';
const as = (cookie: string) => ({
  get: (p: string) => request(app).get(p).set('Origin', ORIGIN).set('Cookie', cookie),
  post: (p: string, b: object = {}) => request(app).post(p).set('Origin', ORIGIN).set('Cookie', cookie).send(b),
  put: (p: string, b: object = {}) => request(app).put(p).set('Origin', ORIGIN).set('Cookie', cookie).send(b),
  delete: (p: string, b?: object) => request(app).delete(p).set('Origin', ORIGIN).set('Cookie', cookie).send(b ?? {}),
});

const HOURS = { mon: [{ open: '09:00', close: '13:00' }, { open: '17:00', close: '20:00' }], sat: [{ open: '10:00', close: '12:00' }] };
const CLINIC = { name: 'Sharma Clinic', phone: '040 2345 6789', address: 'Road 3, Banjara Hills', city: 'Hyderabad', timezone: 'Asia/Kolkata', languages: ['en', 'te'], opdHours: HOURS };

describe('clinic settings and first-run setup', () => {
  let w: World;
  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ shared: true });
  });

  it('a new clinic is not set up: the owner is told exactly what is missing, hours included', async () => {
    const r = (await as(w.cookies.ownerA).get('/api/clinic').expect(200)).body.clinic;
    expect(r.setup.complete).toBe(false);
    expect(r.setup.missing).toEqual(expect.arrayContaining(['phone', 'address', 'opdHours']));
    expect(r.pilotLanguages.length).toBeGreaterThan(0);
  });

  it('saves the clinic, then reports it complete', async () => {
    const put = (await as(w.cookies.ownerA).put('/api/clinic', CLINIC).expect(200)).body.clinic;
    expect(put.setup).toEqual({ complete: true, missing: [] });
    expect(put.opdHours.mon).toHaveLength(2);
    const row = await db.clinic.findUniqueOrThrow({ where: { id: w.a.clinicId } });
    expect(row.name).toBe('Sharma Clinic');
    expect(row.languages).toEqual(['en', 'te']);
    expect(row.displayName).toBe('Sharma Clinic');
  });

  it.each([
    ['no hours at all', { ...CLINIC, opdHours: {} }],
    ['hours that close before they open', { ...CLINIC, opdHours: { mon: [{ open: '13:00', close: '09:00' }] } }],
    ['overlapping windows', { ...CLINIC, opdHours: { mon: [{ open: '09:00', close: '13:00' }, { open: '12:00', close: '14:00' }] } }],
    ['a time that is not HH:MM', { ...CLINIC, opdHours: { mon: [{ open: '9am', close: '1pm' }] } }],
    ['an unknown weekday', { ...CLINIC, opdHours: { funday: [{ open: '09:00', close: '13:00' }] } }],
    ['a language outside the pilot list', { ...CLINIC, languages: ['en', 'xx'] }],
    ['no languages', { ...CLINIC, languages: [] }],
    ['an unknown time zone', { ...CLINIC, timezone: 'Mars/Olympus' }],
    ['a missing phone', { ...CLINIC, phone: '' }],
    ['a missing address', { ...CLINIC, address: '   ' }],
  ])('refuses %s', async (_name, body) => {
    const res = await as(w.cookies.ownerA).put('/api/clinic', body).expect(400);
    expect(res.body.error).toBe('invalid_request');
    expect((await db.clinic.findUniqueOrThrow({ where: { id: w.a.clinicId } })).phone).toBeNull(); // nothing was saved
  });

  it('the front desk cannot read or change the clinic settings', async () => {
    await as(w.cookies.deskA).get('/api/clinic').expect(403);
    await as(w.cookies.deskA).put('/api/clinic', CLINIC).expect(403);
    await as(w.cookies.deskA).put('/api/clinic/away', {}).expect(403);
  });

  it('away mode (P2b\'s route) shows in the settings view with the delegate masked, and clears', async () => {
    const until = new Date(Date.now() + 3 * 86_400_000);
    await as(w.cookies.ownerA).put('/api/clinic/away', { from: new Date(), until, delegatePhone: '9000000042' }).expect(200);
    const r = (await as(w.cookies.ownerA).get('/api/clinic').expect(200)).body.clinic;
    expect(r.away.state).toBe('active');
    expect(r.away.delegate).toBe('90xxxxxx42');
    expect(JSON.stringify(r)).not.toContain('9000000042');
    await as(w.cookies.ownerA).delete('/api/clinic/away').expect(200);
    expect((await as(w.cookies.ownerA).get('/api/clinic').expect(200)).body.clinic.away).toEqual({ state: 'off', from: null, until: null, delegate: null });
  });

  it('after-hours urgent alerts are ON by default for the owner and can be switched off', async () => {
    expect((await as(w.cookies.ownerA).get('/api/me/notifications').expect(200)).body.afterHoursAlerts).toBe(true);
    await as(w.cookies.ownerA).put('/api/me/notifications', { afterHoursAlerts: false }).expect(200);
    expect((await db.user.findUniqueOrThrow({ where: { id: w.a.user.id } })).afterHoursAlerts).toBe(false);
    await as(w.cookies.ownerA).put('/api/me/notifications', { afterHoursAlerts: 'no' }).expect(400);
    await as(w.cookies.deskA).get('/api/me/notifications').expect(403);
  });
});

describe('the inbox: acknowledge, resolve with an outcome', () => {
  let w: World;
  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ shared: true });
  });
  const p0 = async () => {
    await addFlag({ kind: 'emergency', clinicId: w.a.clinicId, clinicPatientId: w.cp.id, text: 'chest pain' });
    return db.flag.findFirstOrThrow({ where: { kind: 'emergency' } });
  };

  it('lists flags by priority, urgent first, with the counts and the unacknowledged urgent ids', async () => {
    const urgent = await p0();
    await addFlag({ kind: 'delivery', clinicId: w.a.clinicId, clinicPatientId: w.cp.id, text: 'failed' });
    const r = (await as(w.cookies.ownerA).get('/api/inbox').expect(200)).body;
    expect(r.flags.map((f: { priority: string }) => f.priority)).toEqual(['P0', 'P1', 'P3']);
    expect(r.counts).toEqual({ P0: 1, P1: 1, P2: 0, P3: 1 });
    expect(r.unacknowledgedUrgent).toEqual([urgent.id]);
  });

  it('acknowledging stops the escalation clock and records who; resolving needs an outcome', async () => {
    const f = await p0();
    await db.flag.update({ where: { id: f.id }, data: { nextEscalationAt: new Date(Date.now() + 5 * 60_000) } });
    await as(w.cookies.ownerA).post(`/api/inbox/${f.id}/acknowledge`).expect(200);
    const after = await db.flag.findUniqueOrThrow({ where: { id: f.id } });
    expect(after.acknowledgedAt).not.toBeNull();
    expect(after.acknowledgedByUserId).toBe(w.a.user.id);
    expect(after.nextEscalationAt).toBeNull();
    expect(after.resolvedAt).toBeNull();
    expect((await as(w.cookies.ownerA).get('/api/inbox').expect(200)).body.unacknowledgedUrgent).toEqual([]);

    await as(w.cookies.ownerA).post(`/api/inbox/${f.id}/resolve`, {}).expect(400);
    await as(w.cookies.ownerA).post(`/api/inbox/${f.id}/resolve`, { outcome: 'banana' }).expect(400);
    await as(w.cookies.ownerA).post(`/api/inbox/${f.id}/resolve`, { outcome: 'other' }).expect(400); // "other" must say what happened
    expect((await db.flag.findUniqueOrThrow({ where: { id: f.id } })).resolvedAt).toBeNull();
    await as(w.cookies.ownerA).post(`/api/inbox/${f.id}/resolve`, { outcome: 'called_patient' }).expect(200);
    const done = await db.flag.findUniqueOrThrow({ where: { id: f.id } });
    expect(done.outcome).toBe('called_patient');
    expect(done.resolvedByUserId).toBe(w.a.user.id);
    await as(w.cookies.ownerA).post(`/api/inbox/${f.id}/resolve`, { outcome: 'no_action' }).expect(409); // closed once
  });

  it('resolving an unacknowledged flag acknowledges it too; "other" keeps its note encrypted', async () => {
    const f = await p0();
    await as(w.cookies.ownerA).post(`/api/inbox/${f.id}/resolve`, { outcome: 'other', note: 'Patient is at the hospital' }).expect(200);
    const row = await db.flag.findUniqueOrThrow({ where: { id: f.id } });
    expect(row.acknowledgedAt).not.toBeNull();
    expect(row.outcomeNoteEnc).not.toContain('hospital');
    expect(decrypt(row.outcomeNoteEnc!)).toBe('Patient is at the hospital');
    const done = (await as(w.cookies.ownerA).get('/api/inbox?state=done').expect(200)).body;
    expect(done.flags.map((x: { id: string }) => x.id)).toEqual([f.id]);
  });

  it('an urgent flag cannot be closed by the old resolve route (no outcome there)', async () => {
    const f = await p0();
    await as(w.cookies.ownerA).post(`/api/flags/${f.id}/resolve`).expect(409);
    expect((await db.flag.findUniqueOrThrow({ where: { id: f.id } })).resolvedAt).toBeNull();
  });

  it('another clinic cannot acknowledge, resolve or open it, and the attempt is audited', async () => {
    const f = await p0();
    await as(w.cookies.ownerB).post(`/api/inbox/${f.id}/acknowledge`).expect(404);
    await as(w.cookies.ownerB).post(`/api/inbox/${f.id}/resolve`, { outcome: 'no_action' }).expect(404);
    await as(w.cookies.ownerB).get(`/api/inbox/${f.id}`).expect(404);
    expect(await db.auditLog.count({ where: { action: 'access.denied', targetId: f.id } })).toBe(3);
  });

  it('T2 follows sharing: an auto-classified question disappears when the patient stops sharing, an emergency does not', async () => {
    const f = await p0();
    await db.sharingGrant.updateMany({ data: { revokedAt: new Date() } });
    const r = (await as(w.cookies.ownerA).get('/api/inbox').expect(200)).body;
    expect(r.flags.map((x: { id: string }) => x.id)).toEqual([f.id]);
    expect(JSON.stringify(r)).not.toContain('my head hurts');
  });

  it('opening a flag reveals the patient number for "Call" and writes an audit row', async () => {
    const f = await p0();
    const d = (await as(w.cookies.ownerA).get(`/api/inbox/${f.id}`).expect(200)).body.flag;
    expect(d.patient.phone).toBe('9876543210');
    expect(d.text).toBe('chest pain');
    const row = await db.auditLog.findFirstOrThrow({ where: { action: 'flag.read' } });
    expect(row.metadata).toMatchObject({ phoneRevealed: true });
    expect(JSON.stringify(row.metadata)).not.toContain('9876543210');
  });

  it('the front desk sees no flag at all', async () => {
    await p0();
    await as(w.cookies.deskA).get('/api/inbox').expect(403);
  });
});

describe('quick replies', () => {
  let w: World;
  let flagId: string;
  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ shared: true });
    await db.clinic.update({ where: { id: w.a.clinicId }, data: { name: 'Alpha Clinic', phone: '04023456789' } });
    await db.user.update({ where: { id: w.a.user.id }, data: { name: 'Dr. Alpha' } });
    flagId = (await db.flag.findFirstOrThrow({ where: { clinicId: w.a.clinicId } })).id;
    w.a.user.name = 'Dr. Alpha';
  });
  const windowOpen = (hoursAgo: number) => db.contact.updateMany({ data: { lastInboundAt: new Date(Date.now() - hoursAgo * 3_600_000) } });
  const reply = (key: string) => as(w.cookies.ownerA).post(`/api/inbox/${flagId}/quick-reply`, { key });

  it('sends the fixed sentence in the patient\'s own language, as a session reply, and acknowledges the flag', async () => {
    await windowOpen(1);
    const res = await reply('call_clinic').expect(200);
    const sent = (await outTo('9876543210')).filter((m) => m.class === 'reply');
    expect(sent).toHaveLength(1);
    expect(sent[0].language).toBe('te'); // the world's patient reads Telugu
    expect(sent[0].text).toBe(res.body.text);
    expect(sent[0].text).toBe(quickReplyText('call_clinic', 'te', { doctor: 'Dr. Alpha', clinic: 'Alpha Clinic', clinicPhone: '04023456789' }));
    expect(sent[0].text).toContain('04023456789');
    expect(sent[0].text).toContain('Dr Alpha (Alpha Clinic)'); // "Dr" is in the fixed sentence, so a stored "Dr." is not doubled
    expect(sent[0].status).toBe('queued'); // the worker sends it, never the request
    expect((await db.flag.findUniqueOrThrow({ where: { id: flagId } })).acknowledgedAt).not.toBeNull();
  });

  it('every reply exists in all five languages and none gives advice', () => {
    for (const lang of ['en', 'hi', 'te', 'ta', 'kn'] as const) {
      for (const key of QUICK_REPLY_KEYS) {
        const t = quickReplyText(key, lang, { doctor: 'Sharma', clinic: 'Sharma Clinic', clinicPhone: '040 2345 6789' });
        expect(t, `${lang} ${key}`).toBeTruthy();
        expect(t).toContain('Sharma Clinic');
      }
    }
    expect(quickReplyText('call_clinic', 'en', { doctor: 'S', clinic: 'C', clinicPhone: null })).toBeNull();
    expect(quickReplyText('emergency_108', 'en', { doctor: 'S', clinic: 'C', clinicPhone: null })).toContain('108');
  });

  it('after 24 hours nothing is sent: the doctor gets "window_closed" (Call instead) and no quick replies are offered', async () => {
    await windowOpen(25);
    await reply('seen').expect(409).expect((r) => expect(r.body.error).toBe('window_closed'));
    expect((await outTo('9876543210')).filter((m) => m.class === 'reply')).toHaveLength(0);
    const d = (await as(w.cookies.ownerA).get(`/api/inbox/${flagId}`).expect(200)).body.flag;
    expect(d.quickReplies).toEqual([]);
    expect(d.canReply).toBe(false);
  });

  it('inside the window the detail lists the replies with the exact text the patient will get', async () => {
    await windowOpen(2);
    const d = (await as(w.cookies.ownerA).get(`/api/inbox/${flagId}`).expect(200)).body.flag;
    expect(d.quickReplies.map((q: { key: string }) => q.key)).toEqual([...QUICK_REPLY_KEYS]);
    expect(d.quickReplies[0].preview).toContain('Dr Alpha (Alpha Clinic)');
    expect(d.windowClosesAt).toBeTruthy();
  });

  it('refuses an opted-out phone, an unknown key, a clinic without a phone, and another clinic', async () => {
    await windowOpen(1);
    await reply('make_up_something').expect(400);
    await db.clinic.update({ where: { id: w.a.clinicId }, data: { phone: null } });
    await reply('call_clinic').expect(422);
    await as(w.cookies.ownerB).post(`/api/inbox/${flagId}/quick-reply`, { key: 'seen' }).expect(404);
    await db.contact.updateMany({ data: { optedOutAt: new Date() } });
    await reply('seen').expect(409);
    expect((await outTo('9876543210')).filter((m) => m.class === 'reply')).toHaveLength(0);
  });
});

describe('Today overview', () => {
  let c: { clinicId: string; doctor: { id: string } };
  let cookie: string;
  beforeEach(async () => {
    await resetDb();
    c = await seedClinic('9000000001');
    cookie = await sessionCookie(c.doctor.id, c.clinicId);
  });

  it('counts urgent flags, lists today\'s patients, waiting consents over 24 h, held plans and numbers', async () => {
    const ramesh = await seedPatient({ clinicId: c.clinicId, doctorId: c.doctor.id, phone: '9876543210', name: 'Ramesh Kumar', plan: true });
    await db.clinicPatient.update({ where: { id: ramesh.id }, data: { todayOn: new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())}T00:00:00.000Z`) } });
    const sita = await seedPatient({ clinicId: c.clinicId, doctorId: c.doctor.id, phone: '9876500001', name: 'Sita Devi', consent: 'pending' });
    await db.clinicPatient.update({ where: { id: sita.id }, data: { consentRequestedAt: new Date(Date.now() - 30 * 3_600_000) } });
    await db.visit.create({ data: { clinicId: c.clinicId, clinicPatientId: sita.id, doctorUserId: c.doctor.id, transcriptEnc: encrypt('x'), itemsEnc: encryptItems(parseDictation(normalize('Amlodipine 5 once at night for 30 days')).items) } });
    await addFlag({ kind: 'emergency', clinicId: c.clinicId, clinicPatientId: ramesh.id, text: 'chest pain' });

    const o = (await as(cookie).get('/api/overview').expect(200)).body;
    expect(o.urgent).toMatchObject({ open: 1, unacknowledged: 1 });
    expect(o.today.map((p: { name: string }) => p.name)).toEqual(['Ramesh Kumar']);
    expect(o.today[0].last4).toBe('3210');
    expect(o.waitingForConsent).toEqual([expect.objectContaining({ name: 'Sita Devi', overdue: true, hours: 30 })]);
    expect(o.heldPlans).toEqual([expect.objectContaining({ name: 'Sita Devi' })]);
    expect(o.sentToday).toHaveLength(2);
    expect(o.numbers).toMatchObject({ sent: 1, questions: 0 });
  });

  it('missed doses count only patients who share with the clinic (T2)', async () => {
    const p = await seedPatient({ clinicId: c.clinicId, doctorId: c.doctor.id, phone: '9876543210', plan: true });
    await db.doseEvent.updateMany({ where: { clinicPatientId: p.id }, data: { status: 'missed', scheduledTime: new Date() } });
    expect((await as(cookie).get('/api/overview').expect(200)).body.numbers.missed).toBe(0);
    await db.sharingGrant.create({ data: { profileId: p.profileId, clinicId: c.clinicId, source: 'CONSENT_BUTTON' } });
    expect((await as(cookie).get('/api/overview').expect(200)).body.numbers.missed).toBeGreaterThan(0);
  });
});

describe('patient detail by tier', () => {
  it('own plans always; doses only with sharing; the front desk gets nothing clinical', async () => {
    await resetDb();
    const w = await buildWorld({ shared: false });
    // a second version of the plan, replacing the first (versions are the clinic's own record)
    const v2 = await db.visit.create({ data: { clinicId: w.a.clinicId, clinicPatientId: w.cp.id, doctorUserId: w.a.user.id, transcriptEnc: encrypt('x'), itemsEnc: encryptItems(parseDictation(normalize('Metformin 1000 milligram once at night for 30 days')).items), version: 2, supersedesId: w.visit.id } });
    await db.visit.update({ where: { id: w.visit.id }, data: { status: 'superseded' } });

    const d = (await as(w.cookies.ownerA).get(`/api/patients/${w.cp.id}/detail`).expect(200)).body;
    expect(d.plans.map((p: { version: number; status: string }) => [p.version, p.status])).toEqual(expect.arrayContaining([[2, 'active'], [1, 'superseded']]));
    expect(d.plans.find((p: { id: string }) => p.id === v2.id).supersedesId).toBe(w.visit.id);
    expect(d.plans[0].items[0].name).toMatch(/metformin/i);
    expect(d.doses).toBeNull();
    expect(d.patient).toMatchObject({ last4: '3210', sharing: false, consent: 'given' });
    expect(d.patient.phone).toBe('98xxxxxx10'); // masked
    expect(JSON.stringify(d)).not.toContain(WORLD_REPLY);

    await db.sharingGrant.create({ data: { profileId: w.profile.id, clinicId: w.a.clinicId, source: 'CONSENT_BUTTON' } });
    const shared = (await as(w.cookies.ownerA).get(`/api/patients/${w.cp.id}/detail`).expect(200)).body;
    expect(shared.doses.days).toHaveLength(7);
    expect(shared.patient.sharing).toBe(true);

    await as(w.cookies.deskA).get(`/api/patients/${w.cp.id}/detail`).expect(403);
    const t0 = (await as(w.cookies.deskA).get(`/api/patients/${w.cp.id}`).expect(200)).text;
    expect(t0).not.toMatch(/metformin/i);
  });
});
const WORLD_REPLY = 'my head hurts badly';

describe('web push', () => {
  const SUB = (n: string) => ({ endpoint: `https://push.example.test/${n}`, keys: { p256dh: 'p'.repeat(30), auth: 'a'.repeat(30) } });
  let w: World;
  const calls: { endpoint: string; body: string; urgency: string }[] = [];
  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ shared: true });
    calls.length = 0;
    setPushTransport(async (sub, body, opts) => void calls.push({ endpoint: sub.endpoint, body, urgency: opts.urgency }));
  });

  it('registers a device with the session, stores the subscription encrypted, and replaces it instead of duplicating', async () => {
    await as(w.cookies.ownerA).post('/api/push/devices', { subscription: SUB('one') }).expect(201);
    await as(w.cookies.ownerA).post('/api/push/devices', { subscription: SUB('one') }).expect(201);
    const rows = await db.deviceToken.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].token).not.toContain('push.example.test');
    expect(rows[0].userId).toBe(w.a.user.id);
    await as(w.cookies.ownerA).post('/api/push/devices', { subscription: { endpoint: 'not a url', keys: {} } }).expect(400);
  });

  it('an urgent push carries one fixed sentence and no patient data', async () => {
    await as(w.cookies.ownerA).post('/api/push/devices', { subscription: SUB('one') }).expect(201);
    await addFlag({ kind: 'emergency', clinicId: w.a.clinicId, clinicPatientId: w.cp.id, text: 'chest pain Ramesh Kumar' });
    expect(await sendPush(w.a.user.id, { kind: 'urgent' })).toEqual({ sent: 1 });
    const payload = JSON.parse(calls[0].body);
    expect(payload).toMatchObject({ kind: 'urgent', body: 'Urgent message from a patient — open Rem', url: '/inbox' });
    for (const secret of ['Ramesh', '3210', 'chest', 'Alpha', 'Metformin']) expect(calls[0].body).not.toContain(secret);
    expect(calls[0].urgency).toBe('high');
    for (const t of Object.values(PUSH_TEXT)) expect(t.body).not.toMatch(/\d{4}/);
  });

  it('only the logged-in user\'s own devices are notified, and a logged-out session gets nothing', async () => {
    await as(w.cookies.ownerA).post('/api/push/devices', { subscription: SUB('a') }).expect(201);
    await as(w.cookies.ownerB).post('/api/push/devices', { subscription: SUB('b') }).expect(201);
    await sendPush(w.a.user.id, { kind: 'questions' });
    expect(calls.map((c) => c.endpoint)).toEqual(['https://push.example.test/a']);
    await db.authSession.updateMany({ where: { userId: w.a.user.id }, data: { revokedAt: new Date() } });
    calls.length = 0;
    expect(await sendPush(w.a.user.id, { kind: 'urgent' })).toEqual({ sent: 0 });
    expect(calls).toHaveLength(0);
  });

  it('a device the push service says is gone (410) is revoked and not tried again', async () => {
    await as(w.cookies.ownerA).post('/api/push/devices', { subscription: SUB('gone') }).expect(201);
    setPushTransport(async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); });
    expect(await sendPush(w.a.user.id, { kind: 'urgent' })).toEqual({ sent: 0 });
    expect((await db.deviceToken.findFirstOrThrow()).revokedAt).not.toBeNull();
    setPushTransport(async (_s, b) => void calls.push({ endpoint: '', body: b, urgency: '' }));
    expect(await sendPush(w.a.user.id, { kind: 'urgent' })).toEqual({ sent: 0 });
    expect(calls).toHaveLength(0);
  });

  it('removing a device stops the pushes; the front desk cannot register one', async () => {
    await as(w.cookies.ownerA).post('/api/push/devices', { subscription: SUB('one') }).expect(201);
    await as(w.cookies.ownerA).delete('/api/push/devices', { endpoint: SUB('one').endpoint }).expect(200);
    expect(await sendPush(w.a.user.id, { kind: 'urgent' })).toEqual({ sent: 0 });
    await as(w.cookies.deskA).post('/api/push/devices', { subscription: SUB('x') }).expect(403);
  });

  it('"send me a test" reaches the owner\'s device with the fixed test text', async () => {
    await as(w.cookies.ownerA).post('/api/push/devices', { subscription: SUB('one') }).expect(201);
    expect((await as(w.cookies.ownerA).post('/api/push/test').expect(200)).body).toEqual({ sent: 1 });
    expect(JSON.parse(calls[0].body).body).toBe(PUSH_TEXT.test.body);
  });
});

describe('front desk lite sees no clinical data anywhere in the API', () => {
  it('Today and patient list carry only name, last 4 digits, language and consent chips', async () => {
    await resetDb();
    const w = await buildWorld({ shared: true });
    await as(w.cookies.deskA).post('/api/today', { patientId: w.cp.id }).expect(200);
    const today = (await as(w.cookies.deskA).get('/api/today').expect(200)).body.patients[0];
    const T0 = ['consent', 'hasPartner', 'id', 'language', 'last4', 'name', 'onToday', 'optedIn', 'sharing'];
    expect(Object.keys(today).filter((k) => !T0.includes(k))).toEqual([]);
    expect(Object.keys(today)).toEqual(expect.arrayContaining(['name', 'last4', 'language', 'consent']));
    const list = (await as(w.cookies.deskA).get('/api/patients').expect(200)).body.patients[0];
    expect(Object.keys(list).filter((k) => !T0.includes(k))).toEqual([]);
    for (const p of ['/api/overview', '/api/inbox', `/api/patients/${w.cp.id}/detail`, '/api/clinic', '/api/dashboard']) await as(w.cookies.deskA).get(p).expect(403);
  }, 30_000);
});
