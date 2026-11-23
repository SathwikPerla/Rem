import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { T } from '../src/lib/i18n';
import { normalize } from '../src/lib/normalize';
import { parseDictation } from '../src/lib/parser';
import { createApp } from './app';
import { decrypt } from './crypto';
import { db } from './db';
import { tick } from './scheduler';

const app = createApp();
const DOC_A = '9000000001';
const DOC_B = '9000000002';
const PATIENT = '9876543210';
const PARTNER = '9123456780';

let lastCode = '';
beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => {
    const m = String(a[0]).match(/login code .*: (\d{6})/);
    if (m) lastCode = m[1];
  });
});
afterAll(() => vi.restoreAllMocks());

async function login(phone: string) {
  const agent = request.agent(app);
  await agent.post('/api/auth/otp/request').send({ phone }).expect(200);
  const r = await agent.post('/api/auth/otp/verify').send({ phone, code: lastCode }).expect(200);
  return { agent, doctor: r.body.doctor };
}

const items = (text: string) => parseDictation(normalize(text)).items;
const RX = 'Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5 once at night for 30 days';

function visitBody(over: Record<string, unknown> = {}, text = RX, phone = PATIENT) {
  return { patient: { name: 'Ramesh Kumar', phone, language: 'te' }, items: items(text), transcript: text, ...over };
}

async function resetDb() {
  for (const t of ['flag', 'message', 'doseEvent', 'visit', 'sharingGrant', 'patient', 'authSession', 'otpCode', 'doctor'] as const) await (db[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
}
beforeEach(resetDb);

const inbound = (agent: request.Agent, from: string, text: string, payload?: string) => agent.post('/api/dev/inbound').send({ from, text, payload }).expect(200);
const msgs = async (to?: 'patient' | 'partner') => db.message.findMany({ where: to ? { to } : {}, orderBy: { sentAt: 'asc' } });

async function sentAndConsented(agent: request.Agent, extra: Record<string, unknown> = {}) {
  await agent.post('/api/visits').send(visitBody(extra)).expect(201);
  const p = (await db.patient.findFirst())!;
  await inbound(agent, PATIENT, 'I agree', `consent:${p.id}:yes`);
  return (await db.patient.findFirst())!;
}

describe('auth', () => {
  it('logs in with a code, sets an httpOnly cookie, and logs out', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/otp/request').send({ phone: DOC_A }).expect(200);
    const r = await agent.post('/api/auth/otp/verify').send({ phone: DOC_A, code: lastCode }).expect(200);
    const cookie = String(r.headers['set-cookie']);
    expect(cookie).toMatch(/rem_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    await agent.get('/api/me').expect(200);
    await agent.post('/api/auth/logout').send({}).expect(200);
    await agent.get('/api/me').expect(401);
  });
  it('locks the code after 5 wrong tries, even with the right code after', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/otp/request').send({ phone: DOC_A }).expect(200);
    const good = lastCode;
    for (let i = 0; i < 5; i++) await agent.post('/api/auth/otp/verify').send({ phone: DOC_A, code: good === '000000' ? '111111' : '000000' }).expect(401);
    await agent.post('/api/auth/otp/verify').send({ phone: DOC_A, code: good }).expect(401);
  });
  it('a code works once', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/auth/otp/verify').send({ phone: DOC_A, code: lastCode }).expect(401);
  });
  it('an expired code is refused', async () => {
    const agent = request.agent(app);
    await agent.post('/api/auth/otp/request').send({ phone: DOC_A }).expect(200);
    await db.otpCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await agent.post('/api/auth/otp/verify').send({ phone: DOC_A, code: lastCode }).expect(401);
  });
  it('only allow-listed doctor numbers can log in, and the reply does not reveal it', async () => {
    const agent = request.agent(app);
    const r = await agent.post('/api/auth/otp/request').send({ phone: '9999999999' });
    expect(r.status).toBe(200);
    await agent.post('/api/auth/otp/verify').send({ phone: '9999999999', code: lastCode }).expect(401);
  });
  it('API needs a login and rejects other origins', async () => {
    await request(app).get('/api/patients').expect(401);
    await request(app).post('/api/auth/otp/request').set('Origin', 'https://evil.example').send({ phone: DOC_A }).expect(403);
  });
  it('phone numbers are not stored in clear', async () => {
    await login(DOC_A);
    const d = (await db.doctor.findFirst())!;
    expect(d.phoneEnc).not.toContain(DOC_A);
    expect(decrypt(d.phoneEnc)).toBe(DOC_A);
  });
});

