import { beforeEach, describe, expect, it } from 'vitest';
import { B } from './bot/strings';
import { encrypt } from './crypto';
import { db } from './db';
import { addFlag } from './helpers';
import { ensureContact } from './people';
import { ERASURE_WINDOW_MS, eraseProfile, purgeAuditLogBefore, reapplyTombstones, runErasureJob, runRetention } from './retention';
import { tick } from './scheduler';
import { flush, outTo, resetDb, say, seedClinic, seedPatient, tap, textsTo } from './test/helpers';

const PHONE = '9876543210';
const H = 3_600_000;
const D = 24 * H;
let clinic: Awaited<ReturnType<typeof seedClinic>>;
const seed = (o: Partial<Parameters<typeof seedPatient>[0]> = {}) => seedPatient({ clinicId: clinic.clinicId, doctorId: clinic.doctor.id, phone: PHONE, lang: 'en', ...o });
const request = () => db.dataRequest.findFirstOrThrow();

beforeEach(async () => {
  await resetDb();
  clinic = await seedClinic('9000000001', 'Dr. Sharma');
});

describe('"Delete my data" (8f): explain, confirm, 48 hours to cancel, then delete', () => {
  it('asks first, then records the request, tells the clinic, and promises 48 hours', async () => {
    const p = await seed({ plan: true });
    await say(PHONE, 'delete my data');
    const q = (await outTo(PHONE)).at(-1)!;
    expect(q.text).toContain('your doctor may keep their prescription record'.replace('your', 'Your'));
    expect(q.buttons).toEqual([B.en.deleteYes, B.en.deleteNo]);
    expect(await db.dataRequest.count()).toBe(0);
    await tap(PHONE, q.buttonActions![0]);
    expect(await request()).toMatchObject({ kind: 'ERASURE', status: 'RECEIVED', profileId: p.profileId, channel: 'whatsapp' });
    expect((await outTo(PHONE)).at(-1)!.text).toBe(B.en.deleteScheduled);
    expect(await db.flag.count({ where: { kind: 'data_request' } })).toBe(1);
    await tap(PHONE, q.buttonActions![0]); // a second tap does not create a second request
    expect(await db.dataRequest.count()).toBe(1);
  });
  it('"No" asks nothing more and deletes nothing', async () => {
    await seed();
    await say(PHONE, 'delete my data');
    const q = (await outTo(PHONE)).at(-1)!;
    await tap(PHONE, q.buttonActions![1]);
    expect(await db.dataRequest.count()).toBe(0);
    expect((await outTo(PHONE)).at(-1)!.text).toBe(B.en.deleteCancelled);
  });
  it('CANCEL inside the 48 hours cancels the request and nothing is erased', async () => {
    const p = await seed({ plan: true });
    await say(PHONE, 'delete my data');
    await tap(PHONE, (await outTo(PHONE)).at(-1)!.buttonActions![0]);
    await say(PHONE, 'cancel');
    expect((await request()).status).toBe('CANCELLED');
    expect((await outTo(PHONE)).at(-1)!.text).toBe(B.en.deleteCancelled);
    expect(await runErasureJob(new Date(Date.now() + 3 * D))).toBe(0);
    expect((await db.profile.findUniqueOrThrow({ where: { id: p.profileId } })).erasedAt).toBeNull();
    await say(PHONE, 'cancel');
    expect((await outTo(PHONE)).at(-1)!.text).toBe(B.en.deleteNothing);
  });
  it('a shared phone asks "For whom?" first: erasure is per person', async () => {
    const a = await seed({ name: 'Ramesh Kumar', plan: true });
    await db.profile.update({ where: { id: a.profileId }, data: { status: 'CONFIRMED' } });
    const { addProfile } = await import('./people');
    const pr = await addProfile(a.profile.contactId, 'Sita Devi', 'en');
    await db.clinicPatient.create({ data: { clinicId: clinic.clinicId, profileId: pr.id, messagingConsent: 'given' } });
    await say(PHONE, 'delete my data');
    const who = (await outTo(PHONE)).at(-1)!;
    expect(who.text).toBe(B.en.whose);
    await tap(PHONE, who.buttonActions![1]);
    await tap(PHONE, (await outTo(PHONE)).at(-1)!.buttonActions![0]);
    expect((await request()).profileId).toBe(pr.id);
  });
  it('the job does nothing before 48 hours; then it deletes what the plan says, and keeps the clinic\'s prescription record', async () => {
    const p = await seed({ plan: true });
    const partner = await ensureContact('9123456780');
    await db.clinicPatient.update({ where: { id: p.id }, data: { partnerStatus: 'active', partnerContactId: partner.id, partnerNameEnc: encrypt('Lakshmi') } });
    await db.visit.updateMany({ data: { transcriptEnc: encrypt('dictated words') } });
    await addFlag({ kind: 'question', clinicId: clinic.clinicId, clinicPatientId: p.id, text: 'my head hurts' });
    await say(PHONE, 'my head hurts badly');
    await say(PHONE, 'delete my data');
    await tap(PHONE, (await outTo(PHONE)).at(-1)!.buttonActions![0]);
    const t0 = new Date();

    expect(await runErasureJob(new Date(t0.getTime() + 47 * H))).toBe(0);
    expect(await db.doseEvent.count()).toBeGreaterThan(0);
    expect(await runErasureJob(new Date(t0.getTime() + ERASURE_WINDOW_MS + 1000))).toBe(1);

    expect((await request()).status).toBe('COMPLETED');
    const profile = await db.profile.findUniqueOrThrow({ where: { id: p.profileId } });
    expect(profile).toMatchObject({ nameEnc: null });
    expect(profile.erasedAt).not.toBeNull();
    expect(await db.message.count()).toBe(0); // messages, in and out
    expect(await db.doseEvent.count()).toBe(0);
    expect(await db.reminderGroup.count()).toBe(0);
    expect((await db.flag.findFirstOrThrow({ where: { kind: 'question' } })).textEnc).toBeNull(); // flag texts
    expect((await db.visit.findFirstOrThrow()).transcriptEnc).toBeNull(); // transcripts
    const cp = await db.clinicPatient.findUniqueOrThrow({ where: { id: p.id } });
    expect(cp).toMatchObject({ partnerNameEnc: null, partnerContactId: null, partnerStatus: 'none' }); // partner link
    const contact = await db.contact.findUniqueOrThrow({ where: { id: p.profile.contactId } });
    expect(contact).toMatchObject({ phoneEnc: null }); // contact data
    expect(contact.erasedAt).not.toBeNull();
    expect(contact.phoneHash).toBe(`erased:${contact.id}`);
    expect((await db.visit.findFirstOrThrow()).itemsEnc).toBeTruthy(); // "your doctor may keep their prescription record"
    expect((await db.consentRecord.findMany({ orderBy: { at: 'asc' } })).map((r) => r.action)).toEqual(['GIVEN', 'WITHDRAWN']);
    expect(await db.erasureTombstone.count()).toBe(1);
    expect(await db.auditLog.count({ where: { action: 'erasure.execute' } })).toBe(1);
  });
  it('erasure stops every reminder: the scheduler has nothing left to send (P1b-08)', async () => {
    const p = await seed({ plan: { startOffsetMin: 5 } });
    await eraseProfile(p.profileId);
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: p.id } })).messagingConsent).toBe('withdrawn');
    await tick(new Date(Date.now() + 40 * D), 1);
    expect(await db.message.count()).toBe(0);
  });
  it('an erased person is a stranger again: unknown notice, no patient record answers, and a new consent makes a new person', async () => {
    const p = await seed({ plan: true });
    await eraseProfile(p.profileId);
    await say(PHONE, 'hello');
    expect((await textsTo(PHONE))[0]).toContain('This is Rem');
    const fresh = await ensureContact(PHONE);
    expect(fresh.id).not.toBe(p.profile.contactId);
  });
  it('on a shared phone only that person goes: the phone and the other person stay', async () => {
    const a = await seed({ name: 'Ramesh Kumar', plan: true });
    await db.profile.update({ where: { id: a.profileId }, data: { status: 'CONFIRMED' } });
    const { addProfile } = await import('./people');
    const pr = await addProfile(a.profile.contactId, 'Sita Devi', 'en');
    const sita = await db.clinicPatient.create({ data: { clinicId: clinic.clinicId, profileId: pr.id, messagingConsent: 'given' } });
    await eraseProfile(pr.id);
    const contact = await db.contact.findUniqueOrThrow({ where: { id: a.profile.contactId } });
    expect(contact.erasedAt).toBeNull();
    expect(contact.phoneEnc).not.toBeNull();
    expect(await db.doseEvent.count({ where: { clinicPatientId: a.id } })).toBeGreaterThan(0);
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: sita.id } })).messagingConsent).toBe('withdrawn');
  });
  it('the tombstone lets a backup restore re-apply the erasure, and is purged after 60 days', async () => {
    const p = await seed({ plan: true });
    await eraseProfile(p.profileId);
    // A restore from a backup brings the person back.
    await db.profile.update({ where: { id: p.profileId }, data: { erasedAt: null, nameEnc: encrypt('Ramesh Kumar') } });
    expect(await reapplyTombstones()).toBe(1);
    expect((await db.profile.findUniqueOrThrow({ where: { id: p.profileId } })).nameEnc).toBeNull();
    expect(await reapplyTombstones()).toBe(0);
    await runRetention(new Date(Date.now() + 59 * D));
    expect(await db.erasureTombstone.count()).toBe(1);
    await runRetention(new Date(Date.now() + 61 * D));
    expect(await db.erasureTombstone.count()).toBe(0);
  });
  it('consent records and the audit log can only be deleted by the retention path, and the purge keeps the proof it ran', async () => {
    await seed();
    await expect(db.consentRecord.deleteMany()).rejects.toThrow(/append-only/);
    await db.auditLog.create({ data: { actorType: 'SYSTEM', action: 'old.thing', at: new Date(Date.now() - 4 * 365 * D) } });
    await expect(db.auditLog.deleteMany()).rejects.toThrow(/append-only/);
    expect(await purgeAuditLogBefore(new Date(Date.now() - 3 * 365 * D))).toBe(1);
    expect(await db.auditLog.count({ where: { action: 'retention.run' } })).toBe(1);
  });
});

