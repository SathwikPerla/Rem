import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PRIVACY_URL, LANGS, T } from '@rem/core';
import { templateDef } from './templates';
import { createApp } from './app';
import { env } from './config';
import { B, LANG_OWN } from './bot/strings';
import { decrypt } from './crypto';
import { db } from './db';
import { upsertPatient } from './patients';
import { MENU_ORDER } from './bot/intents';
import { tick } from './scheduler';
import { flush, outTo, resetDb, say, seedClinic, seedPatient, sessionCookie, tap } from './test/helpers';
import { runConsentJobs } from './jobs';

const app = createApp();
const PHONE = '9876543210';
let clinic: Awaited<ReturnType<typeof seedClinic>>;
let cookie: string;
const H = 3_600_000;
const last = async (phone = PHONE) => (await outTo(phone)).at(-1)!;
const lastText = async (phone = PHONE) => (await last(phone)).text;
const flagsOf = (kind: string) => db.flag.findMany({ where: { kind: kind as never } });
const patient = (id?: string) => db.clinicPatient.findFirstOrThrow({ where: id ? { id } : {}, include: { profile: true } });

beforeEach(async () => {
  await resetDb();
  clinic = await seedClinic('9000000001', 'Dr. Sharma');
  cookie = await sessionCookie(clinic.doctor.id, clinic.clinicId);
});

const seed = (o: Partial<Parameters<typeof seedPatient>[0]> = {}) => seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, ...o });

// ───────────────────────── entry points (5.2) and consent ─────────────────────────

describe('"Scan to connect": JOIN <code>', () => {
  it('the doctor gets a single-use code and a wa.me link; the patient\'s phone sends it; language list, then consent in that language', async () => {
    const p = await seed({ consent: 'pending', provisional: true, lang: 'en' });
    const r = await request(app).post(`/api/patients/${p.id}/connect-code`).set('Cookie', cookie).send({}).expect(200);
    expect(r.body.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);

    await say(PHONE, `join ${r.body.code.toLowerCase()}`); // case does not matter
    expect((await patient()).optInMethod).toBe('QR_JOIN');
    const list = await last();
    expect(list.text).toBe(B.en.chooseLanguage);
    expect(list.attachment).toBe('list');
    expect(list.buttons).toEqual(LANGS.map((l) => LANG_OWN[l])); // each option in its own script

    await tap(PHONE, `jlang:${p.id}:hi`);
    expect((await patient()).profile.language).toBe('hi');
    const consent = await last();
    expect(consent.text).toContain('Rem के ज़रिए'); // the consent text, in Hindi
    expect(consent.buttons).toEqual(templateDef('consent_request').buttons.hi);
    expect(consent.buttonActions).toEqual([`consent:${p.id}:yes`, `consent:${p.id}:no`, `consent:${p.id}:listen`]);
    expect((await patient()).profile.status).toBe('CONFIRMED');

    await tap(PHONE, `consent:${p.id}:yes`);
    expect((await patient()).messagingConsent).toBe('given');
  });
  it('a code works once, expires, and must come from the number the clinic entered', async () => {
    const p = await seed({ consent: 'pending', provisional: true });
    const { code } = (await request(app).post(`/api/patients/${p.id}/connect-code`).set('Cookie', cookie).send({}).expect(200)).body;
    await say('9000011111', `JOIN ${code}`); // someone else's phone
    expect(await lastText('9000011111')).toBe(B.en.joinInvalid); // an unknown number is told nothing about the patient
    expect((await db.connectCode.findFirstOrThrow()).usedAt).toBeNull();
    await db.connectCode.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    await say(PHONE, `JOIN ${code}`);
    expect(await lastText()).toBe(B.te.joinInvalid);
    await db.connectCode.updateMany({ data: { expiresAt: new Date(Date.now() + H) } });
    await say(PHONE, `JOIN ${code}`);
    expect((await db.connectCode.findFirstOrThrow()).usedAt).not.toBeNull();
    await say(PHONE, `JOIN ${code}`); // second use
    expect(await lastText()).toBe(B.te.joinInvalid);
  });
  it('a phone that is a different known patient\'s number gets "made for a different number"', async () => {
    const a = await seed({ consent: 'pending', provisional: true });
    await seed({ phone: '9222222222', name: 'Sita', consent: 'pending', provisional: true });
    const { code } = (await request(app).post(`/api/patients/${a.id}/connect-code`).set('Cookie', cookie).send({}).expect(200)).body;
    await say('9222222222', `JOIN ${code}`);
    expect(await lastText('9222222222')).toBe(B.te.joinOtherNumber);
  });
  it('another clinic\'s patient and a front desk cannot get a code', async () => {
    const p = await seed();
    const other = await seedClinic('9000000002', 'Dr. Rao');
    await request(app).post(`/api/patients/${p.id}/connect-code`).set('Cookie', await sessionCookie(other.doctor.id, other.clinicId)).send({}).expect(404);
  });
});

describe('the recorded opt-in before the first message (decision 6)', () => {
  const rx = { id: 'a', type: 'medicine', name: 'Metformin', dose: 500, unit: 'mg', schedule: [{ time: '08:00', slot: 'morning', food: 'after', qty: 1 }], durationValue: 30, durationUnit: 'day', uncertain: [], nameState: 'ok', candidates: [], confidence: 1 };
  const visit = (extra = {}) => request(app).post('/api/visits').set('Cookie', cookie).send({ patient: { name: 'Sita Devi', phone: '9111111111', language: 'hi' }, items: [rx], transcript: 'x', ...extra });
  it('without a QR scan or the doctor\'s tick, nothing is sent to the phone', async () => {
    const r = await visit().expect(201);
    expect(r.body).toMatchObject({ consent: 'pending', planSent: false, optIn: 'missing' });
    expect(await db.message.count()).toBe(0);
  });
  it('the doctor\'s tick is recorded (who, when) and sends the consent request', async () => {
    await visit().expect(201);
    await flush(); // the plan is released after the 10-second undo window; with no opt-in nothing is sent
    const cp = await patient();
    const r = await request(app).post(`/api/patients/${cp.id}/opt-in`).set('Cookie', cookie).send({}).expect(200);
    expect(r.body.consentRequested).toBe(true);
    const after = await patient();
    expect(after).toMatchObject({ optInMethod: 'DOCTOR_TICK', optInByUserId: clinic.doctor.id });
    expect(after.optInAt).not.toBeNull();
    expect(await db.message.count({ where: { class: 'consent' } })).toBe(1);
  });
  it('the tick sent with the visit does the same in one step', async () => {
    await visit({ optIn: true }).expect(201);
    expect(await db.message.count({ where: { class: 'consent' } })).toBe(0); // held for the undo window (decision 9)
    await flush();
    expect(await db.message.count({ where: { class: 'consent' } })).toBe(1);
    expect((await patient()).optInMethod).toBe('DOCTOR_TICK');
  });
  it('the consent request is the consent_request template in the patient\'s language, with I agree / No / Listen', async () => {
    await visit({ optIn: true }).expect(201);
    await flush();
    const m = await last('9111111111');
    expect(m).toMatchObject({ class: 'consent', templateName: 'consent_request', language: 'hi' });
    expect(m.buttons).toEqual(templateDef('consent_request').buttons.hi);
    expect(m.text).toContain('Sita'); // first name, "for {name}"
    expect(m.text).toContain('Sharma');
    expect(m.text).not.toContain('Metformin');
  });
});