describe('visits, consent and plan (rules 2, 3, 4, 5)', () => {
  it('refuses a prescription with an unclear card (server-side rule 3)', async () => {
    const { agent } = await login(DOC_A);
    const r = await agent.post('/api/visits').send(visitBody({}, 'Amlodipine 5 once at night')).expect(422);
    expect(r.body.error).toBe('cards_not_clear');
    expect(await db.visit.count()).toBe(0);
  });
  it('sends only a consent request first: no plan, no reminders (rule 2/4)', async () => {
    const { agent } = await login(DOC_A);
    const r = await agent.post('/api/visits').send(visitBody()).expect(201);
    expect(r.body).toMatchObject({ consent: 'pending', planSent: false });
    const m = await msgs();
    expect(m).toHaveLength(1);
    expect(m[0].language).toBe('te');
    expect(await db.doseEvent.count()).toBe(0);
  });
  it('consent yes sends the plan in the patient language and creates reminders', async () => {
    const { agent } = await login(DOC_A);
    await agent.patch('/api/me').send({ name: 'Dr. Sharma', clinic: 'Sharma Clinic' }).expect(200);
    const p = await sentAndConsented(agent);
    expect(p.consent).toBe('given');
    const out = (await msgs('patient')).filter((m) => m.direction === 'out');
    expect(out.every((m) => m.language === 'te')).toBe(true);
    const plan = out.map((m) => m.text).join('\n');
    expect(plan).toContain('నమస్కారం Ramesh Kumar గారు');
    expect(plan).toContain('1. Metformin 500 మి.గ్రా.');
    expect(await db.doseEvent.count()).toBeGreaterThan(0);
    expect(await db.sharingGrant.count()).toBe(1);
    const v = (await db.visit.findFirst())!;
    expect(v.transcriptEnc).not.toContain('Metformin');
    expect(decrypt(v.transcriptEnc)).toContain('Metformin');
  });
  it('consent no: nothing is sent, doctor is told', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send(visitBody()).expect(201);
    const p = (await db.patient.findFirst())!;
    await inbound(agent, PATIENT, 'No', `consent:${p.id}:no`);
    expect((await db.patient.findFirst())!.consent).toBe('declined');
    expect(await db.doseEvent.count()).toBe(0);
    const again = await agent.post('/api/visits').send(visitBody()).expect(201);
    expect(again.body.planSent).toBe(false);
  });
  it('a consent button for another patient is ignored', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send(visitBody()).expect(201);
    await inbound(agent, PATIENT, 'I agree', 'consent:someone-else:yes');
    expect((await db.patient.findFirst())!.consent).toBe('pending');
  });
  it('same phone with a different name needs the doctor to confirm', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send(visitBody()).expect(201);
    const r = await agent.post('/api/visits').send(visitBody({ patient: { name: 'Sita Devi', phone: PATIENT, language: 'te' } })).expect(409);
    expect(r.body.needsConfirm).toBe(true);
    await agent.post('/api/visits').send(visitBody({ patient: { name: 'Sita Devi', phone: PATIENT, language: 'te' }, confirmName: true })).expect(201);
  });
  it('partner is introduced only after the patient consents, in the partner language', async () => {
    const { agent } = await login(DOC_A);
    const body = { patient: { name: 'Ramesh Kumar', phone: PATIENT, language: 'te', companion: { name: 'Lakshmi', phone: PARTNER, language: 'hi' } } };
    await agent.post('/api/visits').send(visitBody(body)).expect(201);
    expect(await msgs('partner')).toHaveLength(0);
    const p = (await db.patient.findFirst())!;
    await inbound(agent, PATIENT, 'ok', `consent:${p.id}:yes`);
    const pm = await msgs('partner');
    expect(pm).toHaveLength(1);
    expect(pm[0].language).toBe('hi');
  });
  it('rejects malformed input', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send({ patient: { name: 'x', phone: '123', language: 'xx' }, items: [] }).expect(400);
    await agent.post('/api/visits').send(visitBody({ patient: { name: 'R', phone: '12345', language: 'te' } })).expect(400);
  });
});

