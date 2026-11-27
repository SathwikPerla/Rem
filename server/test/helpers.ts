import { createHash } from 'node:crypto';
import { decrypt, encrypt, lookupHash } from '../crypto';
import { db } from '../db';
import type { ClinicRole } from '../generated/client';
import { TEST_DATABASE_URL } from '../dbDefaults';
import { truncateAll } from '../scripts/pgAdmin';
import { normalize, parseDictation, type Lang } from '@rem/core';
import { createInvite } from '../accounts';
import { addFlag, encryptItems } from '../helpers';
import { logMessage } from '../messaging';
import { addProfile, ensureContact, loadPatient } from '../people';

/** Empties every table. Call from `beforeEach` in tests that use the database. */
export const resetDb = () => truncateAll(process.env.TEST_DATABASE_URL ?? TEST_DATABASE_URL);


/** A user (found by phone, or created) with a membership in a clinic. Without a clinic id, a new ACTIVE clinic is created. */
export async function addMember(phone: string, role: ClinicRole, clinicId?: string, name = role === 'OWNER' ? 'Dr. Test' : 'Front Desk') {
  const user = await db.user.upsert({ where: { phoneHash: lookupHash(phone) }, create: { name, phoneHash: lookupHash(phone), phoneEnc: encrypt(phone) }, update: {} });
  const cid = clinicId ?? (await db.clinic.create({ data: { name: `${name} Clinic`, status: 'ACTIVE' } })).id;
  await db.membership.upsert({ where: { userId_clinicId: { userId: user.id, clinicId: cid } }, create: { userId: user.id, clinicId: cid, role }, update: { role, status: 'ACTIVE' } });
  return { user, clinicId: cid };
}

/** Starts a session for the user in the clinic without going through the login code, and returns the cookie header. */
export async function sessionCookie(userId: string, clinicId: string): Promise<string> {
  const token = `test-token-${userId}-${clinicId}`;
  await db.authSession.upsert({
    where: { id: createHash('sha256').update(token).digest('hex') },
    create: { id: createHash('sha256').update(token).digest('hex'), userId, clinicId, expiresAt: new Date(Date.now() + 3_600_000) },
    update: {},
  });
  return `rem_session=${token}`;
}

// ───────────── a small world of two clinics, for the authorization tests ─────────────

export const WORLD = {
  patientName: 'Ramesh Kumar',
  patientPhone: '9876543210',
  planText: '1. Metformin 500 mg after breakfast',
  replyText: 'my head hurts badly',
  rx: 'Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5 once at night for 30 days',
  inviteePhone: '9000000077',
};

/** Two clinics (A and B), each with an owner and a front desk, and in clinic A one patient with a plan, a reply, a flag and an open invite. */
export async function buildWorld(opts: { shared: boolean }) {
  const a = await addMember('9000000001', 'OWNER', undefined, 'Dr. Alpha');
  const b = await addMember('9000000002', 'OWNER', undefined, 'Dr. Beta');
  const deskA = await addMember('9000000011', 'FRONT_DESK', a.clinicId, 'Desk Alpha');
  const deskB = await addMember('9000000012', 'FRONT_DESK', b.clinicId, 'Desk Beta');

  const contact = await ensureContact(WORLD.patientPhone);
  const profile = await addProfile(contact.id, WORLD.patientName, 'te');
  const cp = await db.clinicPatient.create({ data: { clinicId: a.clinicId, profileId: profile.id, messagingConsent: 'given' } });
  const items = parseDictation(normalize(WORLD.rx)).items;
  const visit = await db.visit.create({ data: { clinicId: a.clinicId, clinicPatientId: cp.id, doctorUserId: a.user.id, transcriptEnc: encrypt(WORLD.rx), itemsEnc: encryptItems(items), planSentAt: new Date() } });
  const p = (await loadPatient(cp.id))!;
  await logMessage(p, 'patient', { direction: 'out', kind: 'text', language: 'te', text: WORLD.planText, class: 'plan', status: 'sent' });
  await logMessage(p, 'patient', { direction: 'in', kind: 'text', language: 'te', text: WORLD.replyText, status: 'delivered' });
  await addFlag({ kind: 'question', clinicId: a.clinicId, clinicPatientId: cp.id, text: WORLD.replyText });
  if (opts.shared) await db.sharingGrant.create({ data: { profileId: profile.id, clinicId: a.clinicId, source: 'CONSENT_BUTTON' } });
  const { invite } = await createInvite({ clinicId: a.clinicId, role: 'FRONT_DESK', phone: WORLD.inviteePhone, invitedByUserId: a.user.id });
  const flag = await db.flag.findFirstOrThrow({ where: { clinicId: a.clinicId } });
  const deskAMembership = await db.membership.findFirstOrThrow({ where: { userId: deskA.user.id } });

  const cookies = {
    ownerA: await sessionCookie(a.user.id, a.clinicId),
    ownerB: await sessionCookie(b.user.id, b.clinicId),
    deskA: await sessionCookie(deskA.user.id, a.clinicId),
    deskB: await sessionCookie(deskB.user.id, b.clinicId),
  };
  return { a, b, deskA, deskB, profile, cp, visit, flag, invite, deskAMembership, cookies };
}
export type World = Awaited<ReturnType<typeof buildWorld>>;

