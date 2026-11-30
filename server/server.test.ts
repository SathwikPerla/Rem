import { createHmac } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { T, normalize, parseDictation } from '@rem/core';
import { templateDef } from './templates';
import { createApp } from './app';
import { decrypt, lookupHash } from './crypto';
import { db } from './db';
import type { Message } from './generated/client';
import { patientInclude } from './people';
import { tick } from './scheduler';
import { R } from './bot/lifecycleStrings';
import { addMember, flush, resetDb } from './test/helpers';

const app = createApp({ devRoutes: true });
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

/** Signs in through the real login-code flow. Owners are created first (accounts come from invites in production). */
async function login(phone: string) {
  if (phone === DOC_A || phone === DOC_B) await addMember(phone, 'OWNER', undefined, 'Dr.');
  const agent = request.agent(app);
  await agent.post('/api/auth/otp/request').send({ phone }).expect(200);
  const r = await agent.post('/api/auth/otp/verify').send({ phone, code: lastCode }).expect(200);
  return { agent, doctor: r.body.doctor };
}

const items = (text: string) => parseDictation(normalize(text)).items;
const RX = 'Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5 once at night for 30 days';

function visitBody(over: Record<string, unknown> = {}, text = RX, phone = PATIENT) {
  return { patient: { name: 'Ramesh Kumar', phone, language: 'te' }, items: items(text), transcript: text, optIn: true, ...over };
}

beforeEach(resetDb);
// The prescription message as a plain SMS, whatever the local .env says.
beforeEach(async () => { const { env } = await import('./config'); env.TWILIO_CHANNEL = 'sms'; });

/** The patient (as one clinic knows them) created by the test. */
const patient = async () => (await db.clinicPatient.findFirst({ include: patientInclude }))!;
const text = (m: Pick<Message, 'bodyEnc'>) => decrypt(m.bodyEnc!);
const pdfMessages = async () => db.message.count({ where: { side: 'patient', kind: 'document', attachment: 'records_pdf' } });

const inbound = (agent: request.Agent, from: string, text: string, payload?: string) => agent.post('/api/dev/inbound').send({ from, text, payload }).expect(200);
const msgs = async (side?: 'patient' | 'partner') => db.message.findMany({ where: side ? { side } : {}, orderBy: { seq: 'asc' } });

async function sentAndConsented(agent: request.Agent, extra: Record<string, unknown> = {}) {
  await agent.post('/api/visits').send(visitBody(extra)).expect(201);
  await flush(); // the 10-second undo window passes and the plan is released: the consent request goes out
  const p = await patient();
  await inbound(agent, PATIENT, 'I agree', `consent:${p.id}:yes`);
  await flush();
  return (await patient());
}

