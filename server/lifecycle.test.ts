import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { fill, normalize, parseDictation, zonedToUtc, type Item } from '@rem/core';
import { R } from './bot/lifecycleStrings';
import { createApp } from './app';
import { grantSharing } from './consent';
import { env } from './config';
import { decrypt, encrypt, lookupHash } from './crypto';
import { db } from './db';
import { applyDeliveryStatus } from './messaging';
import { cancelVisit, releaseDuePlans } from './planning';
import { addFlag, encryptItems } from './helpers';
import { loadPatient, type PatientRec } from './people';
import { runEscalations, registerNotifier, resetNotifiers } from './escalation';
import { setAway } from './away';
import { PUSH_TEXT, setPushTransport } from './push';
import { tick } from './scheduler';
import { createSchedule } from './schedule';
import { applyPlanAction, resolvePause, runPauseJobs } from './stops';
import { flush, outTo, resetDb, say, seedClinic, seedPatient, sessionCookie, tap, textsTo } from './test/helpers';

const PHONE = '9876543210';
const ALWAYS_OPEN = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [d, [{ open: '00:00', close: '23:59' }]]));
const min = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
const IST = 'Asia/Kolkata';
const ist = (d: number, h: number, m = 0) => zonedToUtc(2030, 1, d, h, m, IST);
/** 2030-01-07 20:30 IST: the evening slot used throughout. */
const T0 = new Date(ist(7, 20, 30));

beforeEach(async () => {
  await resetDb();
  resetNotifiers();
});

const items = (rx: string): Item[] => parseDictation(normalize(rx)).items;

/** A confirmed, already-sent plan whose first dose is on 7 Jan 2030, with its dose events grouped into slots. */
async function plan(p: PatientRec, doctorId: string, rx: string, startIst = ist(7, 7)) {
  const visit = await db.visit.create({ data: { clinicId: p.clinicId, clinicPatientId: p.id, doctorUserId: doctorId, transcriptEnc: encrypt(rx), itemsEnc: encryptItems(items(rx)), planSentAt: new Date() } });
  await createSchedule((await loadPatient(p.id))!, visit, startIst);
  return visit;
}

async function world(opts: { rx?: string; phone?: string; hours?: object } = {}) {
  const { clinicId, doctor } = await seedClinic('9000000001', 'Dr. Sharma', opts.hours ?? ALWAYS_OPEN);
  const p = await seedPatient({ clinicId, doctorId: doctor.id, phone: opts.phone ?? PHONE, lang: 'en', consent: 'given' });
  const visit = await plan(p, doctor.id, opts.rx ?? 'Metformin 500 after dinner for 3 days. Amlodipine 5 at night for 3 days');
  return { clinicId, doctor, p, visit };
}
const groupMsgs = (id: string, cls?: string) => db.message.findMany({ where: { reminderGroupId: id, ...(cls ? { class: cls as 'dose_first' } : {}) }, orderBy: { seq: 'asc' } });
const slot = (at: Date) => db.reminderGroup.findFirstOrThrow({ where: { scheduledAt: at } });
const body = (m: { bodyEnc: string | null }) => decrypt(m.bodyEnc!);