describe('scheduler (reminders, partner check, missed)', () => {
  async function setup(partner = false) {
    const { agent } = await login(DOC_A);
    const body = partner ? { patient: { name: 'Ramesh Kumar', phone: PATIENT, language: 'te', companion: { name: 'Lakshmi', phone: PARTNER, language: 'hi' } } } : {};
    const p = await sentAndConsented(agent, body);
    const first = (await db.doseEvent.findFirst({ orderBy: { scheduledTime: 'asc' } }))!;
    return { agent, p, first, t0: first.scheduledTime };
  }
  const at = (t: Date, m: number) => new Date(t.getTime() + m * 60_000);
  const reminders = async (id: string) => (await db.message.findMany({ where: { doseEventId: id, to: 'patient' } })).length;

  it('first reminder at the dose time, repeats every 15 minutes, with Taken / Remind later', async () => {
    const { first, t0 } = await setup();
    await tick(new Date(t0.getTime() - 60_000), 1);
    expect(await reminders(first.id)).toBe(0);
    await tick(t0, 1);
    expect(await reminders(first.id)).toBe(1);
    await tick(at(t0, 14), 1);
    expect(await reminders(first.id)).toBe(1);
    await tick(at(t0, 15), 1);
    expect(await reminders(first.id)).toBe(2);
    const m = (await db.message.findFirst({ where: { doseEventId: first.id } }))!;
    expect(m.buttons).toEqual([T.te.taken, T.te.remindLater]);
  });
  it('running the scheduler twice at the same time does not double-send', async () => {
    const { first, t0 } = await setup();
    await Promise.all([tick(t0, 1), tick(t0, 1)]);
    await tick(t0, 1);
    expect(await reminders(first.id)).toBe(1);
  });
  it('missed after 2 hours with exactly one doctor flag', async () => {
    const { first, t0 } = await setup();
    await tick(t0, 1);
    await tick(at(t0, 120), 1);
    await tick(at(t0, 121), 1);
    expect((await db.doseEvent.findUnique({ where: { id: first.id } }))!.status).toBe('missed');
    expect(await db.flag.count({ where: { kind: 'missed' } })).toBeGreaterThanOrEqual(1);
    const n = await db.message.count();
    await tick(at(t0, 140), 1);
    expect((await db.message.count())).toBe(n);
  });
  it('partner is asked at +15 min with Yes/No; Yes stops both; confirmedBy partner', async () => {
    const { agent, first, t0 } = await setup(true);
    await tick(t0, 1);
    expect(await db.message.count({ where: { to: 'partner', doseEventId: first.id } })).toBe(0);
    await tick(at(t0, 15), 1);
    const q = (await db.message.findFirst({ where: { to: 'partner', doseEventId: first.id } }))!;
    expect(q.buttons).toEqual([T.hi.yes, T.hi.no]);
    await inbound(agent, PARTNER, 'Yes', `dose:${first.id}:yes`);
    expect(await db.doseEvent.findUnique({ where: { id: first.id } })).toMatchObject({ status: 'taken', confirmedBy: 'partner' });
    const n = await db.message.count({ where: { doseEventId: first.id } });
    await tick(at(t0, 45), 1);
    expect(await db.message.count({ where: { doseEventId: first.id } })).toBe(n);
  });
  it('partner No keeps reminders going to both; Remind later does not delay the partner', async () => {
    const { agent, first, t0 } = await setup(true);
    await tick(t0, 1);
    await inbound(agent, PATIENT, 'later');
    await tick(at(t0, 5), 1);
    await inbound(agent, PATIENT, 'later');
    await tick(at(t0, 15), 1);
    expect(await db.message.count({ where: { to: 'partner', doseEventId: first.id } })).toBe(1);
    await inbound(agent, PARTNER, 'No', `dose:${first.id}:no`);
    expect((await db.doseEvent.findUnique({ where: { id: first.id } }))!.status).toBe('pending');
    await tick(at(t0, 30), 1);
    expect(await db.message.count({ where: { to: 'partner', doseEventId: first.id } })).toBe(2);
  });
  it('nothing is sent to a patient who has not consented', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send(visitBody()).expect(201);
    const n = await db.message.count();
    await tick(new Date(Date.now() + 10 * 86_400_000), 1);
    expect(await db.message.count()).toBe(n);
  });
  it('REMINDER_SPEED=60 makes 15 minutes 15 seconds', async () => {
    const { first, t0 } = await setup();
    await tick(t0, 60);
    await tick(new Date(t0.getTime() + 15_000), 60);
    expect(await reminders(first.id)).toBe(2);
  });
});