describe('auth', () => {
  beforeEach(() => addMember(DOC_A, 'OWNER', undefined, 'Dr.'));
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
  it('a new doctor signs up with a code on their own phone; a wrong code never logs in', async () => {
    const agent = request.agent(app);
    expect((await agent.post('/api/auth/otp/request').send({ phone: '9999999999' })).status).toBe(200);
    await agent.post('/api/auth/otp/verify').send({ phone: '9999999999', code: lastCode === '000000' ? '111111' : '000000' }).expect(401);
    await agent.post('/api/auth/otp/request').send({ phone: '9999999999' }).expect(200);
    const r = await agent.post('/api/auth/otp/verify').send({ phone: '9999999999', code: lastCode }).expect(200);
    expect(r.body.role).toBe('OWNER');
  });
  it('local/demo setups (OTP_CHANNEL=console) return the login code to show on screen, and it logs in', async () => {
    const agent = request.agent(app);
    const r = await agent.post('/api/auth/otp/request').send({ phone: '9999999997' }).expect(200);
    expect(r.body.code).toMatch(/^\d{6}$/);
    expect(r.body.code).toBe(lastCode);
    await agent.post('/api/auth/otp/verify').send({ phone: '9999999997', code: r.body.code }).expect(200);
  });
  it('when codes are really sent (OTP_CHANNEL=whatsapp) the code is never in the reply', async () => {
    const { env } = await import('./config');
    const was = env.OTP_CHANNEL;
    env.OTP_CHANNEL = 'whatsapp';
    onTestFinished(() => void (env.OTP_CHANNEL = was));
    const r = await request(app).post('/api/auth/otp/request').send({ phone: '9999999996' }).expect(200);
    expect(r.body.code).toBeUndefined();
  });
  it('a phone with a pending invite is sent to the invite link, not given a clinic of its own', async () => {
    const { agent: owner } = await login(DOC_A);
    await owner.post('/api/clinic/invites').send({ phone: '9999999998' }).expect(201);
    const clinics = await db.clinic.count();
    const agent = request.agent(app);
    await agent.post('/api/auth/otp/request').send({ phone: '9999999998' }).expect(200);
    expect((await agent.post('/api/auth/otp/verify').send({ phone: '9999999998', code: lastCode }).expect(409)).body.error).toBe('invite_pending');
    expect(await db.clinic.count()).toBe(clinics);
  });
  it('API needs a login and rejects other origins', async () => {
    await request(app).get('/api/patients').expect(401);
    await request(app).post('/api/auth/otp/request').set('Origin', 'https://evil.example').send({ phone: DOC_A }).expect(403);
  });
  it('phone numbers are not stored in clear', async () => {
    await login(DOC_A);
    const d = (await db.user.findFirst())!;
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
    expect(r.body).toMatchObject({ consent: 'pending', planSent: false, held: true });
    expect(await msgs()).toHaveLength(0); // held for the undo window: nothing is sent yet
    await flush();
    // On WhatsApp only the consent request; the confirmed prescription itself goes by SMS (RX_CHANNEL=sms). No plan, no reminders.
    const m = await msgs();
    expect(m.map((x) => [x.class, x.attachment, x.language]).sort()).toEqual([['consent', null, 'te'], ['plan', 'sms', 'te']]);
    expect(await db.doseEvent.count()).toBe(0);
  });
  it('consent yes sends the plan in the patient language and creates reminders', async () => {
    const { agent } = await login(DOC_A);
    await agent.patch('/api/me').send({ name: 'Dr. Sharma', clinic: 'Sharma Clinic' }).expect(200);
    const p = await sentAndConsented(agent);
    expect(p.messagingConsent).toBe('given');
    const out = (await msgs('patient')).filter((m) => m.direction === 'out');
    expect(out.every((m) => m.language === 'te')).toBe(true);
    const plan = out.map(text).join('\n');
    expect(plan).toContain('నమస్కారం Ramesh Kumar గారు');
    expect(plan).toContain('1. Metformin 500 మి.గ్రా.');
    expect(await db.doseEvent.count()).toBeGreaterThan(0);
    expect(await db.sharingGrant.count()).toBe(1);
    const v = (await db.visit.findFirst())!;
    expect(v.transcriptEnc).not.toContain('Metformin');
    expect(decrypt(v.transcriptEnc!)).toContain('Metformin');
  });
  it('consent no: nothing is sent, doctor is told', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send(visitBody()).expect(201);
    const p = await patient();
    await inbound(agent, PATIENT, 'No', `consent:${p.id}:no`);
    expect((await patient()).messagingConsent).toBe('declined');
    expect(await db.doseEvent.count()).toBe(0);
    // The first plan was never sent (consent declined), so the same medicines again replace it: the doctor confirms the "Replaces:" line first.
    const same = items(RX);
    const pre = await agent.post('/api/visits/preview').send({ patient: visitBody().patient, items: same }).expect(200);
    const again = await agent.post('/api/visits').send(visitBody({ items: same, replacesSeen: pre.body.replaces.map((r: { key: string }) => r.key) })).expect(201);
    expect(again.body.planSent).toBe(false);
  });
  it('a consent button for another patient is ignored', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send(visitBody()).expect(201);
    await inbound(agent, PATIENT, 'I agree', 'consent:someone-else:yes');
    expect((await patient()).messagingConsent).toBe('pending');
  });
  it('same phone with a different name needs the doctor to confirm', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send(visitBody()).expect(201);
    const r = await agent.post('/api/visits').send(visitBody({ patient: { name: 'Sita Devi', phone: PATIENT, language: 'te' } })).expect(409);
    expect(r.body.needsConfirm).toBe(true);
    await agent.post('/api/visits').send(visitBody({ patient: { name: 'Sita Devi', phone: PATIENT, language: 'te' }, confirmName: true })).expect(201);
  });
  it('the partner is messaged only after the patient allows it and the partner agrees (F7)', async () => {
    const { agent } = await login(DOC_A);
    const body = { patient: { name: 'Ramesh Kumar', phone: PATIENT, language: 'te', companion: { name: 'Lakshmi', phone: PARTNER, language: 'hi' } } };
    await agent.post('/api/visits').send(visitBody(body)).expect(201);
    await flush();
    expect(await msgs('partner')).toHaveLength(0);
    const p = await patient();
    expect(p.partnerStatus).toBe('awaiting_patient');
    await inbound(agent, PATIENT, 'ok', `consent:${p.id}:yes`);
    await flush();
    expect(await msgs('partner')).toHaveLength(0); // the patient was asked, the partner not yet
    const ask = (await msgs('patient')).filter((m) => m.buttonActions && (m.buttonActions as string[])[0] === `pa:${p.id}:yes`);
    expect(ask).toHaveLength(1);
    await inbound(agent, PATIENT, 'Allow', `pa:${p.id}:yes`);
    await flush();
    const pm = await msgs('partner');
    expect(pm).toHaveLength(1);
    expect(pm[0].language).toBe('hi');
    expect(pm[0].templateName).toBe('partner_invite');
    expect((await patient()).partnerStatus).toBe('awaiting_partner');
    await inbound(agent, PARTNER, 'I agree', `partner:${p.id}:yes`);
    expect((await patient()).partnerStatus).toBe('active');
  });
  it('rejects malformed input', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send({ patient: { name: 'x', phone: '123', language: 'xx' }, items: [] }).expect(400);
    await agent.post('/api/visits').send(visitBody({ patient: { name: 'R', phone: '12345', language: 'te' } })).expect(400);
  });
});