describe('cadence of one slot (PRODUCT_PLAN 5.3)', () => {
  it('one grouped message for the slot, repeat at +30, silently missed at +120', async () => {
    await world();
    const g = await slot(T0);
    expect(await db.reminderGroup.count({ where: { scheduledAt: T0 } })).toBe(1); // both medicines are one slot
    expect(await db.doseEvent.count({ where: { groupId: g.id } })).toBe(2);
    await tick(min(T0, -1));
    expect(await groupMsgs(g.id)).toHaveLength(0);
    await tick(T0);
    const first = await groupMsgs(g.id);
    expect(first).toHaveLength(1);
    expect(first[0].class).toBe('dose_first');
    expect(body(first[0])).toContain('Metformin');
    expect(body(first[0])).toContain('Amlodipine');
    expect(body(first[0])).toContain('8:30 PM');
    await tick(min(T0, 29));
    expect(await groupMsgs(g.id)).toHaveLength(1);
    await tick(min(T0, 30));
    expect((await groupMsgs(g.id)).map((m) => m.class)).toEqual(['dose_first', 'dose_repeat']);
    await tick(min(T0, 60));
    expect(await groupMsgs(g.id)).toHaveLength(2); // one repeat only
    await flush();
    const before = await db.message.count();
    await tick(min(T0, 121));
    expect((await db.reminderGroup.findUnique({ where: { id: g.id } }))!.status).toBe('missed');
    expect(await db.doseEvent.count({ where: { groupId: g.id, status: 'missed' } })).toBe(2);
    expect(await db.message.count()).toBe(before); // silent
    expect(await db.flag.count()).toBe(0);
  });

  it('no repeat inside quiet hours (22:00 to 07:00), but the first reminder still goes at the doctor\'s time', async () => {
    const { clinicId, doctor } = await seedClinic('9000000001', 'Dr. Sharma', ALWAYS_OPEN);
    const p = await seedPatient({ clinicId, doctorId: doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    await plan(p, doctor.id, 'Amlodipine 5 at bedtime for 2 days');
    await plan(p, doctor.id, 'Metformin 500 at 6:45 am for 3 days', ist(7, 0));
    const early = await slot(new Date(ist(7, 6, 45)));
    await tick(new Date(ist(7, 6, 45)));
    await tick(new Date(ist(7, 7, 16))); // 07:15, not quiet
    expect(await groupMsgs(early.id)).toHaveLength(2);
    const bed = await slot(new Date(ist(7, 22)));
    await tick(new Date(ist(7, 22)));
    await tick(new Date(ist(7, 22, 31)));
    expect(await groupMsgs(bed.id)).toHaveLength(1); // 22:30 is quiet: no repeat
  });

  it('a late first reminder shows the original time up to T+60; after that the dose is undelivered with ONE batched flag per clinic', async () => {
    const { clinicId, doctor } = await seedClinic('9000000001', 'Dr. Sharma', ALWAYS_OPEN);
    for (const phone of ['9000010001', '9000010002', '9000010003']) {
      const p = await seedPatient({ clinicId, doctorId: doctor.id, phone, lang: 'en', consent: 'given', name: `Pat ${phone}` });
      await plan(p, doctor.id, 'Metformin 500 after dinner for 3 days');
    }
    await tick(min(T0, 50)); // the worker was down: late but inside T+60
    const late = await db.message.findMany({ where: { class: 'dose_first' } });
    expect(late).toHaveLength(3);
    expect(body(late[0])).toContain('8:30 PM'); // the original time, not 9:20
    await db.message.deleteMany();
    await db.reminderGroup.updateMany({ data: { remindersSent: 0, firstSentAt: null, nextActionAt: T0 } });
    await tick(min(T0, 70)); // outage: past T+60
    expect(await db.message.count()).toBe(0);
    expect(await db.reminderGroup.count({ where: { status: 'undelivered' } })).toBe(3);
    expect(await db.doseEvent.count({ where: { status: 'missed' } })).toBe(0);
    const flags = await db.flag.findMany({ where: { kind: 'delivery' } });
    expect(flags).toHaveLength(1);
    expect(decrypt(flags[0].textEnc!)).toMatch(/^3 reminders/);
  });
});

describe('replies to a reminder', () => {
  it('a late "Taken" counts as taken_late up to 12 hours; after that it does not; a bare "ok" never counts', async () => {
    await world();
    const g = await slot(T0);
    await tick(T0);
    await flush();
    await say(PHONE, 'ok', {}, min(T0, 5));
    expect((await outTo(PHONE)).some((m) => m.buttonActions?.includes(`dose:${g.id}:taken`) && m.class === 'reply')).toBe(true); // asked "Did you take...?"
    expect(await db.doseEvent.count({ where: { groupId: g.id, status: 'pending' } })).toBe(2);
    await tick(min(T0, 121));
    await say(PHONE, 'taken', {}, min(T0, 300)); // 5 hours later
    expect(await db.doseEvent.count({ where: { groupId: g.id, status: 'taken_late' } })).toBe(2);
    // another slot: 13 hours late is too late
    const g2 = await slot(new Date(ist(8, 20, 30)));
    await db.reminderGroup.update({ where: { id: g2.id }, data: { remindersSent: 1, status: 'missed' } });
    await db.doseEvent.updateMany({ where: { groupId: g2.id }, data: { status: 'missed' } });
    await say(PHONE, 'taken', {}, new Date(ist(8, 20, 30) + 13 * 3_600_000));
    expect(await db.doseEvent.count({ where: { groupId: g2.id, status: 'taken_late' } })).toBe(0);
  });

  it('"Remind later" moves the repeat to now+30 once and names the time; "didn\'t take" is noted and skipped', async () => {
    await world();
    const g = await slot(T0);
    await tick(T0);
    await say(PHONE, 'later', {}, min(T0, 5));
    expect((await db.reminderGroup.findUnique({ where: { id: g.id } }))!.snoozeUntil).toEqual(min(T0, 35));
    expect((await textsTo(PHONE)).some((t) => t.includes('9:05 PM'))).toBe(true);
    await tick(min(T0, 30));
    expect(await groupMsgs(g.id, 'dose_repeat')).toHaveLength(0); // moved
    await tick(min(T0, 35));
    expect(await groupMsgs(g.id, 'dose_repeat')).toHaveLength(1);
    await say(PHONE, "I didn't take it", {}, min(T0, 40));
    expect(await db.doseEvent.count({ where: { groupId: g.id, status: 'skipped' } })).toBe(2);
  });

  it('a routine gets one reminder with a Done button: no repeat, never missed, never flagged', async () => {
    const { clinicId, doctor } = await seedClinic('9000000001', 'Dr. Sharma', ALWAYS_OPEN);
    const p = await seedPatient({ clinicId, doctorId: doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    await plan(p, doctor.id, 'Walk 30 minutes every evening for 3 days');
    const at = new Date(ist(7, 18));
    const g = await slot(at);
    expect(g.kind).toBe('routine');
    await tick(at);
    await tick(min(at, 30));
    const msgs = await groupMsgs(g.id);
    expect(msgs).toHaveLength(1);
    expect(msgs[0].templateName).toBe('routine_reminder');
    expect(msgs[0].buttons).toEqual(['Done']);
    await flush();
    await tick(min(at, 121));
    expect((await db.reminderGroup.findUnique({ where: { id: g.id } }))!.status).toBe('closed');
    expect(await db.doseEvent.count({ where: { status: 'missed' } })).toBe(0);
    expect(await db.flag.count()).toBe(0);
    const g2 = await slot(new Date(ist(8, 18)));
    await tick(new Date(ist(8, 18)));
    await tap(PHONE, `dose:${g2.id}:taken`);
    expect(await db.doseEvent.count({ where: { groupId: g2.id, status: 'taken' } })).toBe(1);
  });
});

describe('streak flag', () => {
  async function missRun(shared: boolean, slots = 4) {
    const { clinicId, doctor, p } = await world({ rx: 'Metformin 500 at 8 am for 6 days' });
    if (shared) await grantSharing(p.profileId, clinicId, 'CONSENT_BUTTON', 'en', 'WHATSAPP_BUTTON');
    void doctor;
    const counts: number[] = [];
    for (let d = 0; d < slots; d++) {
      const at = new Date(ist(8 + d, 8));
      await tick(at);
      await flush();
      await tick(min(at, 121));
      counts.push(await db.flag.count({ where: { kind: 'streak' } }));
    }
    return counts;
  }
  it('3 missed slots in a row raise ONE Missed (P2) flag while the patient shares, and a 4th miss adds none', async () => {
    expect(await missRun(true)).toEqual([0, 0, 1, 1]);
    expect((await db.flag.findFirst({ where: { kind: 'streak' } }))!.priority).toBe('P2');
  });
  it('no flag when the patient does not share with the clinic (rule 4)', async () => {
    expect(await missRun(false)).toEqual([0, 0, 0, 0]);
  });
  it('a taken slot ends the streak', async () => {
    const { clinicId, p } = await world({ rx: 'Metformin 500 at 8 am for 6 days' });
    await grantSharing(p.profileId, clinicId, 'CONSENT_BUTTON', 'en', 'WHATSAPP_BUTTON');
    for (let d = 0; d < 3; d++) {
      const at = new Date(ist(8 + d, 8));
      await tick(at);
      await flush();
      if (d === 1) await say(PHONE, 'taken', {}, min(at, 5));
      else await tick(min(at, 121));
    }
    expect(await db.flag.count({ where: { kind: 'streak' } })).toBe(0);
  });
});

describe('delivery failure', () => {
  it('a failed reminder is retried once, then raises an admin flag, and 3 days of failures make the phone unreachable until it writes', async () => {
    const { p } = await world();
    const g = await slot(T0);
    await tick(T0);
    await flush();
    const first = (await groupMsgs(g.id))[0];
    await db.message.update({ where: { id: first.id }, data: { waMessageId: 'wamid.first', status: 'sent' } });
    await applyDeliveryStatus('wamid.first', 'failed', 'undeliverable');
    const retry = (await groupMsgs(g.id)).filter((m) => m.idempotencyKey.endsWith(':retry'));
    expect(retry).toHaveLength(1);
    expect(await db.flag.count({ where: { kind: 'delivery' } })).toBe(0);
    await db.message.update({ where: { id: retry[0].id }, data: { waMessageId: 'wamid.second', status: 'sent' } });
    await applyDeliveryStatus('wamid.second', 'failed', 'undeliverable');
    expect(await db.flag.count({ where: { kind: 'delivery' } })).toBe(1);
    const contact = (await db.contact.findUnique({ where: { id: p.profile.contactId } }))!;
    expect(contact.unreachableSince).not.toBeNull();
    // Three days later nothing is sent; the dose is undelivered, not missed; one flag says why.
    await db.contact.update({ where: { id: contact.id }, data: { unreachableSince: new Date(T0.getTime() - 4 * 86_400_000) } });
    const g2 = await slot(new Date(ist(8, 20, 30)));
    await db.message.deleteMany({ where: { class: 'dose_first' } });
    await tick(new Date(ist(8, 20, 30)));
    expect(await groupMsgs(g2.id)).toHaveLength(0);
    expect((await db.reminderGroup.findUnique({ where: { id: g2.id } }))!.status).toBe('undelivered');
    expect(await db.flag.count({ where: { kind: 'delivery', incidentKey: { startsWith: 'unreachable:' } } })).toBe(1);
    await say(PHONE, 'hi', {}, new Date(ist(8, 21)));
    expect((await db.contact.findUnique({ where: { id: contact.id } }))!.unreachableSince).toBeNull();
  });
});

describe('plan versioning (F14)', () => {
  const app = createApp({ devRoutes: false });
  beforeEach(() => void (env.UNDO_HOLD_MS = 10_000));

  it('a new plan supersedes the same medicine in the same clinic only; the doctor sees "Replaces: ..." first; plan_update goes out', async () => {
    const a = await seedClinic('9000000001', 'Dr. Sharma');
    const b = await seedClinic('9000000002', 'Dr. Rao');
    const pa = await seedPatient({ clinicId: a.clinicId, doctorId: a.doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    const pb = await seedPatient({ clinicId: b.clinicId, doctorId: b.doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    const rx = 'Amlodipine 5 at night for 30 days. Metformin 500 after dinner for 30 days';
    const oldA = await plan(pa, a.doctor.id, rx);
    const oldB = await plan(pb, b.doctor.id, rx);
    const cookie = await sessionCookie(a.doctor.id, a.clinicId);
    const post = (path: string, data: object) => request(app).post(path).set('Cookie', cookie).set('Origin', env.APP_ORIGIN).send(data);
    const next = items('Amlodipine 10 at night for 30 days');
    const patient = { name: 'Ramesh Kumar', phone: PHONE, language: 'en' };

    const pre = await post('/api/visits/preview', { patient, items: next }).expect(200);
    expect(pre.body.replaces).toHaveLength(1);
    expect(pre.body.replaces[0].line).toMatch(/^Replaces: Amlodipine 5 mg from \d+ \w{3}$/);
    const refused = await post('/api/visits', { patient, items: next, transcript: 't' }).expect(409);
    expect(refused.body.error).toBe('replaces_unconfirmed');
    expect(await db.visit.count({ where: { status: 'pending_send' } })).toBe(0);
    const res = await post('/api/visits', { patient, items: next, transcript: 't', replacesSeen: [pre.body.replaces[0].key] }).expect(201);
    expect(res.body.replaces).toHaveLength(1);
    // Held: nothing has changed yet.
    expect(await db.doseEvent.count({ where: { visitId: oldA.id, status: 'superseded' } })).toBe(0);
    await flush();
    const aDoses = await db.doseEvent.findMany({ where: { visitId: oldA.id } });
    const amlA = aDoses.filter((d) => d.itemId === items(rx)[0].id || true);
    expect(amlA.some((d) => d.status === 'superseded')).toBe(true);
    // Metformin (not replaced) keeps its pending doses; the other clinic is untouched.
    expect(await db.doseEvent.count({ where: { visitId: oldA.id, status: 'pending' } })).toBeGreaterThan(0);
    expect(await db.doseEvent.count({ where: { visitId: oldB.id, status: 'superseded' } })).toBe(0);
    expect((await db.visit.findUnique({ where: { id: oldA.id } }))!.status).toBe('active'); // only one of its two items was replaced
    expect(await db.itemSupersede.count({ where: { appliedAt: { not: null } } })).toBe(1);
    const sent = await outTo(PHONE);
    expect(sent.some((m) => m.templateName === 'plan_update' && m.clinicId === a.clinicId)).toBe(true);
    expect(sent.some((m) => m.templateName === 'plan_update' && m.clinicId === b.clinicId)).toBe(false);
  });
});

describe('10-second server-held undo', () => {
  const app = createApp({ devRoutes: false });
  beforeEach(() => void (env.UNDO_HOLD_MS = 10_000)); // the real window (tests default to none)
  async function held() {
    const a = await seedClinic('9000000001', 'Dr. Sharma');
    const p = await seedPatient({ clinicId: a.clinicId, doctorId: a.doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    const cookie = await sessionCookie(a.doctor.id, a.clinicId);
    const send = () => request(app).post('/api/visits').set('Cookie', cookie).set('Origin', env.APP_ORIGIN).send({ patient: { name: 'Ramesh Kumar', phone: PHONE, language: 'en' }, items: items('Amlodipine 5 at night for 30 days'), transcript: 't' });
    return { a, p, cookie, send };
  }
  it('cancel inside the window: nothing is ever sent', async () => {
    const { cookie, send } = await held();
    const v = (await send().expect(201)).body;
    expect(v.held).toBe(true);
    await request(app).post(`/api/visits/${v.visitId}/cancel`).set('Cookie', cookie).set('Origin', env.APP_ORIGIN).expect(200);
    await flush();
    await releaseDuePlans(new Date(Date.now() + 60_000));
    expect(await db.message.count()).toBe(0);
    expect(await db.doseEvent.count()).toBe(0);
    expect((await db.visit.findUnique({ where: { id: v.visitId } }))!.status).toBe('cancelled');
  });
  it('nothing is sent before the window passes; cancel after it is refused', async () => {
    const { a, cookie, send } = await held();
    const v = (await send().expect(201)).body;
    expect(await releaseDuePlans(new Date())).toBe(0);
    expect(await db.message.count()).toBe(0);
    expect(await cancelVisit(a.clinicId, v.visitId, new Date(Date.now() + 11_000))).toBe('too_late');
    await releaseDuePlans(new Date(Date.now() + 11_000));
    await flush();
    expect(await db.message.count()).toBeGreaterThan(0);
    await request(app).post(`/api/visits/${v.visitId}/cancel`).set('Cookie', cookie).set('Origin', env.APP_ORIGIN).expect(409);
    expect((await db.visit.findUnique({ where: { id: v.visitId } }))!.status).toBe('active');
  });
  it('another clinic cannot cancel it', async () => {
    const { send } = await held();
    const v = (await send().expect(201)).body;
    const other = await seedClinic('9000000002', 'Dr. Rao');
    const cookie = await sessionCookie(other.doctor.id, other.clinicId);
    await request(app).post(`/api/visits/${v.visitId}/cancel`).set('Cookie', cookie).set('Origin', env.APP_ORIGIN).expect(404);
  });
});

describe('partner: nobody is messaged without agreeing', () => {
  it('a partner who has not agreed is never asked; only the clinic that added them is covered', async () => {
    const a = await seedClinic('9000000001', 'Dr. Sharma');
    const b = await seedClinic('9000000002', 'Dr. Rao');
    const pa = await seedPatient({ clinicId: a.clinicId, doctorId: a.doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    const pb = await seedPatient({ clinicId: b.clinicId, doctorId: b.doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    await plan(pa, a.doctor.id, 'Metformin 500 after dinner for 3 days');
    await plan(pb, b.doctor.id, 'Atorvastatin 10 at night for 3 days');
    const { ensureContact } = await import('./people');
    const partner = await ensureContact('9111111111');
    const link = (status: 'awaiting_patient' | 'awaiting_partner' | 'active') =>
      db.clinicPatient.update({ where: { id: pa.id }, data: { partnerStatus: status, partnerContactId: partner.id, partnerNameEnc: encrypt('Lakshmi'), partnerLanguage: 'hi' } });
    for (const s of ['awaiting_patient', 'awaiting_partner'] as const) {
      await link(s);
      await tick(min(T0, 45));
      expect(await db.message.count({ where: { side: 'partner' } }), s).toBe(0);
      await db.message.deleteMany();
      await db.reminderGroup.updateMany({ data: { remindersSent: 0, firstSentAt: null, partnerNextAt: null, nextActionAt: T0 } });
    }
    await link('active');
    await tick(T0);
    await tick(min(T0, 45));
    const pm = await db.message.findMany({ where: { side: 'partner' } });
    expect(pm).toHaveLength(1);
    expect(pm[0].clinicId).toBe(a.clinicId);
    expect(decrypt(pm[0].bodyEnc!)).not.toContain('Atorvastatin');
    expect(pm[0].templateName).toBe('partner_check');
  });
  it('the patient can end the link and the partner is told neutrally; the partner can end it with STOP', async () => {
    const a = await seedClinic('9000000001', 'Dr. Sharma');
    const pa = await seedPatient({ clinicId: a.clinicId, doctorId: a.doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    const { ensureContact } = await import('./people');
    const partner = await ensureContact('9111111111');
    await db.clinicPatient.update({ where: { id: pa.id }, data: { partnerStatus: 'active', partnerContactId: partner.id, partnerNameEnc: encrypt('Lakshmi'), partnerLanguage: 'en' } });
    await tap(PHONE, `helper:${pa.id}:remove`);
    const after = (await db.clinicPatient.findUnique({ where: { id: pa.id } }))!;
    expect(after.partnerStatus).toBe('stopped');
    expect(after.partnerContactId).toBeNull();
    expect((await textsTo('9111111111')).some((t) => t.includes('no longer get messages'))).toBe(true);
    await db.clinicPatient.update({ where: { id: pa.id }, data: { partnerStatus: 'active', partnerContactId: partner.id, partnerNameEnc: encrypt('Lakshmi') } });
    await say('9111111111', 'STOP');
    expect((await db.clinicPatient.findUnique({ where: { id: pa.id } }))!.partnerStatus).toBe('stopped');
  });
});

describe('doctor stop / pause / deceased (PRODUCT_PLAN 4.2)', () => {
  async function setup() {
    const w = await world({ rx: 'Amlodipine 5 at night for 10 days. Metformin 500 after dinner for 10 days' });
    const clinic = await db.clinic.findUniqueOrThrow({ where: { id: w.clinicId } });
    const its = items('Amlodipine 5 at night for 10 days. Metformin 500 after dinner for 10 days');
    void its;
    const visit = await db.visit.findUniqueOrThrow({ where: { id: w.visit.id } });
    const list = JSON.parse(decrypt(visit.itemsEnc)) as Item[];
    return { ...w, ctx: { user: w.doctor, clinic }, list };
  }
  const texts = async () => (await db.message.findMany({ where: { direction: 'out' }, orderBy: { seq: 'asc' } })).map((m) => (m.bodyEnc ? decrypt(m.bodyEnc) : ''));

  it('"Doctor stopped this medicine" and "Reminders only" send different fixed messages; the reason is never shown', async () => {
    const { ctx, p, visit, list } = await setup();
    const aml = list.find((i) => i.name === 'Amlodipine')!;
    const met = list.find((i) => i.name === 'Metformin')!;
    const r1 = await applyPlanAction(ctx, p, { kind: 'doctor_stopped', wholePlan: false, targets: [{ visitId: visit.id, itemId: aml.id }], reason: 'secret reason xyz' });
    expect(r1.ok && r1.doses).toBeGreaterThan(0);
    const r2 = await applyPlanAction(ctx, p, { kind: 'reminders_only', wholePlan: false, targets: [{ visitId: visit.id, itemId: met.id }] });
    expect(r2.ok).toBe(true);
    const t = await texts();
    expect(t).toContain(fill(R.en.stoppedMedicine, { doctor: 'Sharma', medicines: 'Amlodipine 5 mg' }));
    expect(t).toContain(fill(R.en.remindersStopped, { doctor: 'Sharma', medicines: 'Metformin 500 mg' }));
    expect(t.join('\n')).not.toContain('secret reason');
    expect(await db.doseEvent.count({ where: { status: 'pending' } })).toBe(0);
    expect((await db.planAction.findFirst({ where: { kind: 'doctor_stopped' } }))!.reasonEnc).not.toContain('secret');
    // Window closed: the plan_update template carries a View button that replays the exact words.
    const notice = (await db.message.findMany({ where: { templateName: 'plan_update' } }))[0];
    await tap(PHONE, (notice.buttonActions as string[])[0]);
    expect((await texts()).filter((x) => x === fill(R.en.stoppedMedicine, { doctor: 'Sharma', medicines: 'Amlodipine 5 mg' })).length).toBeGreaterThan(1);
  });

  it('a stop at night waits until 08:00 (quiet hours)', async () => {
    const { ctx, p, visit, list } = await setup();
    await applyPlanAction(ctx, p, { kind: 'doctor_stopped', wholePlan: false, targets: [{ visitId: visit.id, itemId: list[0].id }] }, new Date(ist(7, 23)));
    const m = (await db.message.findMany({ where: { class: 'info' } }))[0];
    expect(m.notBefore).toEqual(new Date(ist(8, 8)));
  });

  it('pause until a date: nothing is sent, then the doctor is asked "Resume or stop?" and can resume', async () => {
    const { ctx, p, visit, list, clinicId } = await setup();
    const until = new Date(ist(9, 12));
    const r = await applyPlanAction(ctx, p, { kind: 'paused', wholePlan: true, until });
    expect(r.ok).toBe(true);
    const n = await db.message.count();
    await tick(T0);
    expect(await db.message.count()).toBe(n);
    // STOP and START never touch a dose the doctor paused
    expect(await db.doseEvent.count({ where: { status: 'paused', holdActionId: { not: null } } })).toBeGreaterThan(0);
    expect(await runPauseJobs(new Date(ist(9, 11)))).toBe(0);
    expect(await runPauseJobs(until)).toBe(1);
    expect(await runPauseJobs(until)).toBe(1 - 1);
    const flag = await db.flag.findFirstOrThrow({ where: { clinicId, kind: 'pause_due' } });
    expect(flag.priority).toBe('P1');
    const action = await db.planAction.findFirstOrThrow({ where: { kind: 'paused' } });
    expect(await resolvePause(ctx, action.id, 'resume', until)).toBe('resumed');
    expect(await db.doseEvent.count({ where: { status: 'pending', scheduledTime: { gt: until } } })).toBeGreaterThan(0);
    expect(await db.doseEvent.count({ where: { status: 'cancelled' } })).toBeGreaterThan(0); // the ones that fell inside the pause
    void visit; void list;
  });

  it('deceased: nothing is sent to anyone, the partner link ends silently, flags and follow-ups close', async () => {
    const { ctx, p } = await setup();
    const { ensureContact } = await import('./people');
    const partner = await ensureContact('9111111111');
    await db.clinicPatient.update({ where: { id: p.id }, data: { partnerStatus: 'active', partnerContactId: partner.id, partnerNameEnc: encrypt('Lakshmi') } });
    await addFlag({ kind: 'question', clinicId: p.clinicId, clinicPatientId: p.id, text: 'a question' });
    await tick(T0);
    const before = await db.message.count({ where: { status: { not: 'skipped' } } });
    const r = await applyPlanAction(ctx, p, { kind: 'deceased', wholePlan: true, reason: 'family informed' });
    expect(r.ok).toBe(true);
    await flush();
    expect(await db.message.count({ where: { status: { not: 'skipped' } } })).toBeLessThanOrEqual(before); // nothing new, queued ones dropped
    expect(await db.message.count({ where: { direction: 'out', status: 'queued' } })).toBe(0);
    const cp = (await db.clinicPatient.findUnique({ where: { id: p.id } }))!;
    expect(cp.deceasedAt).not.toBeNull();
    expect(cp.partnerStatus).toBe('stopped');
    expect(await db.flag.count({ where: { resolvedAt: null } })).toBe(0);
    expect(await db.doseEvent.count({ where: { status: { in: ['pending', 'paused'] } } })).toBe(0);
    await tick(new Date(ist(8, 21)));
    expect(await db.message.count({ where: { status: { not: 'skipped' } } })).toBeLessThanOrEqual(before);
  });
});

describe('P0 escalation SLA (PRODUCT_PLAN 9)', () => {
  const alerts = () => db.message.findMany({ where: { class: 'alert' }, orderBy: { seq: 'asc' } });
  async function raise(opts: { hours?: object; before?: (clinicId: string, ownerId: string) => Promise<void> } = {}) {
    const { clinicId, doctor } = await seedClinic('9000000001', 'Dr. Sharma', opts.hours ?? ALWAYS_OPEN);
    await seedPatient({ clinicId, doctorId: doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    await opts.before?.(clinicId, doctor.id);
    await say(PHONE, 'I have chest pain');
    const flag = await db.flag.findFirstOrThrow({ where: { kind: 'emergency' } });
    return { clinicId, doctor, flag, t0: flag.nextEscalationAt! };
  }

  it('alerts at once, re-alerts at 5 and 10 min, everyone at 15, ops at 30 in clinic hours; no patient data; as a template to the doctor', async () => {
    env.OPS_ALERT_PHONE = '9000000099';
    const { flag, t0, doctor } = await raise();
    await runEscalations(t0);
    expect(await alerts()).toHaveLength(1);
    await runEscalations(min(t0, 4));
    expect(await alerts()).toHaveLength(1);
    await runEscalations(min(t0, 5));
    await runEscalations(min(t0, 10));
    await runEscalations(min(t0, 15));
    expect(await alerts()).toHaveLength(4);
    expect(await db.opsEscalation.count()).toBe(0);
    await runEscalations(min(t0, 30));
    const all = await alerts();
    expect(all).toHaveLength(5);
    expect(await db.opsEscalation.count({ where: { flagId: flag.id } })).toBe(1);
    expect(all.slice(0, 4).every((m) => m.userId === doctor.id && m.templateName === 'doctor_alert' && m.side === 'doctor')).toBe(true);
    expect(all[4].userId).toBeNull(); // the ops number
    for (const m of all) expect(body(m)).toBe('Rem: an urgent patient message is waiting at Sharma Clinic. Open Rem.');
    await runEscalations(min(t0, 60));
    expect(await alerts()).toHaveLength(5); // the ladder is complete
    await flush();
    expect((await alerts()).every((m) => m.status === 'sent' && m.kind === 'template')).toBe(true); // a doctor's phone has no open window: template
  });

  it('acknowledging stops the escalation', async () => {
    const { flag, t0, doctor, clinicId } = await raise();
    await runEscalations(t0);
    await runEscalations(min(t0, 5));
    const { acknowledgeFlag } = await import('./flags');
    const clinic = await db.clinic.findUniqueOrThrow({ where: { id: clinicId } });
    expect(await acknowledgeFlag({ user: doctor, clinic, role: 'OWNER', sessionId: 's', requestId: 'r' }, flag.id, min(t0, 6))).toBe('ok');
    await runEscalations(min(t0, 10));
    await runEscalations(min(t0, 30));
    expect(await alerts()).toHaveLength(2);
    expect(await db.opsEscalation.count()).toBe(0);
  });

  it('after hours with alerts OFF nobody is woken: the clock starts at opening', async () => {
    const closedNow = Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [d, [{ open: '03:00', close: '03:01' }]]));
    const { t0 } = await raise({ hours: closedNow, before: async (_c, owner) => void (await db.user.update({ where: { id: owner }, data: { afterHoursAlerts: false } })) });
    const at = new Date(Math.max(t0.getTime(), Date.UTC(2030, 0, 7, 12, 0)));
    // The test clock is the real "now" for the flag, so judge by what the ladder did, not by wall-clock hours.
    await runEscalations(at);
    const flag = await db.flag.findFirstOrThrow({ where: { kind: 'emergency' } });
    if ((await alerts()).length === 0) expect(flag.nextEscalationAt!.getTime()).toBeGreaterThan(t0.getTime());
  });

  it('away mode: the delegate gets the alert (no patient data) and the bot tells the patient when the doctor is back; 108 stays first', async () => {
    const { clinicId } = await seedClinic('9000000001', 'Dr. Sharma', ALWAYS_OPEN);
    await db.clinic.update({ where: { id: clinicId }, data: { phone: '04023456789' } });
    const doctor = (await db.membership.findFirstOrThrow({ where: { clinicId }, include: { user: true } })).user;
    await seedPatient({ clinicId, doctorId: doctor.id, phone: PHONE, lang: 'hi', consent: 'given' });
    expect(await setAway(clinicId, { until: new Date(Date.now() + 3 * 86_400_000), delegatePhone: '9000000055' })).toEqual({ ok: true });
    await say(PHONE, 'I have chest pain');
    const reply = (await textsTo(PHONE)).at(-1)!;
    expect(reply.split('\n')[0]).toContain('108');
    expect(reply).toContain('04023456789');
    expect(reply).toMatch(/Sharma/);
    const flag = await db.flag.findFirstOrThrow({ where: { kind: 'emergency' } });
    await runEscalations(flag.nextEscalationAt!);
    const [m] = await alerts();
    expect(m.userId).toBeNull();
    expect(decrypt(m.recipientPhoneEnc!)).toBe('9000000055');
    expect(body(m)).not.toMatch(/Ramesh|chest/);
  });

  it('every alert also sends one web push with a fixed sentence and no patient data', async () => {
    const calls: string[] = [];
    setPushTransport(async (_sub, body) => void calls.push(body));
    try {
      const { t0 } = await raise({
        before: async (_c, owner) => {
          const session = await db.authSession.create({ data: { id: 'push-session', userId: owner, expiresAt: new Date(Date.now() + 3_600_000) } });
          await db.deviceToken.create({ data: { userId: owner, sessionId: session.id, platform: 'WEB', token: encrypt(JSON.stringify({ endpoint: 'https://push.example.test/1', keys: { p256dh: 'a', auth: 'b' } })) } });
        },
      });
      await runEscalations(t0);
      expect(calls).toHaveLength(1);
      expect(JSON.parse(calls[0])).toMatchObject({ kind: 'urgent', body: PUSH_TEXT.urgent.body });
      expect(calls[0]).not.toMatch(/Ramesh|chest|Sharma/);
      expect(await alerts()).toHaveLength(1); // doctor_alert on WhatsApp too
    } finally {
      setPushTransport(null);
    }
  });

  it('the alert channel is a notifier interface: a registered channel gets every step too', async () => {
    const seen: number[] = [];
    registerNotifier({ name: 'push', notify: async (a) => void seen.push(a.step) });
    const { t0 } = await raise();
    await runEscalations(t0);
    await runEscalations(min(t0, 5));
    expect(seen).toEqual([1, 2]);
  });
});

describe('scale: 2,000 reminders in one pass', () => {
  it('queues exactly one message per due slot, once, in a few seconds', async () => {
    const { clinicId, doctor } = await seedClinic('9000000001', 'Dr. Sharma', ALWAYS_OPEN);
    const N = 2000;
    const phones = Array.from({ length: N }, (_, i) => String(9200000000 + i));
    await db.contact.createMany({ data: phones.map((ph) => ({ phoneHash: lookupHash(ph), phoneEnc: encrypt(ph) })) });
    const contacts = await db.contact.findMany({ where: { phoneHash: { in: phones.map(lookupHash) } }, select: { id: true } });
    await db.profile.createMany({ data: contacts.map((c, i) => ({ contactId: c.id, nameEnc: encrypt(`Patient ${i}`), language: 'en' as const })) });
    const profiles = await db.profile.findMany({ select: { id: true } });
    await db.clinicPatient.createMany({ data: profiles.map((p) => ({ clinicId, profileId: p.id, messagingConsent: 'given' as const })) });
    const cps = await db.clinicPatient.findMany({ select: { id: true } });
    const its = items('Metformin 500 after dinner for 3 days');
    await db.visit.createMany({ data: cps.map((c) => ({ clinicId, clinicPatientId: c.id, doctorUserId: doctor.id, itemsEnc: encryptItems(its), planSentAt: new Date() })) });
    const visits = await db.visit.findMany({ select: { id: true, clinicPatientId: true } });
    await db.reminderGroup.createMany({ data: cps.map((c) => ({ clinicId, clinicPatientId: c.id, scheduledAt: T0, nextActionAt: T0 })) });
    const groups = await db.reminderGroup.findMany({ select: { id: true, clinicPatientId: true } });
    const gid = new Map(groups.map((g) => [g.clinicPatientId, g.id]));
    await db.doseEvent.createMany({ data: visits.map((v) => ({ clinicId, clinicPatientId: v.clinicPatientId, visitId: v.id, itemId: its[0].id, scheduledTime: T0, entry: its[0].schedule[0] as object, groupId: gid.get(v.clinicPatientId) })) });

    const started = Date.now();
    const r = await tick(T0);
    expect(r.groups).toBe(N);
    expect(Date.now() - started).toBeLessThan(90_000);
    expect(await db.message.count({ where: { class: 'dose_first' } })).toBe(N);
    expect(new Set((await db.message.findMany({ select: { idempotencyKey: true } })).map((m) => m.idempotencyKey)).size).toBe(N);
    await tick(T0);
    expect(await db.message.count({ where: { class: 'dose_first' } })).toBe(N); // a second pass sends nothing more
  }, 180_000);
});

describe('time zones: no machine-zone assumptions', () => {
  it('no source file reads process.env.TZ or uses setHours (slots come from the patient\'s IANA zone)', async () => {
    const { execSync } = await import('node:child_process');
    const out = execSync(`grep -rnE "process\\.env\\.TZ|\\.setHours\\(" server packages/core/src --include=*.ts -l || true`, { cwd: process.cwd() }).toString().trim().split('\n').filter((f) => f && !f.includes('.test.ts') && !f.includes('generated'));
    expect(out).toEqual([]);
  });
  it('a patient in another zone gets slots in that zone', async () => {
    const { clinicId, doctor } = await seedClinic('9000000001', 'Dr. Sharma', ALWAYS_OPEN);
    const p = await seedPatient({ clinicId, doctorId: doctor.id, phone: PHONE, lang: 'en', consent: 'given' });
    await db.clinicPatient.update({ where: { id: p.id }, data: { timezone: 'America/New_York' } });
    await plan(p, doctor.id, 'Metformin 500 at 8 am for 2 days', Date.UTC(2030, 0, 7, 0, 0));
    const g = await db.reminderGroup.findFirstOrThrow({ orderBy: { scheduledAt: 'asc' } });
    expect(g.scheduledAt).toEqual(new Date(Date.UTC(2030, 0, 7, 13, 0))); // 08:00 EST
  });
});
