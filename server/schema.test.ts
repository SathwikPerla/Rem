import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { recordConsent, latestConsent, grantSharing, revokeAllSharing, hasSharing } from './consent';
import { decrypt, encrypt, lookupHash } from './crypto';
import { db } from './db';
import { MAX_PROFILES_PER_CONTACT, ProfileLimitError, addProfile, ensureContact } from './people';
import { DEMO, seedDemo } from './seedDemo';
import { resetDb } from './test/helpers';
import { visitItems } from './helpers';

beforeEach(resetDb);

const newClinic = (name = 'Clinic') => db.clinic.create({ data: { name } });
const newProfile = async (phone = '9111111111') => addProfile((await ensureContact(phone)).id, 'Test Person', 'en');
const newPatient = async (clinicId: string, profileId: string) => db.clinicPatient.create({ data: { clinicId, profileId } });

describe('one phone, at most 3 people', () => {
  it('addProfile allows 3 and refuses the 4th', async () => {
    const c = await ensureContact('9111111111');
    for (let i = 0; i < MAX_PROFILES_PER_CONTACT; i++) await addProfile(c.id, `Person ${i}`, 'en');
    await expect(addProfile(c.id, 'Person 4', 'en')).rejects.toBeInstanceOf(ProfileLimitError);
    expect(await db.profile.count({ where: { contactId: c.id } })).toBe(3);
  });
  it('the database refuses a 4th profile even when the code is bypassed', async () => {
    const c = await ensureContact('9111111111');
    for (let i = 0; i < 3; i++) await db.profile.create({ data: { contactId: c.id, nameEnc: encrypt(`P${i}`), language: 'en' } });
    await expect(db.profile.create({ data: { contactId: c.id, nameEnc: encrypt('P4'), language: 'en' } })).rejects.toThrow(/at most 3 profiles/);
  });
  it('concurrent requests cannot take more than the last slots', async () => {
    const c = await ensureContact('9111111111');
    const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => addProfile(c.id, `P${i}`, 'te')));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(await db.profile.count({ where: { contactId: c.id } })).toBe(3);
  });
  it('another phone has its own 3 slots', async () => {
    const a = await ensureContact('9111111111');
    const b = await ensureContact('9222222222');
    for (let i = 0; i < 3; i++) await addProfile(a.id, `A${i}`, 'en');
    await expect(addProfile(b.id, 'B0', 'en')).resolves.toBeTruthy();
  });
  it('the patient name is stored encrypted', async () => {
    const p = await newProfile();
    expect(p.nameEnc).not.toContain('Test Person');
    expect(decrypt(p.nameEnc!)).toBe('Test Person');
  });
});