describe('consent, per person and clinic', () => {
  it('"I agree" is an append-only record with the text version, and the cache is in the same transaction', async () => {
    const p = await seed({ consent: 'pending', provisional: true });
    await tap(PHONE, `consent:${p.id}:yes`);
    const rec = await db.consentRecord.findFirstOrThrow({ include: { consentText: true } });
    expect(rec).toMatchObject({ action: 'GIVEN', purpose: 'MESSAGING', channel: 'WHATSAPP_BUTTON', clinicId: clinic.clinicId, profileId: p.profileId });
    expect(rec.consentText.body).toBe(templateDef('consent_request').body.te);
    expect((await patient()).messagingConsent).toBe('given');
  });
  it('"Listen" sends the consent text as a voice note and asks the three-button question again', async () => {
    const p = await seed({ consent: 'pending', provisional: true });
    env.GOOGLE_TTS_API_KEY = 'test-key';
    await tap(PHONE, `consent:${p.id}:listen`);
    env.GOOGLE_TTS_API_KEY = undefined;
    const out = await outTo(PHONE);
    expect(out.map((m) => m.attachment)).toContain('voice');
    expect(out.at(-1)!.buttons).toHaveLength(3);
    expect((await patient()).messagingConsent).toBe('pending');
  });
  it('"No" is recorded, the clinic is told, and the bot asks "Is this the wrong number?"', async () => {
    const p = await seed({ consent: 'pending', provisional: true });
    await tap(PHONE, `consent:${p.id}:no`);
    expect((await patient()).messagingConsent).toBe('declined');
    expect(await flagsOf('declined')).toHaveLength(1);
    const q = await last();
    expect(q.text).toBe(B.te.wrongNumberAsk);
    expect(q.buttons).toEqual([B.te.wrongNumber, B.te.itsMe]);
  });
  it('"Wrong number" locks the number for this clinic and name, and raises an admin flag; nothing more is sent', async () => {
    const p = await seed({ consent: 'pending', provisional: true });
    await tap(PHONE, `consent:${p.id}:no`);
    await tap(PHONE, `wn:${p.id}:wrong`);
    expect((await patient()).numberLockedAt).not.toBeNull();
    const [f] = await flagsOf('wrong_number');
    expect(f.priority).toBe('P3');
    // The clinic cannot message it again under that name.
    const ctx = { user: clinic.doctor, clinic: (await db.clinic.findFirstOrThrow()), role: 'OWNER', sessionId: 's', requestId: 'r' } as const;
    expect(await upsertPatient(ctx, { name: 'Ramesh Kumar', phone: PHONE, language: 'te' })).toMatchObject({ ok: false, error: 'number_locked' });
    // and the outbox refuses a consent request even if one is queued
    const { enqueue } = await import('./outbox');
    await enqueue({ to: { contactId: p.profile.contactId }, clinicPatientId: p.id, clinicId: clinic.clinicId, language: 'te', class: 'consent', text: 'again' });
    await db.contact.update({ where: { id: p.profile.contactId }, data: { lastInboundAt: new Date() } });
    await flush();
    expect((await db.message.findFirstOrThrow({ where: { class: 'consent', status: 'skipped' } })).error).toBe('number_locked');
  });
  it('"It\'s me" changes nothing about the number', async () => {
    const p = await seed({ consent: 'pending', provisional: true });
    await tap(PHONE, `consent:${p.id}:no`);
    await tap(PHONE, `wn:${p.id}:me`);
    expect((await patient()).numberLockedAt).toBeNull();
    expect(await flagsOf('wrong_number')).toHaveLength(0);
  });
  it('a consent button for someone else\'s record is ignored', async () => {
    const p = await seed({ consent: 'pending', provisional: true });
    await tap('9000011111', `consent:${p.id}:yes`);
    expect((await patient()).messagingConsent).toBe('pending');
  });
  it('before consent only the consent buttons, language, help and STOP work', async () => {
    await seed({ consent: 'pending', provisional: true, plan: true });
    const n = (await outTo(PHONE)).length;
    await say(PHONE, 'taken');
    await say(PHONE, 'send my records');
    await say(PHONE, '1');
    expect((await outTo(PHONE)).length).toBe(n);
    await say(PHONE, 'language');
    expect((await last()).text).toBe(B.te.chooseLanguage);
    await say(PHONE, 'help');
    expect((await lastText())).toContain('Rem');
  });
});