describe('scheduler (reminders, partner check, missed)', () => {
  // PRODUCT_PLAN 5.3 replaces the old cadence (a reminder per medicine, repeat every 15 minutes): one message per slot, repeat at +30,
  // partner check at +45, silently missed at +120. The detailed timeline tests are in lifecycle.test.ts.
  async function setup(partner = false) {
    const { agent } = await login(DOC_A);
    const body = partner ? { patient: { name: 'Ramesh Kumar', phone: PATIENT, language: 'te', companion: { name: 'Lakshmi', phone: PARTNER, language: 'hi' } } } : {};
    const p = await sentAndConsented(agent, body);
    // The partner flow itself (approval, opt-in) is tested in lifecycle.test.ts; here the partner is already active.
    if (partner) await db.clinicPatient.update({ where: { id: p.id }, data: { partnerStatus: 'active', partnerOptInAt: new Date() } });
    const group = (await db.reminderGroup.findFirst({ orderBy: { scheduledAt: 'asc' } }))!;
    return { agent, p, group, t0: group.scheduledAt };
  }
  const at = (t: Date, m: number) => new Date(t.getTime() + m * 60_000);
  const reminders = async (id: string) => (await db.message.findMany({ where: { reminderGroupId: id, side: 'patient' } })).length;

  it('first reminder at the slot time, one repeat at +30 (not before), with Taken / Remind later', async () => {
    const { group, t0 } = await setup();
    await tick(new Date(t0.getTime() - 60_000), 1);
    expect(await reminders(group.id)).toBe(0);
    await tick(t0, 1);
    expect(await reminders(group.id)).toBe(1);
    await tick(at(t0, 15), 1);
    expect(await reminders(group.id)).toBe(1);
    await tick(at(t0, 30), 1);
    expect(await reminders(group.id)).toBe(2);
    await tick(at(t0, 31), 1);
    expect(await reminders(group.id)).toBe(2);
    const m = (await db.message.findFirst({ where: { reminderGroupId: group.id } }))!;
    expect(m.buttons).toEqual([T.te.taken, T.te.remindLater]);
  });
  it('running the scheduler twice at the same time does not double-send', async () => {
    const { group, t0 } = await setup();
    await Promise.all([tick(t0, 1), tick(t0, 1)]);
    await tick(t0, 1);
    expect(await reminders(group.id)).toBe(1);
  });
  it('missed after 2 hours, silently: no message to the patient and no flag for a single miss', async () => {
    const { group, t0 } = await setup();
    await tick(t0, 1);
    await flush();
    const n = await db.message.count();
    await tick(at(t0, 121), 1);
    expect((await db.reminderGroup.findUnique({ where: { id: group.id } }))!.status).toBe('missed');
    expect(await db.doseEvent.count({ where: { groupId: group.id, status: 'missed' } })).toBeGreaterThan(0);
    expect(await db.flag.count({ where: { kind: { in: ['missed', 'streak'] } } })).toBe(0);
    expect(await db.message.count()).toBe(n);
  });
  it('the partner is asked once, at +45, with Yes/No; Yes stops both; confirmedBy partner', async () => {
    const { agent, group, t0 } = await setup(true);
    await tick(t0, 1);
    await tick(at(t0, 30), 1);
    expect(await db.message.count({ where: { side: 'partner', reminderGroupId: group.id } })).toBe(0);
    await tick(at(t0, 45), 1);
    const q = (await db.message.findFirst({ where: { side: 'partner', reminderGroupId: group.id } }))!;
    expect(q.buttons).toEqual(templateDef('partner_check').buttons.hi);
    await flush();
    await inbound(agent, PARTNER, 'Yes', `dose:${group.id}:yes`);
    expect(await db.doseEvent.findFirst({ where: { groupId: group.id } })).toMatchObject({ status: 'taken', confirmedBy: 'partner' });
    const n = await db.message.count({ where: { reminderGroupId: group.id } });
    await tick(at(t0, 60), 1);
    expect(await db.message.count({ where: { reminderGroupId: group.id } })).toBe(n);
  });
  it('partner No keeps the reminders going; Remind later moves the repeat but not the partner check', async () => {
    // "Remind later" reads the real clock; in quiet hours (22:00-07:00 IST) it rightly sets no snooze. Pin a daytime clock so the
    // test means the same thing whenever it runs. Only Date is faked: timers stay real for the DB driver.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-27T05:30:00Z')); // 11:00 IST
    onTestFinished(() => void vi.useRealTimers());
    const { agent, group, t0 } = await setup(true);
    await tick(t0, 1);
    await flush();
    await inbound(agent, PATIENT, 'later');
    const snoozed = (await db.reminderGroup.findUnique({ where: { id: group.id } }))!;
    expect(snoozed.snoozeUntil!.getTime()).toBeGreaterThan(Date.now() - 1); // set from the real clock of the reply
    await tick(at(t0, 45), 1);
    expect(await db.message.count({ where: { side: 'partner', reminderGroupId: group.id } })).toBe(1);
    await inbound(agent, PARTNER, 'No', `dose:${group.id}:no`);
    expect((await db.doseEvent.findFirst({ where: { groupId: group.id } }))!.status).toBe('pending');
  });
  it('nothing is sent to a patient who has not consented', async () => {
    const { agent } = await login(DOC_A);
    await agent.post('/api/visits').send(visitBody()).expect(201);
    await flush();
    const n = await db.message.count();
    await tick(new Date(Date.now() + 10 * 86_400_000), 1);
    expect(await db.message.count()).toBe(n);
  });
  it('REMINDER_SPEED=60 makes the +30 minute repeat 30 seconds', async () => {
    const { group, t0 } = await setup();
    await tick(t0, 60);
    await tick(new Date(t0.getTime() + 30_000), 60);
    expect(await reminders(group.id)).toBe(2);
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
    await inbound(agent, '9000011111', 'Taken', `dose:${first.groupId}:taken`);
    expect(await status(first.id)).toBe('pending');
    await inbound(agent, PATIENT, 'Taken', `dose:${first.groupId}:taken`);
    expect(await status(first.id)).toBe('taken');
  });
  it('typed replies: taken words, not-taken, unclear (flagged), medical, emergency, self-harm', async () => {
    const { agent, first } = await ready();
    await inbound(agent, PATIENT, 'khana kha liya');
    await inbound(agent, PATIENT, 'I forgot');
    expect(await status(first.id)).toBe('pending');
    const flagged = () => db.flag.count({ where: { kind: 'question' } });
    const before = await flagged();
    await inbound(agent, PATIENT, 'hmm');
    expect(await flagged()).toBe(before); // one or two words are not flagged (01-features 3.4 "unclear")
    await inbound(agent, PATIENT, 'the weather today is very nice here');
    expect(await db.flag.count({ where: { kind: 'question', priority: 'P2' } })).toBe(1); // 3 words or more: one P2 "unread message" per person per day
    expect(await status(first.id)).toBe('pending');
    await inbound(agent, PATIENT, 'Can I skip tonight?');
    const out = (await msgs('patient')).filter((m) => m.direction === 'out').map(text);
    // The medical question is not answered; since the P2a safety review the reply also carries the 108 line (never removed).
    const asked = out.find((t) => t.startsWith('దయచేసి Dr. గారిని అడగండి. నేను డాక్టర్ గారికి తెలియజేశాను.'));
    expect(asked).toContain(T.te.emergency);
    await inbound(agent, PATIENT, 'I have chest pain');
    // F1: the 108 line comes first, then "I have sent this to Dr" (this clinic's doctor is named "Dr.").
    expect(text((await msgs('patient')).filter((m) => m.direction === 'out').at(-1)!).split('\n')[0]).toBe(T.te.emergency);
    await inbound(agent, PATIENT, 'I want to kill myself');
    const sh = text((await msgs('patient')).filter((m) => m.direction === 'out').at(-1)!).split('\n');
    expect(sh[0]).toBe(T.te.emergency);
    expect(sh).toContain(T.te.selfHarm);
    expect(await status(first.id)).toBe('pending');
    await inbound(agent, PATIENT, 'వేసుకున్నాను');
    expect(await status(first.id)).toBe('taken');
  });
  it('inbound messages and flags are stored encrypted', async () => {
    const { agent } = await ready();
    await inbound(agent, PATIENT, 'my chest hurts a lot');
    const m = (await db.message.findMany({ where: { direction: 'in' } })).at(-1)!;
    expect(m.bodyEnc).not.toContain('chest');
    expect(text(m)).toBe('my chest hurts a lot');
    const f = (await db.flag.findMany()).at(-1)!;
    expect(f.textEnc).not.toContain('chest');
  });
  it('an unknown number gets one fixed notice per 30 days and its text is not stored (5.2)', async () => {
    const { agent } = await ready();
    const n = await db.message.count({ where: { direction: 'in' } });
    await inbound(agent, '9000099999', 'hello');
    await inbound(agent, '9000099999', 'hello again');
    expect(await db.message.count({ where: { direction: 'in' } })).toBe(n); // nothing they wrote is stored
    const notices = (await db.message.findMany({ where: { direction: 'out', contact: { phoneHash: lookupHash('9000099999') } } })).map(text);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain('Rem');
    expect(await db.clinicPatient.count()).toBe(1); // no patient record is created or touched
  });
  it('STOP stops reminders; START needs the earlier consent', async () => {
    const { agent, first } = await ready();
    await inbound(agent, PATIENT, 'STOP');
    expect((await patient()).messagingConsent).toBe('withdrawn');
    // F3: STOP pauses doses, it does not delete them.
    expect((await db.doseEvent.findUnique({ where: { id: first.id } }))!.status).toBe('paused');
    await inbound(agent, PATIENT, 'START');
    expect((await patient()).messagingConsent).toBe('given');
    expect(await db.doseEvent.count({ where: { status: 'paused' } })).toBe(0);
  });
  it('a duplicate delivery of the same WhatsApp message is processed once', async () => {
    const { first } = await ready();
    const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: `91${PATIENT}`, id: 'wamid.DUP1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'interactive', interactive: { button_reply: { id: `dose:${first.groupId}:later`, title: 'later' } } }] } }] }] });
    const sig = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex');
    for (let i = 0; i < 2; i++) await request(app).post('/webhook/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(body).expect(200);
    expect(await db.webhookEvent.count()).toBe(1); // stored once, answered 200 both times, nothing processed in the request
    await flush();
    expect(await db.message.count({ where: { waMessageId: 'wamid.DUP1' } })).toBe(1);
    // "Remind later" now names the time (or, in quiet hours, says no more reminders): exactly one such reply, not two.
    expect((await msgs('patient')).filter((m) => m.direction === 'out' && (text(m) === R.te.noMoreReminders || text(m).includes('మళ్లీ గుర్తు చేస్తాను')))).toHaveLength(1);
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
    await flush();
    const pid = (await patient()).id;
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
    const pid = (await patient()).id;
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
    const pid = (await patient()).id;
    await inbound(a.agent, PATIENT, 'my head hurts');
    await db.sharingGrant.deleteMany();
    const r = await a.agent.get(`/api/patients/${pid}/messages`).expect(200);
    expect(JSON.stringify(r.body)).not.toContain('head hurts');
  });
  it('the prescription goes by SMS once, in the patient\'s language, with a link that opens only its PDF', async () => {
    const a = await login(DOC_A);
    const r = await a.agent.post('/api/visits').send(visitBody()).expect(201);
    expect(await db.message.count({ where: { attachment: 'sms' } })).toBe(0); // nothing during the undo window (rule 2)
    await flush();
    await flush(); // a second release pass sends nothing again
    const sms = await db.message.findMany({ where: { side: 'patient', attachment: 'sms' } });
    expect(sms).toHaveLength(1);
    expect(sms[0]).toMatchObject({ kind: 'text', class: 'plan', status: 'sent', mock: true, language: 'te' });
    const body = text(sms[0]);
    expect(body).toContain('Ramesh Kumar');
    expect(body).toContain('Metformin');
    expect(body).toContain('Amlodipine');
    const link = body.match(/\/api\/p\/(\S+)/);
    expect(link).toBeTruthy();
    expect(link![1]).not.toContain(PATIENT);
    // No login needed: the signed link is the key. It opens a real PDF of this visit.
    const pdf = await request(app).get(`/api/p/${link![1]}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(pdf.headers['content-type']).toMatch(/application\/pdf/);
    expect(pdf.headers['cache-control']).toBe('no-store');
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    // A changed link, or another visit's id under this signature, opens nothing.
    const [, exp, sig] = link![1].split('.');
    await request(app).get(`/api/p/${link![1].slice(0, -2)}xx`).expect(404);
    await request(app).get(`/api/p/x${r.body.visitId ?? 'nope'}.${exp}.${sig}`).expect(404);
    // The WhatsApp side still carries the consent request; the prescription is not also sent there as a document.
    expect(await db.message.count({ where: { attachment: 'rx_pdf' } })).toBe(0);
    expect(await db.message.count({ where: { class: 'consent' } })).toBe(1);
  });
  it('an undone plan, or a patient with no opt-in, gets no prescription SMS', async () => {
    const { env } = await import('./config');
    const hold = env.UNDO_HOLD_MS;
    env.UNDO_HOLD_MS = 10_000; // the real undo window (tests default to none)
    onTestFinished(() => void (env.UNDO_HOLD_MS = hold));
    const a = await login(DOC_A);
    const r = await a.agent.post('/api/visits').send(visitBody()).expect(201);
    await a.agent.post(`/api/visits/${r.body.visitId}/cancel`).send({}).expect(200);
    await flush();
    await a.agent.post('/api/visits').send(visitBody({ optIn: false }, RX, '9876543211')).expect(201);
    await flush();
    expect(await db.message.count({ where: { attachment: 'sms' } })).toBe(0);
  });
  it('"send my records" sends a PDF to the patient; a partner cannot get it', async () => {
    const a = await login(DOC_A);
    await sentAndConsented(a.agent, { patient: { name: 'Ramesh Kumar', phone: PATIENT, language: 'te', companion: { name: 'Lakshmi', phone: PARTNER } } });
    const { buildRecordsPdf } = await import('./records');
    const buf = await buildRecordsPdf((await patient()).id);
    expect(buf!.subarray(0, 4).toString()).toBe('%PDF');
    expect(buf!.length).toBeGreaterThan(2000);
    // The prescription went by SMS (with its PDF link) when the plan was released, not as a WhatsApp document.
    expect(await db.message.count({ where: { side: 'patient', attachment: 'sms' } })).toBe(1);
    expect(await db.message.count({ where: { side: 'patient', attachment: 'rx_pdf' } })).toBe(0);
    const before = await db.message.count({ where: { side: 'patient' } });
    await inbound(a.agent, PATIENT, 'send my records');
    expect(await pdfMessages()).toBe(1);
    expect(await db.message.count({ where: { side: 'patient' } })).toBeGreaterThan(before);
    await inbound(a.agent, PARTNER, 'send my records');
    expect(await pdfMessages()).toBe(1);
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
    const { LANGS } = await import('@rem/core');
    for (const l of LANGS) {
      for (const v of [T[l].taken, T[l].done, T[l].remindLater, T[l].yes, T[l].no, ...templateDef('consent_request').buttons[l]!]) expect([...v].length, `${l}: ${v}`).toBeLessThanOrEqual(20);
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