describe('unique constraints', () => {
  it('one ClinicPatient per clinic and person, but the same person can belong to two clinics', async () => {
    const [a, b, p] = [await newClinic('A'), await newClinic('B'), await newProfile()];
    await newPatient(a.id, p.id);
    await expect(newPatient(a.id, p.id)).rejects.toThrow();
    await expect(newPatient(b.id, p.id)).resolves.toBeTruthy();
  });
  it('a phone number is one Contact, a user phone is one User', async () => {
    const first = await ensureContact('9111111111');
    expect((await ensureContact('9111111111')).id).toBe(first.id);
    await expect(db.contact.create({ data: { phoneHash: lookupHash('9111111111'), phoneEnc: encrypt('9111111111') } })).rejects.toThrow();
    const mk = () => db.user.create({ data: { name: 'U', phoneHash: lookupHash('9000000009'), phoneEnc: encrypt('9000000009') } });
    await mk();
    await expect(mk()).rejects.toThrow();
  });
  it('one membership per user and clinic', async () => {
    const c = await newClinic();
    const u = await db.user.create({ data: { name: 'U', phoneHash: 'h', phoneEnc: 'e' } });
    await db.membership.create({ data: { userId: u.id, clinicId: c.id, role: 'OWNER' } });
    await expect(db.membership.create({ data: { userId: u.id, clinicId: c.id, role: 'FRONT_DESK' } })).rejects.toThrow();
  });
  it('one sharing grant per person and clinic', async () => {
    const [c, p] = [await newClinic(), await newProfile()];
    await db.sharingGrant.create({ data: { profileId: p.id, clinicId: c.id, source: 'CONSENT_BUTTON' } });
    await expect(db.sharingGrant.create({ data: { profileId: p.id, clinicId: c.id, source: 'MENU' } })).rejects.toThrow();
  });
  it('a retried visit with the same idempotency key is refused', async () => {
    const [c, p] = [await newClinic(), await newProfile()];
    const cp = await newPatient(c.id, p.id);
    const u = await db.user.create({ data: { name: 'U', phoneHash: 'h', phoneEnc: 'e' } });
    const mk = () => db.visit.create({ data: { clinicId: c.id, clinicPatientId: cp.id, doctorUserId: u.id, transcriptEnc: 't', itemsEnc: 'i', idempotencyKey: 'k1' } });
    await mk();
    await expect(mk()).rejects.toThrow();
  });
  it('a WhatsApp message id and an idempotency key each appear once in the log', async () => {
    const [c, p] = [await newClinic(), await newProfile()];
    const cp = await newPatient(c.id, p.id);
    const contact = await db.contact.findFirstOrThrow();
    const mk = (extra: object) => db.message.create({ data: { clinicId: c.id, contactId: contact.id, clinicPatientId: cp.id, direction: 'out', side: 'patient', language: 'en', bodyEnc: 'x', ...extra } });
    await mk({ waMessageId: 'wamid.1' });
    await expect(mk({ waMessageId: 'wamid.1' })).rejects.toThrow();
    await mk({ idempotencyKey: 'group:1:r1' });
    await expect(mk({ idempotencyKey: 'group:1:r1' })).rejects.toThrow();
    await mk({}); // keys default to a fresh uuid
  });
  it('one reminder group per patient and slot', async () => {
    const [c, p] = [await newClinic(), await newProfile()];
    const cp = await newPatient(c.id, p.id);
    const at = new Date('2026-12-01T03:00:00Z');
    await db.reminderGroup.create({ data: { clinicId: c.id, clinicPatientId: cp.id, scheduledAt: at } });
    await expect(db.reminderGroup.create({ data: { clinicId: c.id, clinicPatientId: cp.id, scheduledAt: at } })).rejects.toThrow();
  });
  it('one usage row per clinic, day and metric', async () => {
    const c = await newClinic();
    const row = { clinicId: c.id, day: new Date('2026-12-01'), metric: 'WA_UTILITY' as const, quantity: 3n };
    await db.usageRecord.create({ data: row });
    await expect(db.usageRecord.create({ data: row })).rejects.toThrow();
  });
  it('a feature flag is unique per clinic, and there is one global row per key', async () => {
    const c = await newClinic();
    await db.featureFlag.create({ data: { key: 'push', enabled: true } });
    await expect(db.featureFlag.create({ data: { key: 'push', enabled: false } })).rejects.toThrow();
    await db.featureFlag.create({ data: { key: 'push', clinicId: c.id, enabled: false } });
    await expect(db.featureFlag.create({ data: { key: 'push', clinicId: c.id, enabled: true } })).rejects.toThrow();
  });
  it('quiet hours must be HH:MM', async () => {
    const [c, p] = [await newClinic(), await newProfile()];
    await expect(db.clinicPatient.create({ data: { clinicId: c.id, profileId: p.id, quietStart: '25:00' } })).rejects.toThrow();
  });
});