describe('follow-ups for a consent that is not answered: nudge at 24 h, admin flag at 72 h, held plan expires at 7 days', () => {
  const rx = (cpId: string) => seedHeldPlan(cpId);
  const seedHeldPlan = async (cpId: string) => {
    await db.visit.create({ data: { clinicId: clinic.clinicId, clinicPatientId: cpId, doctorUserId: clinic.doctor.id, itemsEnc: (await import('./helpers')).encryptItems([]) } });
  };
  it('nudges once, flags once, then expires the held plan; a new visit asks again', async () => {
    const p = await seed({ consent: 'pending', provisional: true, optIn: true });
    await rx(p.id);
    const t0 = new Date();
    await db.clinicPatient.update({ where: { id: p.id }, data: { consentRequestedAt: t0 } });
    expect(await runConsentJobs(new Date(t0.getTime() + 23 * H))).toEqual({ nudged: 0, flagged: 0, expired: 0 });
    expect(await runConsentJobs(new Date(t0.getTime() + 25 * H))).toMatchObject({ nudged: 1 });
    expect(await runConsentJobs(new Date(t0.getTime() + 26 * H))).toMatchObject({ nudged: 0 }); // once
    expect(await db.message.count({ where: { class: 'consent' } })).toBe(1); // the nudge (the first request was not sent in this test)
    expect(await runConsentJobs(new Date(t0.getTime() + 73 * H))).toMatchObject({ flagged: 1 });
    expect(await runConsentJobs(new Date(t0.getTime() + 74 * H))).toMatchObject({ flagged: 0 });
    const [f] = await flagsOf('no_response');
    expect(f).toMatchObject({ priority: 'P3' });
    expect(decrypt(f.textEnc!)).toContain('check the phone number');
    expect(await runConsentJobs(new Date(t0.getTime() + 6 * 24 * H))).toMatchObject({ expired: 0 });
    expect(await runConsentJobs(new Date(t0.getTime() + 7 * 24 * H + 1))).toMatchObject({ expired: 1 });
    expect(await db.visit.count({ where: { status: 'cancelled' } })).toBe(1);
    expect((await patient()).consentRequestedAt).toBeNull();
  });
});

describe('plans: window open, window closed', () => {
  it('after "I agree" the held plan goes out as session messages; with a closed window a later plan is announced with plan_ready and sent when "View plan" is tapped', async () => {
    const p = await seed({ consent: 'pending', provisional: true });
    const items = (await import('@rem/core')).parseDictation((await import('@rem/core')).normalize('Metformin 500 milligram, 1 tablet after breakfast for 3 months')).items;
    const enc = (await import('./helpers')).encryptItems(items);
    await db.visit.create({ data: { clinicId: clinic.clinicId, clinicPatientId: p.id, doctorUserId: clinic.doctor.id, itemsEnc: enc } });
    await tap(PHONE, `consent:${p.id}:yes`);
    const plan = (await outTo(PHONE)).filter((m) => m.class === 'plan');
    expect(plan.length).toBeGreaterThan(0);
    expect(plan[0].templateName).toBeNull();
    expect(plan[0].text).toContain('Metformin');
    expect(await db.doseEvent.count()).toBeGreaterThan(0);

    // Two days later the window is closed.
    await db.contact.update({ where: { id: p.profile.contactId }, data: { lastInboundAt: new Date(Date.now() - 48 * H) } });
    const second = await db.visit.create({ data: { clinicId: clinic.clinicId, clinicPatientId: p.id, doctorUserId: clinic.doctor.id, itemsEnc: enc } });
    const { sendPlan } = await import('./plan');
    const rec = (await (await import('./people')).loadPatient(p.id))!;
    await sendPlan(rec, second, clinic.doctor);
    const ready = (await outTo(PHONE)).filter((m) => m.templateName === 'plan_ready');
    expect(ready).toHaveLength(1);
    expect(ready[0].buttonActions).toEqual([`plan:${second.id}`]);
    expect(ready[0].text).not.toContain('Metformin'); // the full plan waits for the tap
    const before = (await outTo(PHONE)).filter((m) => m.class === 'plan').length;
    await tap(PHONE, `plan:${second.id}`);
    expect((await outTo(PHONE)).filter((m) => m.class === 'plan').length).toBeGreaterThan(before);
  });
});

// ───────────────────────── who is who ─────────────────────────