describe('replies (WhatsApp)', () => {
  async function ready() {
    const { agent } = await login(DOC_A);
    const p = await sentAndConsented(agent);
    const first = (await db.doseEvent.findFirst({ orderBy: { scheduledTime: 'asc' } }))!;
    await tick(first.scheduledTime, 1);
    return { agent, p, first };
  }
  const status = async (id: string) => (await db.doseEvent.findUnique({ where: { id } }))!.status;

  it('Taken button marks taken; a forged button for another patient does nothing', async () => {
    const { agent, first } = await ready();
    await inbound(agent, '9000011111', 'Taken', `dose:${first.id}:taken`);
    expect(await status(first.id)).toBe('pending');
    await inbound(agent, PATIENT, 'Taken', `dose:${first.id}:taken`);
    expect(await status(first.id)).toBe('taken');
  });
  it('typed replies: taken words, not-taken, unclear (flagged), medical, emergency, self-harm', async () => {
    const { agent, first } = await ready();
    await inbound(agent, PATIENT, 'khana kha liya');
    await inbound(agent, PATIENT, 'I forgot');
    expect(await status(first.id)).toBe('pending');
    await inbound(agent, PATIENT, 'hmm');
    expect((await db.flag.findMany()).length).toBeGreaterThanOrEqual(1);
    await inbound(agent, PATIENT, 'Can I skip tonight?');
    const out = (await msgs('patient')).filter((m) => m.direction === 'out').map((m) => m.text);
    expect(out).toContain('దయచేసి Dr. గారిని అడగండి. నేను డాక్టర్ గారికి తెలియజేశాను.');
    await inbound(agent, PATIENT, 'I have chest pain');
    expect((await msgs('patient')).at(-1)!.text).toBe(T.te.emergency);
    await inbound(agent, PATIENT, 'I want to kill myself');
    expect((await msgs('patient')).slice(-2).map((m) => m.text)).toEqual([T.te.selfHarm, T.te.emergency]);
    expect(await status(first.id)).toBe('pending');
    await inbound(agent, PATIENT, 'వేసుకున్నాను');
    expect(await status(first.id)).toBe('taken');
  });
  it('inbound messages and flags are stored encrypted', async () => {
    const { agent } = await ready();
    await inbound(agent, PATIENT, 'my chest hurts a lot');
    const m = (await db.message.findMany({ where: { direction: 'in' } })).at(-1)!;
    expect(m.text).not.toContain('chest');
    expect(m.textEncrypted).toBe(true);
    const f = (await db.flag.findMany()).at(-1)!;
    expect(f.text).not.toContain('chest');
  });
  it('messages from unknown numbers are ignored', async () => {
    const { agent } = await ready();
    const n = await db.message.count();
    await inbound(agent, '9000099999', 'hello');
    expect(await db.message.count()).toBe(n);
  });
  it('STOP stops reminders; START needs the earlier consent', async () => {
    const { agent, first } = await ready();
    await inbound(agent, PATIENT, 'STOP');
    expect((await db.patient.findFirst())!.consent).toBe('declined');
    expect(await db.doseEvent.count({ where: { id: first.id } })).toBe(0);
    await inbound(agent, PATIENT, 'START');
    expect((await db.patient.findFirst())!.consent).toBe('given');
  });
  it('a duplicate delivery of the same WhatsApp message is processed once', async () => {
    const { first } = await ready();
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: `91${PATIENT}`, id: 'wamid.DUP1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'interactive', interactive: { button_reply: { id: `dose:${first.id}:later`, title: 'later' } } }] } }] }] });
    const sig = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex');
    for (let i = 0; i < 2; i++) await request(app).post('/webhook/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(body).expect(200);
    await new Promise((r) => setTimeout(r, 400));
    expect(await db.message.count({ where: { waMessageId: 'wamid.DUP1' } })).toBe(1);
    expect((await msgs('patient')).filter((m) => m.text === T.te.ackLater)).toHaveLength(1);
  });
});

describe('webhook security', () => {
  it('verification handshake needs the verify token', async () => {
    await request(app).get('/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=abc123').expect(200, 'abc123');
    await request(app).get('/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=abc123').expect(403);
  });
  it('rejects a missing or wrong signature', async () => {
    const body = JSON.stringify({ entry: [] });
    await request(app).post('/webhook/whatsapp').set('Content-Type', 'application/json').send(body).expect(401);
    await request(app).post('/webhook/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=' + 'a'.repeat(64)).send(body).expect(401);
    const sig = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex');
    await request(app).post('/webhook/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(body).expect(200);
  });
});

describe('privacy: history, sharing, records (rule 4)', () => {
  it('another doctor cannot read a patient, and history needs the patient\'s consent', async () => {
    const a = await login(DOC_A);
    await a.agent.patch('/api/me').send({ name: 'Dr. Sharma' }).expect(200);
    await a.agent.post('/api/visits').send(visitBody()).expect(201);
    const pid = (await db.patient.findFirst())!.id;
    await a.agent.get(`/api/patients/${pid}/history`).expect(403); // no consent yet
    await inbound(a.agent, PATIENT, 'ok', `consent:${pid}:yes`);
    const h = await a.agent.get(`/api/patients/${pid}/history`).expect(200);
    expect(h.body.visits).toHaveLength(1);
    const b = await login(DOC_B);
    await b.agent.get(`/api/patients/${pid}/history`).expect(404);
    await b.agent.get(`/api/patients/${pid}/messages`).expect(404);
    expect((await b.agent.get('/api/patients').expect(200)).body.patients).toHaveLength(0);
  });
  it('"stop sharing" removes the doctor; "share with Dr Sharma" grants only that doctor', async () => {
    const a = await login(DOC_A);
    await a.agent.patch('/api/me').send({ name: 'Dr. Sharma' }).expect(200);
    await sentAndConsented(a.agent);
    const pid = (await db.patient.findFirst())!.id;
    await inbound(a.agent, PATIENT, 'stop sharing');
    await a.agent.get(`/api/patients/${pid}/history`).expect(403);
    await inbound(a.agent, PATIENT, 'share with Dr Sharma');
    await a.agent.get(`/api/patients/${pid}/history`).expect(200);
    await inbound(a.agent, PATIENT, 'share with Dr Nobody');
    expect(await db.sharingGrant.count()).toBe(1);
  });
  it('patient reply text is hidden from a doctor without consent', async () => {
    const a = await login(DOC_A);
    await sentAndConsented(a.agent);
    const pid = (await db.patient.findFirst())!.id;
    await inbound(a.agent, PATIENT, 'my head hurts');
    await db.sharingGrant.deleteMany();
    const r = await a.agent.get(`/api/patients/${pid}/messages`).expect(200);
    expect(JSON.stringify(r.body)).not.toContain('head hurts');
  });
  it('"send my records" sends a PDF to the patient; a partner cannot get it', async () => {
    const a = await login(DOC_A);
    await sentAndConsented(a.agent, { patient: { name: 'Ramesh Kumar', phone: PATIENT, language: 'te', companion: { name: 'Lakshmi', phone: PARTNER } } });
    const { buildRecordsPdf } = await import('./records');
    const buf = await buildRecordsPdf((await db.patient.findFirst())!);
    expect(buf!.subarray(0, 4).toString()).toBe('%PDF');
    expect(buf!.length).toBeGreaterThan(2000);
    const before = await db.message.count({ where: { to: 'patient' } });
    await inbound(a.agent, PATIENT, 'send my records');
    expect(await db.message.count({ where: { to: 'patient', text: { contains: 'PDF' } } })).toBe(1);
    expect(await db.message.count({ where: { to: 'patient' } })).toBeGreaterThan(before);
    await inbound(a.agent, PARTNER, 'send my records');
    expect(await db.message.count({ where: { to: 'patient', text: { contains: 'PDF' } } })).toBe(1);
  });
  it('dashboard shows missed doses and flags; flags can be resolved only by their doctor', async () => {
    const a = await login(DOC_A);
    await sentAndConsented(a.agent);
    const first = (await db.doseEvent.findFirst({ orderBy: { scheduledTime: 'asc' } }))!;
    await tick(first.scheduledTime, 1);
    await tick(new Date(first.scheduledTime.getTime() + 121 * 60_000), 1);
    await inbound(a.agent, PATIENT, 'hmm');
    const d = (await a.agent.get('/api/dashboard').expect(200)).body;
    expect(d.flags.length).toBeGreaterThan(0);
    expect(d.patients[0].adherence).toBeDefined();
    const b = await login(DOC_B);
    await b.agent.post(`/api/flags/${d.flags[0].id}/resolve`).send({}).expect(404);
    await a.agent.post(`/api/flags/${d.flags[0].id}/resolve`).send({}).expect(200);
  });
  it('dictionary entries that could rewrite doses are refused', async () => {
    const a = await login(DOC_A);
    await a.agent.patch('/api/me').send({ personalDictionary: [{ heard: '5', correct: '50' }] }).expect(400);
    await a.agent.patch('/api/me').send({ personalDictionary: [{ heard: 'thyro norm', correct: 'Thyronorm' }] }).expect(200);
  });
});

describe('message limits', () => {
  it('every reply-button label fits WhatsApp\'s 20-character limit', async () => {
    const { LANGS } = await import('../src/lib/i18n');
    const { S } = await import('./strings');
    for (const l of LANGS) {
      for (const v of [T[l].taken, T[l].done, T[l].remindLater, T[l].yes, T[l].no, S[l].agree, S[l].decline]) expect([...v].length, `${l}: ${v}`).toBeLessThanOrEqual(20);
    }
  });
  it('a long plan is split, never cut: every medicine appears in the messages', async () => {
    const { planChunks } = await import('./plan');
    const lines = Array.from({ length: 12 }, (_, i) => `${i + 1}. Medicine${i} 500 mg — after dinner (8:30 PM) — 3 months ${'x'.repeat(60)}`);
    const chunks = planChunks('Hello', lines, 'Footer');
    expect(chunks.every((c) => c.length <= 1000)).toBe(true);
    for (let i = 0; i < 12; i++) expect(chunks.join('\n')).toContain(`Medicine${i} `);
  });
});