describe('append-only records', () => {
  async function aRecord() {
    const [c, p] = [await newClinic(), await newProfile()];
    const r = await recordConsent({ profileId: p.id, clinicId: c.id, purpose: 'MESSAGING', action: 'GIVEN', language: 'en', channel: 'WHATSAPP_BUTTON' });
    return { c, p, r };
  }
  it('a consent record cannot be changed or deleted', async () => {
    const { r } = await aRecord();
    await expect(db.consentRecord.update({ where: { id: r.id }, data: { action: 'WITHDRAWN' } })).rejects.toThrow(/append-only/);
    await expect(db.consentRecord.delete({ where: { id: r.id } })).rejects.toThrow(/append-only/);
    await expect(db.consentRecord.deleteMany()).rejects.toThrow(/append-only/);
    expect(await db.consentRecord.count()).toBe(1);
  });
  it('an audit entry cannot be changed or deleted', async () => {
    const e = await db.auditLog.create({ data: { actorType: 'SYSTEM', action: 'test.event', metadata: { n: 1 } } });
    await expect(db.auditLog.update({ where: { id: e.id }, data: { action: 'x' } })).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: e.id } })).rejects.toThrow(/append-only/);
    expect(typeof e.id).toBe('bigint');
  });
  it('withdrawing consent adds a record and flips the cache, it never rewrites history', async () => {
    const { c, p } = await aRecord();
    const cp = await newPatient(c.id, p.id);
    await recordConsent({ profileId: p.id, clinicId: c.id, purpose: 'MESSAGING', action: 'GIVEN', language: 'en', channel: 'QR_JOIN' });
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: cp.id } })).messagingConsent).toBe('given');
    await recordConsent({ profileId: p.id, clinicId: c.id, purpose: 'MESSAGING', action: 'WITHDRAWN', language: 'en', channel: 'WHATSAPP_TEXT' });
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: cp.id } })).messagingConsent).toBe('withdrawn');
    expect(await db.consentRecord.count()).toBe(3);
    expect((await latestConsent(p.id, c.id, 'MESSAGING'))!.action).toBe('WITHDRAWN');
  });
  it('consent is per clinic: agreeing to one clinic says nothing about another', async () => {
    const [a, b, p] = [await newClinic('A'), await newClinic('B'), await newProfile()];
    const cpA = await newPatient(a.id, p.id);
    const cpB = await newPatient(b.id, p.id);
    await recordConsent({ profileId: p.id, clinicId: a.id, purpose: 'MESSAGING', action: 'GIVEN', language: 'en', channel: 'WHATSAPP_BUTTON' });
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: cpA.id } })).messagingConsent).toBe('given');
    expect((await db.clinicPatient.findUniqueOrThrow({ where: { id: cpB.id } })).messagingConsent).toBe('pending');
    expect(await latestConsent(p.id, b.id, 'MESSAGING')).toBeNull();
  });
  it('consent texts are versioned rows that records point to', async () => {
    const { r } = await aRecord();
    const t = await db.consentText.findUniqueOrThrow({ where: { id: r.consentTextId } });
    expect(t).toMatchObject({ key: 'messaging_consent', version: 1, language: 'en' });
    await expect(db.consentText.create({ data: { key: t.key, version: 1, language: 'en', body: 'again' } })).rejects.toThrow();
  });
});

describe('sharing grants (rule 4)', () => {
  it('grant, revoke and re-grant keep one row and leave a consent trail', async () => {
    const [c, p] = [await newClinic(), await newProfile()];
    await grantSharing(p.id, c.id, 'CONSENT_BUTTON', 'en', 'WHATSAPP_BUTTON');
    expect(await hasSharing(p.id, c.id)).toBe(true);
    await revokeAllSharing(p.id, 'en');
    expect(await hasSharing(p.id, c.id)).toBe(false);
    await grantSharing(p.id, c.id, 'SHARE_COMMAND', 'en', 'WHATSAPP_TEXT');
    expect(await hasSharing(p.id, c.id)).toBe(true);
    expect(await db.sharingGrant.count()).toBe(1);
    expect((await db.consentRecord.findMany({ where: { purpose: 'SHARING' }, orderBy: { at: 'asc' } })).map((r) => r.action)).toEqual(['GIVEN', 'WITHDRAWN', 'GIVEN']);
  });
  it('a grant to one clinic does not open another', async () => {
    const [a, b, p] = [await newClinic('A'), await newClinic('B'), await newProfile()];
    await grantSharing(p.id, a.id, 'CONSENT_BUTTON', 'en', 'WHATSAPP_BUTTON');
    expect(await hasSharing(p.id, b.id)).toBe(false);
  });
});