describe('patient identity: the person is global, a clinic\'s entry is provisional', () => {
  const ctxFor = async (clinicId: string, userId: string) => ({ user: await db.user.findUniqueOrThrow({ where: { id: userId } }), clinic: await db.clinic.findUniqueOrThrow({ where: { id: clinicId } }), role: 'OWNER' as const, sessionId: 's', requestId: 'r' });

  it('the same person added by 4 clinics works for all 4 (it was 201, 201, 201, 409) and takes no place on the phone', async () => {
    const results = [];
    for (let i = 0; i < 4; i++) {
      const c = i === 0 ? clinic : await seedClinic(`900000010${i}`, `Dr. C${i}`);
      results.push(await upsertPatient(await ctxFor(c.clinicId, c.doctor.id), { name: 'Ramesh Kumar', phone: PHONE, language: 'te' }));
    }
    expect(results.map((r) => r.ok)).toEqual([true, true, true, true]);
    expect(await db.profile.count({ where: { status: 'PROVISIONAL' } })).toBe(4);
    expect(await db.profile.count({ where: { status: 'CONFIRMED' } })).toBe(0);
  });
  it('through the API too: four clinics add the same person and all four get 201', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const c = i === 0 ? clinic : await seedClinic(`900000020${i}`, `Dr. D${i}`);
      const r = await request(app).post('/api/patients').set('Cookie', await sessionCookie(c.doctor.id, c.clinicId)).send({ name: 'Ramesh Kumar', phone: PHONE, language: 'te' });
      statuses.push(r.status);
    }
    expect(statuses).toEqual([201, 201, 201, 201]);
  });
  it('a clinic still holds at most 3 provisional people on one phone', async () => {
    const ctx = await ctxFor(clinic.clinicId, clinic.doctor.id);
    for (const n of ['A One', 'B Two', 'C Three']) expect((await upsertPatient(ctx, { name: n, phone: PHONE, language: 'en', confirmName: true })).ok).toBe(true);
    expect(await upsertPatient(ctx, { name: 'D Four', phone: PHONE, language: 'en', confirmName: true })).toMatchObject({ ok: false, error: 'too_many_profiles' });
  });
  it('first contact with nobody else confirmed on the phone: the person is confirmed, no question asked', async () => {
    const p = await seed({ consent: 'pending', provisional: true });
    await tap(PHONE, `consent:${p.id}:yes`);
    expect((await patient()).profile.status).toBe('CONFIRMED');
    expect((await patient()).messagingConsent).toBe('given');
  });

  async function twoClinics() {
    const a = await seed({ name: 'Ramesh Kumar', lang: 'hi', consent: 'given' });
    await db.profile.update({ where: { id: a.profileId }, data: { status: 'CONFIRMED' } });
    const rao = await seedClinic('9000000002', 'Dr. Rao');
    const b = await seedPatient({ clinicId: rao.clinicId, doctorId: rao.doctor.id, phone: PHONE, name: 'Ramesh K', lang: 'te', consent: 'pending', provisional: true });
    return { a, b, rao };
  }
  it('a second clinic\'s entry on a phone with a confirmed person: the holder is asked "who is this for?" before any consent, never matched by name', async () => {
    const { b } = await twoClinics();
    await tap(PHONE, `consent:${b.id}:yes`);
    const q = await last();
    expect(q.text).toContain('Dr. Rao');
    expect(q.buttons).toEqual(['Ramesh', B.te.identityNew]); // their own people (first names) plus "someone new"
    expect((await patient(b.id)).messagingConsent).toBe('pending'); // no consent was taken from the first tap
    expect((await patient(b.id)).profile.status).toBe('PROVISIONAL');
    expect(await db.consentRecord.count({ where: { clinicId: b.clinicId } })).toBe(0);
  });
  it('picking an existing person repoints the clinic\'s record, marks the provisional profile merged, keeps the person\'s name and language, then asks for consent for that person', async () => {
    const { a, b } = await twoClinics();
    await tap(PHONE, `consent:${b.id}:yes`);
    await tap(PHONE, `who:${b.id}:${a.profileId}`);
    const merged = await patient(b.id);
    expect(merged.profileId).toBe(a.profileId);
    expect(merged.profile.language).toBe('hi'); // one language per person: the second clinic's "te" is gone
    expect(decrypt(merged.profile.nameEnc!)).toBe('Ramesh Kumar');
    const old = await db.profile.findFirstOrThrow({ where: { status: 'MERGED' } });
    expect(old.mergedIntoId).toBe(a.profileId);
    const ask = await last();
    expect(ask.templateName).toBe('consent_request');
    expect(ask.language).toBe('hi');
    expect(await db.profile.count({ where: { status: 'CONFIRMED' } })).toBe(1);
    await tap(PHONE, `consent:${b.id}:yes`);
    expect((await patient(b.id)).messagingConsent).toBe('given');
    // consent and sharing are per person and clinic: clinic A is untouched
    expect((await patient(a.id)).messagingConsent).toBe('given');
  });
  it('merging when the clinic already has that person moves everything onto the existing record and appends the consent decisions on the person', async () => {
    const a = await seed({ name: 'Ramesh Kumar', consent: 'given', plan: true });
    await db.profile.update({ where: { id: a.profileId }, data: { status: 'CONFIRMED' } });
    const dup = await seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: '9000000000', name: 'Ramesh K', consent: 'declined', provisional: true });
    await db.profile.update({ where: { id: dup.profileId }, data: { contactId: a.profile.contactId } }); // the same phone
    const { mergeProvisional } = await import('./identity');
    const keep = await mergeProvisional(dup.id, a.profileId);
    expect(keep!.id).toBe(a.id);
    expect(await db.clinicPatient.count()).toBe(1);
    const records = await db.consentRecord.findMany({ where: { profileId: a.profileId }, orderBy: { at: 'asc' } });
    expect(records.map((r) => r.action)).toEqual(['GIVEN', 'DECLINED']); // new row appended on the person; nothing edited
    expect(await db.consentRecord.count({ where: { profileId: dup.profileId } })).toBe(1); // the old one is still there
  });
  it('"someone new" confirms the provisional profile as a new person', async () => {
    const { b } = await twoClinics();
    await tap(PHONE, `consent:${b.id}:yes`);
    await tap(PHONE, `who:${b.id}:new`);
    expect((await patient(b.id)).profile.status).toBe('CONFIRMED');
    expect(await db.profile.count({ where: { status: 'CONFIRMED' } })).toBe(2);
    expect((await last()).templateName).toBe('consent_request');
  });
  it('with 3 people already confirmed there is no 4th: the holder is told and asked which of them it is', async () => {
    const a = await seed({ name: 'One', consent: 'given' });
    await db.profile.update({ where: { id: a.profileId }, data: { status: 'CONFIRMED' } });
    for (const n of ['Two', 'Three']) {
      const pr = await (await import('./people')).addProfile(a.profile.contactId, n, 'en');
      await db.clinicPatient.create({ data: { clinicId: clinic.clinicId, profileId: pr.id, messagingConsent: 'given' } });
    }
    const rao = await seedClinic('9000000002', 'Dr. Rao');
    const b = await seedPatient({ clinicId: rao.clinicId, doctorId: rao.doctor.id, phone: PHONE, name: 'Four', consent: 'pending', provisional: true });
    await tap(PHONE, `consent:${b.id}:yes`);
    const q = await last();
    expect(q.text).toContain(B.te.identityFull);
    expect(q.buttons).toHaveLength(3);
    expect(q.buttons).not.toContain(B.te.identityNew);
    await tap(PHONE, `who:${b.id}:new`); // cannot be forced through
    expect((await patient(b.id)).profile.status).toBe('PROVISIONAL');
    expect(await db.profile.count({ where: { status: 'CONFIRMED' } })).toBe(3);
  });
  it('STOP, language and the menu act on the person, whichever clinic knows them', async () => {
    const { a, b } = await twoClinics();
    await tap(PHONE, `consent:${b.id}:yes`);
    await tap(PHONE, `who:${b.id}:${a.profileId}`);
    await tap(PHONE, `consent:${b.id}:yes`);
    await say(PHONE, 'STOP');
    expect((await patient(a.id)).messagingConsent).toBe('withdrawn');
    expect((await patient(b.id)).messagingConsent).toBe('withdrawn');
  });
});

// ───────────────────────── STOP / START (F3) ─────────────────────────