describe('scheduled retention (PRODUCT_PLAN 9 table)', () => {
  const ago = (days: number) => new Date(Date.now() - days * D);

  it('transcripts at 90 days, outbound text at 90 days, login codes at 24 hours, processed webhook events at 30 days', async () => {
    const p = await seed({ plan: true });
    const contactId = p.profile.contactId;
    await db.visit.updateMany({ data: { date: ago(91), transcriptEnc: encrypt('words') } });
    const mk = (days: number, extra = {}) => db.message.create({ data: { contactId, direction: 'out', side: 'patient', language: 'en', status: 'sent', bodyEnc: encrypt('x'), paramsEnc: encrypt('["x"]'), createdAt: ago(days), ...extra } });
    const old = await mk(91);
    const fresh = await mk(10);
    const otp = await mk(2, { class: 'otp' });
    await db.otpCode.create({ data: { phoneHash: 'h', codeHash: 'c', expiresAt: ago(1), createdAt: ago(2) } });
    await db.webhookEvent.create({ data: { externalId: 'old', payloadEnc: 'x', processedAt: ago(31) } });
    await db.webhookEvent.create({ data: { externalId: 'new', payloadEnc: 'x', processedAt: ago(1) } });
    await db.webhookEvent.create({ data: { externalId: 'waiting', payloadEnc: 'x', receivedAt: ago(40) } });

    const r = await runRetention();
    expect(r).toMatchObject({ transcripts: 1, outboundText: 1, otpMessages: 1, otpCodes: 1, webhookEvents: 1 });
    expect((await db.visit.findFirstOrThrow()).transcriptEnc).toBeNull();
    expect(await db.message.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({ bodyEnc: null, paramsEnc: null });
    expect((await db.message.findUniqueOrThrow({ where: { id: fresh.id } })).bodyEnc).not.toBeNull();
    expect((await db.message.findUniqueOrThrow({ where: { id: otp.id } })).paramsEnc).toBeNull();
    expect((await db.webhookEvent.findMany({ select: { externalId: true } })).map((e) => e.externalId).sort()).toEqual(['new', 'waiting']);
    expect(await db.auditLog.count({ where: { action: 'retention.schedule' } })).toBe(1);
  });
  it('a stranger\'s phone number is kept 30 days and then deleted with its notice', async () => {
    await say('9000012345', 'hello');
    expect(await db.contact.count()).toBe(1);
    await runRetention(new Date(Date.now() + 29 * D));
    expect(await db.contact.count()).toBe(1);
    expect((await runRetention(new Date(Date.now() + 31 * D))).unknownNumbers).toBe(1);
    expect(await db.contact.count()).toBe(0);
    expect(await db.message.count()).toBe(0);
  });
  it('consent never answered: at 30 days the phone and the held plan are deleted; an answered one is never touched', async () => {
    const waiting = await seed({ consent: 'pending', provisional: true, plan: true, phone: '9111111111', name: 'Waiting Person' });
    await db.clinicPatient.update({ where: { id: waiting.id }, data: { consentRequestedAt: ago(31) } });
    const answered = await seed({ consent: 'given', plan: true, phone: '9222222222', name: 'Answered Person' });
    const r = await runRetention();
    expect(r.unansweredConsent).toBe(1);
    expect(await db.clinicPatient.findUnique({ where: { id: waiting.id } })).toBeNull();
    expect(await db.visit.count({ where: { clinicPatientId: waiting.id } })).toBe(0);
    expect(await db.contact.findUnique({ where: { id: waiting.profile.contactId } })).not.toBeNull(); // the Contact row stays until the unknown-number rule removes it
    expect(await db.clinicPatient.findUnique({ where: { id: answered.id } })).not.toBeNull();
  });
  it('a year after the course ended: replies, flag texts and dose events go; before that they stay', async () => {
    const p = await seed({ plan: { startOffsetMin: -500 * 24 * 60 } });
    await db.doseEvent.updateMany({ data: { scheduledTime: ago(364), status: 'taken' } });
    await db.message.create({ data: { contactId: p.profile.contactId, clinicPatientId: p.id, direction: 'in', side: 'patient', language: 'en', bodyEnc: encrypt('hi'), status: 'delivered' } });
    await addFlag({ kind: 'question', clinicId: clinic.clinicId, clinicPatientId: p.id, text: 'q' });
    const before = await runRetention();
    expect(before).toMatchObject({ inboundText: 0, flagText: 0, doseEvents: 0 });
    await db.doseEvent.updateMany({ data: { scheduledTime: ago(366) } });
    const after = await runRetention();
    expect(after).toMatchObject({ inboundText: 1, flagText: 1 });
    expect(after.doseEvents).toBeGreaterThan(0);
    expect(await db.visit.count()).toBe(1); // the plan itself stays 3 years
  });
  it('plans are deleted 3 years after the last plan at that clinic', async () => {
    await seed({ plan: true });
    await db.visit.updateMany({ data: { date: ago(365 * 3 - 5) } });
    expect((await runRetention()).plans).toBe(0);
    await db.visit.updateMany({ data: { date: ago(365 * 3 + 5) } });
    expect((await runRetention()).plans).toBe(1);
  });
  it('the worker can run it twice in a row without harm', async () => {
    await seed({ plan: true });
    await runRetention();
    await expect(runRetention()).resolves.toBeTruthy();
    await flush();
  });
});