describe('statuses, versions and flags', () => {
  async function aVisit() {
    const [c, p] = [await newClinic(), await newProfile()];
    const cp = await newPatient(c.id, p.id);
    const u = await db.user.create({ data: { name: 'U', phoneHash: 'h', phoneEnc: 'e' } });
    const v = await db.visit.create({ data: { clinicId: c.id, clinicPatientId: cp.id, doctorUserId: u.id, transcriptEnc: 't', itemsEnc: 'i' } });
    return { c, cp, u, v };
  }
  it('a new visit is version 1 and active; a change supersedes it', async () => {
    const { c, cp, u, v } = await aVisit();
    expect(v).toMatchObject({ version: 1, status: 'active', supersedesId: null, planSentAt: null });
    const v2 = await db.visit.create({ data: { clinicId: c.id, clinicPatientId: cp.id, doctorUserId: u.id, transcriptEnc: 't', itemsEnc: 'i', version: 2, supersedesId: v.id } });
    await db.visit.update({ where: { id: v.id }, data: { status: 'superseded' } });
    expect((await db.visit.findUniqueOrThrow({ where: { id: v2.id }, include: { supersedes: true } })).supersedes?.status).toBe('superseded');
  });
  it('every dose status in the plan can be stored', async () => {
    const { c, cp, v } = await aVisit();
    const statuses = ['pending', 'taken', 'taken_late', 'skipped', 'missed', 'paused', 'superseded', 'cancelled'] as const;
    for (const status of statuses) await db.doseEvent.create({ data: { clinicId: c.id, clinicPatientId: cp.id, visitId: v.id, itemId: 'i', scheduledTime: new Date(), status, entry: {} } });
    expect(await db.doseEvent.count()).toBe(8);
    await expect(db.doseEvent.create({ data: { clinicId: c.id, clinicPatientId: cp.id, visitId: v.id, itemId: 'i', scheduledTime: new Date(), status: 'nonsense' as never, entry: {} } })).rejects.toThrow();
  });
  it('a flag carries priority, acknowledgement, outcome and escalation state', async () => {
    const { c, cp } = await aVisit();
    const f = await db.flag.create({ data: { clinicId: c.id, clinicPatientId: cp.id, priority: 'P0', kind: 'emergency', textEnc: encrypt('x'), nextEscalationAt: new Date(Date.now() + 900_000) } });
    expect(f).toMatchObject({ escalationLevel: 0, acknowledgedAt: null, resolvedAt: null, outcome: null });
    const done = await db.flag.update({ where: { id: f.id }, data: { acknowledgedAt: new Date(), resolvedAt: new Date(), outcome: 'called_patient' } });
    expect(done.outcome).toBe('called_patient');
  });
  it('a clinic defaults to Asia/Kolkata, pending, and stores OPD hours and languages', async () => {
    const c = await db.clinic.create({ data: { name: 'C', languages: ['en', 'te'], opdHours: { mon: [{ open: '09:00', close: '13:00' }] } } });
    expect(c).toMatchObject({ timezone: 'Asia/Kolkata', status: 'PENDING', languages: ['en', 'te'] });
    expect(c.opdHours).toEqual({ mon: [{ open: '09:00', close: '13:00' }] });
  });
  it('timestamps are stored in UTC', async () => {
    const t = new Date('2026-12-01T03:30:00.000Z');
    const c = await db.clinic.create({ data: { name: 'C', awayFrom: t } });
    const [row] = await db.$queryRaw<{ s: string }[]>`SELECT to_char("awayFrom", 'YYYY-MM-DD"T"HH24:MI:SS') AS s FROM "Clinic" WHERE id = ${c.id}`;
    expect(row.s).toBe('2026-12-01T03:30:00');
  });
});

const BOOTSTRAP = '9000000009'; // BOOTSTRAP_OWNER_PHONE in vite.config.ts