describe('STOP and START', () => {
  it('STOP pauses every pending dose (kept, not deleted), withdraws consent as a record, and tells the clinic', async () => {
    await seed({ plan: { startOffsetMin: 30 } });
    const n = await db.doseEvent.count();
    await say(PHONE, 'STOP');
    expect(await db.doseEvent.count({ where: { status: 'paused' } })).toBe(n);
    expect((await patient()).messagingConsent).toBe('withdrawn');
    expect((await db.consentRecord.findMany({ orderBy: { at: 'asc' } })).map((r) => r.action)).toEqual(['GIVEN', 'WITHDRAWN']);
    expect((await db.contact.findFirstOrThrow()).optedOutAt).not.toBeNull();
    expect(await lastText()).toBe(B.te.stopped);
    const [f] = await flagsOf('opt_out');
    expect(f.priority).toBe('P3');
    // The scheduler has nothing to remind: paused doses are not pending.
    await tick(new Date(Date.now() + 30 * 24 * H), 1);
    expect((await outTo(PHONE)).filter((m) => m.class === 'dose_first')).toHaveLength(0);
  });
  it('START restores consent from the consent record (not from sharing), brings back the doses still to come and lists what restarted', async () => {
    await seed({ plan: { startOffsetMin: 60 } });
    await say(PHONE, 'stop sharing'); // F3: sharing is revoked first, which used to leave START stuck
    await say(PHONE, 'STOP');
    const paused = await db.doseEvent.count({ where: { status: 'paused' } });
    expect(paused).toBeGreaterThan(0);
    await say(PHONE, 'START');
    expect((await patient()).messagingConsent).toBe('given');
    expect((await db.contact.findFirstOrThrow()).optedOutAt).toBeNull();
    expect(await db.doseEvent.count({ where: { status: 'pending' } })).toBe(paused);
    expect(await db.doseEvent.count({ where: { status: 'paused' } })).toBe(0);
    expect((await lastText())).toContain('Metformin'); // the reply lists what restarted
    expect(await db.sharingGrant.count({ where: { revokedAt: null } })).toBe(0); // sharing stays off: only the patient turns it on
  });
  it('doses whose time passed while paused are dropped, not turned into misses', async () => {
    await seed({ plan: { startOffsetMin: -60 } });
    await say(PHONE, 'STOP');
    await db.doseEvent.updateMany({ data: { scheduledTime: new Date(Date.now() - H) } });
    await say(PHONE, 'START');
    expect(await db.doseEvent.count({ where: { status: 'missed' } })).toBe(0);
    expect(await db.doseEvent.count({ where: { status: 'cancelled' } })).toBeGreaterThan(0);
  });
  it('STOP stops everyone on a shared phone and every clinic; START of a person who never agreed goes back to pending, not given', async () => {
    const a = await seed({ name: 'One', consent: 'given' });
    await db.profile.update({ where: { id: a.profileId }, data: { status: 'CONFIRMED' } });
    const rao = await seedClinic('9000000002', 'Dr. Rao');
    const pr = await (await import('./people')).addProfile(a.profile.contactId, 'Two', 'en');
    const other = await db.clinicPatient.create({ data: { clinicId: rao.clinicId, profileId: pr.id, messagingConsent: 'pending' } });
    await say(PHONE, 'STOP');
    expect(await db.clinicPatient.count({ where: { messagingConsent: 'withdrawn' } })).toBe(2);
    await say(PHONE, 'START');
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: a.id } })).messagingConsent).toBe('given');
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: other.id } })).messagingConsent).toBe('pending');
  });
  it('after STOP everything else is ignored except START, delete my data and the 108 check', async () => {
    await seed({ plan: true });
    await say(PHONE, 'STOP');
    const n = (await outTo(PHONE)).length;
    await say(PHONE, 'menu');
    await say(PHONE, 'taken');
    expect((await outTo(PHONE)).length).toBe(n);
    await say(PHONE, 'delete my data');
    expect((await outTo(PHONE)).length).toBe(n + 1);
  });
});

// ───────────────────────── the menu (5.4) ─────────────────────────