/** Runs the worker's inbox processor and outbox sender until both are empty (the API and the bot only queue; this is what the worker does). */
export async function flush(opts: { now?: Date; pilot?: readonly import('@rem/core').Lang[] } = {}) {
  const { runInbox } = await import('../inbox');
  const { drainOutbox } = await import('../outbox');
  const { releaseDuePlans } = await import('../planning');
  let sent = 0;
  for (let i = 0; i < 10; i++) {
    // The 10-second undo window has passed (PRODUCT_PLAN decision 9): held plans are released like the worker does.
    const released = await releaseDuePlans(new Date(Date.now() + 11_000));
    const events = (await runInbox()) + released;
    const r = await drainOutbox({ spacingMs: 0, ...opts });
    sent += r.sent;
    if (!events && !r.sent && !r.skipped && !r.failed) break;
  }
  return sent;
}

// ───────────── bot tests: patients, inbound messages, what was sent ─────────────

import { createSchedule } from '../schedule';
import { recordConsent } from '../consent';
import { handleInbound } from '../inbound';
import type { Inbound } from '../whatsapp';

export interface SeedPatient {
  clinicId: string;
  doctorId: string;
  phone: string;
  name?: string;
  lang?: Lang;
  consent?: 'given' | 'pending' | 'declined' | 'withdrawn';
  /** Entered by the clinic and not yet confirmed by the phone holder. */
  provisional?: boolean;
  /** A confirmed plan, sent, with dose events starting `startOffsetMin` minutes from now. */
  plan?: boolean | { startOffsetMin?: number };
  optIn?: boolean;
}

const RX = 'Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5 once at night for 30 days';

/** A patient of a clinic, with consent history, an optional plan and its dose events. Returns the full record the messaging code uses. */
export async function seedPatient(o: SeedPatient) {
  const contact = await ensureContact(o.phone);
  const profile = await addProfile(contact.id, o.name ?? 'Ramesh Kumar', o.lang ?? 'te', o.provisional ? { provisionalClinicId: o.clinicId } : {});
  const consent = o.consent ?? 'given';
  const cp = await db.clinicPatient.create({ data: { clinicId: o.clinicId, profileId: profile.id, messagingConsent: 'pending', ...(o.optIn ? { optInMethod: 'DOCTOR_TICK', optInAt: new Date() } : {}) } });
  const base = { profileId: profile.id, clinicId: o.clinicId, purpose: 'MESSAGING' as const, language: o.lang ?? 'te', channel: 'WHATSAPP_BUTTON' as const };
  if (consent === 'given' || consent === 'withdrawn') await recordConsent({ ...base, action: 'GIVEN' });
  if (consent === 'withdrawn') await recordConsent({ ...base, action: 'WITHDRAWN' });
  if (consent === 'declined') await recordConsent({ ...base, action: 'DECLINED' });
  if (o.plan) {
    const items = parseDictation(normalize(RX)).items;
    const visit = await db.visit.create({ data: { clinicId: o.clinicId, clinicPatientId: cp.id, doctorUserId: o.doctorId, transcriptEnc: encrypt(RX), itemsEnc: encryptItems(items), planSentAt: new Date() } });
    const start = Date.now() + ((typeof o.plan === 'object' ? o.plan.startOffsetMin : undefined) ?? 0) * 60_000;
    await createSchedule((await loadPatient(cp.id))!, visit, start);
  }
  return (await loadPatient(cp.id))!;
}

let seq = 0;
/** The patient's phone sends something. Runs the bot handler directly (the worker's inbox does the same). */
export async function say(from: string, text: string, extra: Partial<Inbound> = {}, now = new Date(), media: { audio?: Buffer } = {}) {
  await handleInbound({ from, id: `wamid.test-${Date.now()}-${seq++}`, at: now, kind: extra.payload ? 'button' : 'text', text, ...extra }, now, media);
}
export const tap = (from: string, payload: string, title = 'tap') => say(from, title, { payload });

/** Everything the system queued or sent to a phone, oldest first, decrypted. */
export async function outTo(phone: string) {
  const rows = await db.message.findMany({ where: { direction: 'out', contact: { phoneHash: lookupHash(phone) } }, orderBy: { seq: 'asc' } });
  return rows.map((m) => ({ ...m, text: m.bodyEnc ? decrypt(m.bodyEnc) : '', buttons: m.buttons as string[] | null, buttonActions: m.buttonActions as string[] | null }));
}
export const textsTo = async (phone: string) => (await outTo(phone)).map((m) => m.text);

/** A clinic with an owner. OPD hours can be set; the clinic is ACTIVE. */
export async function seedClinic(phone: string, name = 'Dr. Sharma', opdHours: object = {}) {
  const m = await addMember(phone, 'OWNER', undefined, name);
  await db.clinic.update({ where: { id: m.clinicId }, data: { name: `${name.replace(/^Dr\.?\s*/, '')} Clinic`, phone: '04023456789', opdHours } });
  return { clinicId: m.clinicId, doctor: m.user };
}

/** A silent 16 kHz mono 16-bit WAV of `seconds`: the smallest valid clip for the speech-to-text paths. */
export function silentWav(seconds = 1): Buffer {
  const data = Buffer.alloc(Math.round(seconds * 16_000) * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16_000, 24); h.writeUInt32LE(32_000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