describe('seed and first login', () => {
  const app = createApp();
  let lastCode = '';
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => {
      const m = String(a[0]).match(/login code .*: (\d{6})/);
      if (m) lastCode = m[1];
    });
  });
  afterAll(() => vi.restoreAllMocks());
  const login = async (phone: string) => {
    const agent = request.agent(app);
    await agent.post('/api/auth/otp/request').send({ phone }).expect(200);
    await agent.post('/api/auth/otp/verify').send({ phone, code: lastCode }).expect(200);
    return agent;
  };

  it('seeds a demo clinic with OPD hours, an owner, a front-desk user, an admin and patients', async () => {
    const { clinicId } = await seedDemo();
    const clinic = await db.clinic.findUniqueOrThrow({ where: { id: clinicId }, include: { memberships: { include: { user: true } } } });
    expect(clinic).toMatchObject({ name: 'Demo Clinic', timezone: 'Asia/Kolkata', status: 'ACTIVE' });
    expect(Object.keys(clinic.opdHours as object)).toContain('mon');
    expect(clinic.memberships.map((m) => m.role).sort()).toEqual(['FRONT_DESK', 'OWNER']);
    expect(await db.adminUser.findFirstOrThrow()).toMatchObject({ role: 'SUPER_ADMIN', active: true });
    expect(await db.clinicPatient.count()).toBe(2);
    const visit = await db.visit.findFirstOrThrow({ where: { clinicPatient: { messagingConsent: 'given' } } });
    expect(visitItems(visit).length).toBeGreaterThan(0);
    expect(await db.doseEvent.count()).toBeGreaterThan(0);
    expect(await db.message.count()).toBe(0); // the seed never sends anything
  });
  it('is safe to run twice', async () => {
    await seedDemo();
    const counts = async () => [await db.clinic.count(), await db.user.count(), await db.membership.count(), await db.clinicPatient.count(), await db.visit.count(), await db.doseEvent.count(), await db.consentRecord.count(), await db.sharingGrant.count(), await db.adminUser.count()];
    const first = await counts();
    await seedDemo();
    expect(await counts()).toEqual(first);
  });
  it('the seeded owner can log in and sees the demo patients; the held plan has no reminders', async () => {
    await seedDemo();
    const agent = await login(DEMO.ownerPhone);
    const patients = (await agent.get('/api/patients').expect(200)).body.patients as { name: string; consent: string }[];
    expect(patients.map((p) => p.name).sort()).toEqual(['Demo Patient One', 'Demo Patient Two']);
    expect(patients.find((p) => p.name === 'Demo Patient Two')!.consent).toBe('pending');
    expect(await db.doseEvent.count({ where: { clinicPatient: { messagingConsent: 'pending' } } })).toBe(0);
  });
  it('the development bootstrap phone gets its own clinic and an OWNER membership on first login', async () => {
    const agent = await login(BOOTSTRAP);
    const me = (await agent.get('/api/me').expect(200)).body.doctor;
    expect(me.name).toBe('Dr.');
    const m = await db.membership.findFirstOrThrow({ include: { clinic: true } });
    expect(m).toMatchObject({ role: 'OWNER', status: 'ACTIVE' });
    expect(m.clinic.status).toBe('ACTIVE');
    await agent.patch('/api/me').send({ name: 'Dr. Rao', clinic: 'Rao Clinic' }).expect(200);
    expect((await db.clinic.findUniqueOrThrow({ where: { id: m.clinicId } })).name).toBe('Rao Clinic');
    await login(BOOTSTRAP); // second login reuses the same account
    expect(await db.clinic.count()).toBe(1);
    expect(await db.user.count()).toBe(1);
  });
  it('the seeded front-desk user signs in to the clinic they belong to, as FRONT_DESK', async () => {
    const { clinicId } = await seedDemo();
    const agent = await login(DEMO.frontDeskPhone);
    const me = (await agent.get('/api/me').expect(200)).body;
    expect(me.doctor.name).toBe('Demo Front Desk');
    expect(me.role).toBe('FRONT_DESK');
    const m = await db.membership.findFirstOrThrow({ where: { user: { name: 'Demo Front Desk' } } });
    expect(m).toMatchObject({ role: 'FRONT_DESK', clinicId });
  });
});