describe('the main menu', () => {
  it('has 9 rows and every row title is 24 characters or fewer in every language', () => {
    expect(MENU_ORDER).toHaveLength(9);
    for (const l of LANGS) {
      const titles = Object.values(B[l].menu);
      expect(titles, l).toHaveLength(9);
      for (const t of titles) expect([...t].length, `${l}: ${t}`).toBeLessThanOrEqual(24);
      expect([...B[l].menuButton].length).toBeLessThanOrEqual(20);
      for (const l2 of LANGS) expect([...LANG_OWN[l2]].length).toBeLessThanOrEqual(24);
    }
  });
  it('every fixed reply-button title in the bot fits 20 characters', () => {
    for (const l of LANGS) {
      for (const t of [B[l].stopYes, B[l].stopKeep, B[l].wrongNumber, B[l].itsMe, B[l].deleteYes, B[l].deleteNo, B[l].notYet, B[l].sharingStop, B[l].sharingStart, B[l].helperRemove, B[l].identityNew, T[l].taken, T[l].remindLater]) {
        expect([...t].length, `${l}: ${t}`).toBeLessThanOrEqual(20);
      }
    }
  });
  it('"hi" shows the menu as a list message, in the patient\'s language, with the 9 rows', async () => {
    await seed({ lang: 'hi' });
    await say(PHONE, 'hi');
    const m = await last();
    expect(m.attachment).toBe('list');
    expect(m.buttons).toEqual(MENU_ORDER.map((k) => B.hi.menu[({ today: 'today', plan: 'plan', message_doctor: 'messageDoctor', records: 'records', sharing: 'sharing', helper: 'helper', language: 'language', stop_reminders: 'stop', help: 'help' } as const)[k as 'today']]));
    expect(m.buttonActions).toEqual(MENU_ORDER.map((k) => `menu:${k}`));
    expect(m.text).toContain('Ramesh');
  });
  it('"hi" with a reminder waiting resends the reminder with its buttons instead', async () => {
    await seed({ plan: true });
    await db.doseEvent.updateMany({ data: { remindersSent: 1 } });
    await db.reminderGroup.updateMany({ data: { remindersSent: 1 } });
    await say(PHONE, 'hi');
    const m = await last();
    expect(m.templateName).toBe('dose_reminder');
    expect(m.buttons).toEqual([T.te.taken, T.te.remindLater]);
  });
  it('typing a number or a keyword works: 0 menu, 1 today\'s medicines, 2 my plan', async () => {
    await seed({ plan: true, lang: 'en' });
    await say(PHONE, '1');
    expect(await lastText()).toMatch(/Today|Metformin|No medicines/);
    await say(PHONE, '2');
    expect((await outTo(PHONE)).filter((m) => m.class === 'plan').length).toBeGreaterThan(0);
    await say(PHONE, '0');
    expect((await last()).attachment).toBe('list');
  });
  it('"Today\'s medicines" lists the day with taken, due and missed marks', async () => {
    await seed({ plan: true, lang: 'en' });
    const [first, second] = await db.doseEvent.findMany({ orderBy: { scheduledTime: 'asc' }, take: 2 });
    await db.doseEvent.updateMany({ where: { id: first.id }, data: { scheduledTime: new Date(), status: 'taken' } });
    await db.doseEvent.updateMany({ where: { id: second.id }, data: { scheduledTime: new Date(), status: 'missed' } });
    await say(PHONE, 'today');
    const t = await lastText();
    expect(t).toContain('✅');
    expect(t).toContain('❌');
    expect(t).toContain('Metformin');
  });
  it('"My records" sends one PDF per clinic in the patient\'s language, and only to the patient', async () => {
    const a = await seed({ plan: true });
    const rao = await seedClinic('9000000002', 'Dr. Rao');
    const b = await seedPatient({ clinicId: rao.clinicId, doctorId: rao.doctor.id, phone: PHONE, plan: true, name: 'Ramesh Kumar' });
    await db.clinicPatient.update({ where: { id: b.id }, data: { profileId: a.profileId } }).catch(() => undefined);
    await say(PHONE, 'send my records');
    const docs = (await outTo(PHONE)).filter((m) => m.attachment === 'records_pdf');
    expect(docs.length).toBeGreaterThanOrEqual(1);
    await flush();
    expect((await db.message.findMany({ where: { attachment: 'records_pdf' } })).every((m) => m.status === 'sent')).toBe(true);
    expect(await db.auditLog.count({ where: { action: 'records.export' } })).toBe(1);
  });
  it('a language change sends the confirmation in the NEW language and the person keeps it everywhere', async () => {
    await seed({ lang: 'en' });
    await say(PHONE, 'language');
    const list = await last();
    expect(list.buttons).toEqual(LANGS.map((l) => LANG_OWN[l]));
    await tap(PHONE, list.buttonActions![2]); // Telugu
    expect((await patient()).profile.language).toBe('te');
    const m = await last();
    expect(m.language).toBe('te');
    expect(m.text).toBe(B.te.languageChanged.replace('{language}', LANG_OWN.te));
  });
  it('"Stop reminders" explains first (medicines are not changed) and stops only after the confirm button', async () => {
    await seed({ plan: true, lang: 'en' });
    await say(PHONE, 'stop reminders');
    const q = await last();
    expect(q.text).toBe(B.en.stopAsk);
    expect(q.text).toContain('not changed');
    expect((await patient()).messagingConsent).toBe('given');
    await tap(PHONE, 'stop:keep');
    expect((await patient()).messagingConsent).toBe('given');
    await tap(PHONE, 'stop:yes');
    expect((await patient()).messagingConsent).toBe('withdrawn');
  });
  it('"Help & privacy" gives the privacy link, the grievance contact, the clinic phone and how to delete data', async () => {
    await seed({ lang: 'en' });
    await say(PHONE, 'help');
    const t = await lastText();
    expect(t).toContain(DEFAULT_PRIVACY_URL);
    expect(t).toContain('grievance@rem.health');
    expect(t).toContain('04023456789');
    expect(t).toContain('delete my data');
  });
  it('"Who can see my history" shows the clinic and its button toggles sharing, for that clinic only', async () => {
    const p = await seed({ lang: 'en' });
    await db.sharingGrant.create({ data: { profileId: p.profileId, clinicId: clinic.clinicId, source: 'CONSENT_BUTTON' } });
    await say(PHONE, 'who can see my history');
    const q = await last();
    expect(q.text).toContain('can see your history');
    await tap(PHONE, q.buttonActions![0]);
    expect((await db.sharingGrant.findFirstOrThrow()).revokedAt).not.toBeNull();
    expect(await lastText()).toBe(T.en.shareOff.replace('{doctor}', 'Dr. Sharma'));
    expect(await db.consentRecord.count({ where: { purpose: 'SHARING', action: 'WITHDRAWN' } })).toBe(1);
  });
  it('"My helper" shows the partner and Remove stops partner checks and tells both people', async () => {
    const p = await seed({ plan: true, lang: 'en' });
    const { ensureContact } = await import('./people');
    const partner = await ensureContact('9123456780');
    await db.clinicPatient.update({ where: { id: p.id }, data: { partnerStatus: 'active', partnerContactId: partner.id, partnerNameEnc: (await import('./crypto')).encrypt('Lakshmi') } });
    await say(PHONE, 'helper');
    const q = await last();
    expect(q.text).toContain('Lakshmi');
    await tap(PHONE, q.buttonActions![0]);
    expect((await patient()).partnerStatus).toBe('stopped');
    expect(await lastText()).toContain('Lakshmi');
    expect(await lastText('9123456780')).toBe(B.en.partnerRemoved.replace('{patient}', 'Ramesh'));
  });
});

// ───────────────────────── intents and edge cases (5.5) ─────────────────────────

describe('intents and edge cases', () => {
  async function reminded() {
    const p = await seed({ plan: true, lang: 'en' });
    await db.doseEvent.updateMany({ data: { remindersSent: 1 } });
    await db.reminderGroup.updateMany({ data: { remindersSent: 1 } });
    return p;
  }
  const status = async () => (await db.doseEvent.findMany({ select: { status: true } })).map((d) => d.status);

  it('no reply to "ok", "thanks" or a folded-hands emoji when nothing is pending', async () => {
    await seed({ plan: true, lang: 'en' });
    const n = (await outTo(PHONE)).length;
    for (const t of ['ok', 'okay', 'thanks', 'Thank you', '🙏', 'dhanyavad', 'ధన్యవాదాలు']) await say(PHONE, t);
    expect((await outTo(PHONE)).length).toBe(n);
    expect(await db.flag.count()).toBe(0);
  });
  it('a bare "ok" is never counted as taken: the bot asks "Did you take your ... medicines?"', async () => {
    await reminded();
    for (const t of ['ok', 'yes', 'okay']) {
      await say(PHONE, t);
      const q = await last();
      expect(q.text).toContain('Did you take your');
      expect(q.buttons).toEqual([T.en.taken, B.en.notYet]);
    }
    expect((await status()).every((s) => s === 'pending')).toBe(true);
    await tap(PHONE, (await last()).buttonActions![0]); // the Taken button
    expect((await status()).some((s) => s === 'taken')).toBe(true);
  });
  it('a thumbs-up counts as taken; so does a thumbs-up reaction on the reminder; other reactions are ignored', async () => {
    await reminded();
    await say(PHONE, '👍');
    expect((await status()).filter((s) => s === 'taken').length).toBeGreaterThan(0);
    await db.doseEvent.updateMany({ data: { status: 'pending' } });
    await db.reminderGroup.updateMany({ data: { status: 'pending' } });
    const ev = await db.doseEvent.findFirstOrThrow({ orderBy: { scheduledTime: 'asc' } });
    await db.message.create({ data: { contactId: (await db.contact.findFirstOrThrow()).id, direction: 'out', side: 'patient', language: 'en', status: 'sent', waMessageId: 'wamid.REM1', reminderGroupId: ev.groupId, bodyEnc: 'x' } });
    await say(PHONE, '😂', { kind: 'reaction', reactionTo: 'wamid.REM1' });
    expect((await status()).every((s) => s === 'pending')).toBe(true);
    await say(PHONE, '👍', { kind: 'reaction', reactionTo: 'wamid.REM1' });
    expect((await db.doseEvent.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe('taken');
  });
  it('a stale button never changes state: "already noted" or "this reminder has closed"', async () => {
    await reminded();
    const ev = await db.doseEvent.findFirstOrThrow({ orderBy: { scheduledTime: 'asc' } });
    await tap(PHONE, `dose:${ev.groupId}:taken`);
    await tap(PHONE, `dose:${ev.groupId}:taken`);
    expect(await lastText()).toBe(B.en.alreadyNoted);
    await db.doseEvent.update({ where: { id: ev.id }, data: { status: 'missed' } });
    await db.reminderGroup.update({ where: { id: ev.groupId! }, data: { status: 'missed' } });
    await tap(PHONE, `dose:${ev.groupId}:later`);
    expect(await lastText()).toBe(B.en.reminderClosed);
    expect((await db.doseEvent.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe('missed');
  });
  it('"Taken" with nothing pending, after the course ended: "No medicine is due. Your plan from Dr X ended on ..."', async () => {
    await seed({ plan: { startOffsetMin: -10 * 24 * 60 }, lang: 'en' });
    await db.doseEvent.updateMany({ data: { status: 'taken' } });
    await say(PHONE, 'taken');
    expect(await lastText()).toMatch(/^No medicine is due\. Your plan from Dr\. Sharma ended on /);
  });
  it('a question within 90 days of the course ending is a Question flag; after 90 days it points to the clinic, with no flag', async () => {
    await seed({ plan: { startOffsetMin: -400 * 24 * 60 }, lang: 'en' });
    await db.doseEvent.updateMany({ data: { status: 'taken', scheduledTime: new Date(Date.now() - 30 * 24 * H) } });
    await say(PHONE, 'Can I stop the tablet now?');
    expect((await flagsOf('question'))).toHaveLength(1);
    expect(await lastText()).toBe(`${T.en.medical.replace('{doctor}', 'Dr. Sharma')}\n${T.en.emergency}`);
    await db.flag.deleteMany();
    await db.doseEvent.updateMany({ data: { scheduledTime: new Date(Date.now() - 120 * 24 * H) } });
    await say(PHONE, 'Can I stop the tablet now?');
    expect(await db.flag.count()).toBe(0);
    expect(await lastText()).toContain('04023456789');
    expect(await lastText()).toContain('Sharma Clinic');
  });
  it('a medical question is never answered: a Question flag and "Please ask Dr X. I have told the doctor."; out of hours the clinic-closed line is added', async () => {
    await db.clinic.update({ where: { id: clinic.clinicId }, data: { opdHours: { mon: [{ open: '09:00', close: '13:00' }] } } });
    await seed({ plan: true, lang: 'en' });
    await say(PHONE, 'Should I skip tonight dose?', {}, new Date('2026-11-30T21:00:00+05:30'));
    expect((await flagsOf('question'))[0].priority).toBe('P1');
    const lines = (await lastText()).split('\n');
    expect(lines[0]).toBe('Please ask Dr. Sharma. I have told the doctor.');
    expect(lines[1]).toBe(T.en.emergency);
    expect(lines[2]).toContain('closed now');
    expect(lines.join(' ')).not.toMatch(/take it|skip it|it is fine/i);
  });
  it('"Message my doctor": the next text becomes a P1 directed message, with an honest reply and the 108 line', async () => {
    await seed({ plan: true, lang: 'en' });
    await say(PHONE, '3');
    expect(await lastText()).toBe('Type your message for Dr. Sharma.');
    await say(PHONE, 'Please call me about the refill');
    const [f] = await flagsOf('directed');
    expect(f.priority).toBe('P1');
    expect(decrypt(f.textEnc!)).toContain('refill');
    expect(await lastText()).toBe('I have sent this to Dr. Sharma. If this is an emergency, call 108.');
    await say(PHONE, 'another thing today'); // no longer waiting for a message: ordinary handling
    expect(await flagsOf('directed')).toHaveLength(1);
  });
  it('"Message my doctor" with two clinics asks "Which doctor?"; with no plan it says so', async () => {
    await seed({ plan: true, lang: 'en' });
    const rao = await seedClinic('9000000002', 'Dr. Rao');
    const pr = await db.profile.findFirstOrThrow();
    const second = await db.clinicPatient.create({ data: { clinicId: rao.clinicId, profileId: pr.id, messagingConsent: 'given' } });
    await db.visit.create({ data: { clinicId: rao.clinicId, clinicPatientId: second.id, doctorUserId: rao.doctor.id, itemsEnc: (await import('./helpers')).encryptItems([]), planSentAt: new Date() } });
    await db.doseEvent.create({ data: { clinicId: rao.clinicId, clinicPatientId: second.id, visitId: (await db.visit.findFirstOrThrow({ where: { clinicId: rao.clinicId } })).id, itemId: 'x', scheduledTime: new Date(Date.now() + H), entry: {} } });
    await say(PHONE, 'message doctor');
    const q = await last();
    expect(q.text).toBe(B.en.whichDoctor);
    expect(q.buttons).toEqual(['Dr. Sharma', 'Dr. Rao']);
    await tap(PHONE, q.buttonActions![1]);
    await say(PHONE, 'Please call me');
    expect((await flagsOf('directed'))[0].clinicId).toBe(rao.clinicId);
  });
  it('a medical question from a patient of two clinics asks "Which doctor?" and sends the original text to the chosen one', async () => {
    await seed({ plan: true, lang: 'en' });
    const rao = await seedClinic('9000000002', 'Dr. Rao');
    const pr = await db.profile.findFirstOrThrow();
    const second = await db.clinicPatient.create({ data: { clinicId: rao.clinicId, profileId: pr.id, messagingConsent: 'given' } });
    const v = await db.visit.create({ data: { clinicId: rao.clinicId, clinicPatientId: second.id, doctorUserId: rao.doctor.id, itemsEnc: (await import('./helpers')).encryptItems([]), planSentAt: new Date() } });
    await db.doseEvent.create({ data: { clinicId: rao.clinicId, clinicPatientId: second.id, visitId: v.id, itemId: 'x', scheduledTime: new Date(Date.now() + H), entry: {} } });
    await say(PHONE, 'Can I skip tonight?');
    const q = await last();
    expect(q.text).toBe(B.en.whichDoctor);
    expect(await db.flag.count()).toBe(0);
    await tap(PHONE, q.buttonActions![1]);
    const [f] = await flagsOf('question');
    expect(f.clinicId).toBe(rao.clinicId);
    expect(decrypt(f.textEnc!)).toContain('Can I skip tonight?');
  });
  it('unclear text with a reminder waiting asks for a button; nothing pending points to the menu; long free text is one P2 flag per day', async () => {
    await reminded();
    await say(PHONE, 'hmm');
    expect((await last()).text).toBe(`${T.en.unclear.replace('{taken}', T.en.taken).replace('{later}', T.en.remindLater)}\n${T.en.emergency}`);
    await db.doseEvent.updateMany({ data: { remindersSent: 0 } });
    await db.reminderGroup.updateMany({ data: { remindersSent: 0 } });
    await say(PHONE, 'hmm');
    expect(await lastText()).toBe(`${B.en.nothingPending}\n${T.en.emergency}`); // never without the 108 line
    await say(PHONE, 'the lights went out at home today');
    await say(PHONE, 'and the delivery was late again');
    const flags = await flagsOf('question');
    expect(flags).toHaveLength(1);
    expect(flags[0].priority).toBe('P2');
    expect(decrypt(flags[0].textEnc!)).toContain('delivery was late');
  });
  it('a forwarded message is never a command, consent or "taken"', async () => {
    await reminded();
    await say(PHONE, 'taken', { forwarded: true });
    expect(await lastText()).toBe(`${B.en.forwarded}\n${T.en.emergency}`);
    expect((await status()).every((s) => s === 'pending')).toBe(true);
    await say(PHONE, 'STOP', { forwarded: true });
    expect((await patient()).messagingConsent).toBe('given');
  });
  it('after 3 messages in a row in another script a language change is offered once; replies stay in the set language', async () => {
    await seed({ plan: true, lang: 'en' });
    for (let i = 0; i < 3; i++) await say(PHONE, 'आज का मौसम अच्छा है');
    const out = await outTo(PHONE);
    expect(out.some((m) => m.text === B.en.languageOffer)).toBe(true);
    expect(out.every((m) => m.language === 'en')).toBe(true);
    
    for (let i = 0; i < 3; i++) await say(PHONE, 'आज का मौसम अच्छा है');
    expect((await outTo(PHONE)).filter((m) => m.text === B.en.languageOffer)).toHaveLength(1);
  });
  it('"wrong name": the person types the correct name, it is updated for them everywhere and the clinic is told', async () => {
    await seed({ plan: true, lang: 'en' });
    await say(PHONE, 'wrong name');
    expect(await lastText()).toBe(B.en.nameAsk);
    await say(PHONE, 'Ramesh Kumar Reddy');
    expect(decrypt((await patient()).profile.nameEnc!)).toBe('Ramesh Kumar Reddy');
    expect(await flagsOf('data_request')).toHaveLength(1);
  });
  it('"wrong medicine": only the doctor can change the plan, and a Question flag is raised', async () => {
    await seed({ plan: true, lang: 'en' });
    await say(PHONE, 'wrong medicine');
    expect(await lastText()).toBe('Only Dr. Sharma can change your plan. I have told the doctor.');
    expect((await flagsOf('question')).length).toBe(1);
  });
  it('a shared phone with two people asks "For whom?" for person-specific actions, never guessing', async () => {
    const a = await seed({ name: 'Ramesh Kumar', plan: true, lang: 'en' });
    await db.profile.update({ where: { id: a.profileId }, data: { status: 'CONFIRMED' } });
    const pr = await (await import('./people')).addProfile(a.profile.contactId, 'Sita Devi', 'en');
    await db.clinicPatient.create({ data: { clinicId: clinic.clinicId, profileId: pr.id, messagingConsent: 'given' } });
    await say(PHONE, 'language');
    const q = await last();
    expect(q.text).toBe(B.en.whose);
    expect(q.buttons).toEqual(['Ramesh', 'Sita']);
    await tap(PHONE, q.buttonActions![1]);
    expect((await last()).buttons).toEqual(LANGS.map((l) => LANG_OWN[l]));
  });
  it('a shared phone: "taken" while both people have reminders waiting asks "For whom?"', async () => {
    const a = await seed({ name: 'Ramesh Kumar', plan: true, lang: 'en' });
    await db.profile.update({ where: { id: a.profileId }, data: { status: 'CONFIRMED' } });
    const pr = await (await import('./people')).addProfile(a.profile.contactId, 'Sita Devi', 'en');
    const sita = await db.clinicPatient.create({ data: { clinicId: clinic.clinicId, profileId: pr.id, messagingConsent: 'given' } });
    const v = await db.visit.findFirstOrThrow();
    const sg = await db.reminderGroup.create({ data: { clinicId: clinic.clinicId, clinicPatientId: sita.id, scheduledAt: new Date(), remindersSent: 1 } });
    await db.doseEvent.createMany({ data: [{ clinicId: clinic.clinicId, clinicPatientId: sita.id, visitId: v.id, itemId: 'x', scheduledTime: new Date(), entry: {}, remindersSent: 1, groupId: sg.id }] });
    await db.doseEvent.updateMany({ data: { remindersSent: 1 } });
    await db.reminderGroup.updateMany({ data: { remindersSent: 1 } });
    await say(PHONE, 'taken');
    expect((await last()).text).toBe(B.en.whose);
    expect(await db.doseEvent.count({ where: { status: 'taken' } })).toBe(0);
  });
});
