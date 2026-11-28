import { randomInt } from 'node:crypto';
import { audit } from './audit';
import { env } from './config';
import { db } from './db';
import { sendConsentRequest } from './plan';
import type { PatientRec } from './people';
import { loadPatient } from './people';
import type { Ctx } from './policy';

/**
 * Entry points (PRODUCT_PLAN 5.2, decision 6): a recorded opt-in before the first message, either the patient scanning the per-visit
 * QR ("Scan to connect", which opens WhatsApp with `JOIN <code>`) or the doctor ticking "Patient agreed to get WhatsApp messages".
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
export const CODE_LENGTH = 8;
export const CODE_TTL_MS = 6 * 60 * 60 * 1000;

const newCode = () => Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** A single-use code for this patient (earlier unused ones stop working). Returns the code and the link the QR should open. */
export async function createConnectCode(ctx: Ctx, p: PatientRec) {
  await db.connectCode.deleteMany({ where: { clinicPatientId: p.id, usedAt: null } });
  const code = newCode();
  await db.connectCode.create({ data: { clinicId: p.clinicId, clinicPatientId: p.id, code, createdByUserId: ctx.user.id, expiresAt: new Date(Date.now() + CODE_TTL_MS) } });
  const link = env.WHATSAPP_DISPLAY_NUMBER ? `https://wa.me/${env.WHATSAPP_DISPLAY_NUMBER}?text=${encodeURIComponent(`JOIN ${code}`)}` : null;
  return { code, link, expiresInMinutes: CODE_TTL_MS / 60_000 };
}

export type Redeemed = { ok: true; patient: PatientRec } | { ok: false; reason: 'invalid' | 'other_number' };

/** The phone that sent `JOIN <code>`. It must be the number the clinic entered: that is what proves the number is the patient's. */
export async function redeemConnectCode(code: string, contactId: string): Promise<Redeemed> {
  const row = await db.connectCode.findUnique({ where: { code: code.toUpperCase() } });
  if (!row || row.usedAt || row.expiresAt < new Date()) return { ok: false, reason: 'invalid' };
  const patient = await loadPatient(row.clinicPatientId);
  if (!patient || patient.numberLockedAt || patient.profile.erasedAt) return { ok: false, reason: 'invalid' };
  if (patient.profile.contactId !== contactId) return { ok: false, reason: 'other_number' };
  // Single use: only the first redeemer wins.
  const won = await db.connectCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (!won.count) return { ok: false, reason: 'invalid' };
  await db.clinicPatient.update({ where: { id: patient.id }, data: { optInMethod: 'QR_JOIN', optInAt: new Date() } });
  return { ok: true, patient: (await loadPatient(patient.id))! };
}

/**
 * The doctor attests that the patient agreed to get WhatsApp messages. It is recorded as an opt-in (who, when), not as the patient's consent:
 * the patient's own tap on "I agree" is still the consent. If a plan is already waiting, the consent request goes out now.
 */
export async function recordDoctorOptIn(ctx: Ctx, p: PatientRec) {
  await db.clinicPatient.update({ where: { id: p.id }, data: { optInMethod: 'DOCTOR_TICK', optInAt: new Date(), optInByUserId: ctx.user.id } });
  await audit({ actorType: 'USER', actorId: ctx.user.id, clinicId: ctx.clinic.id, action: 'optin.record', targetType: 'ClinicPatient', targetId: p.id, metadata: { method: 'DOCTOR_TICK' } });
  const held = await db.visit.count({ where: { clinicPatientId: p.id, planSentAt: null, status: 'active' } });
  if (p.messagingConsent === 'pending' && held > 0 && !p.consentRequestedAt) await sendConsentRequest((await loadPatient(p.id))!, ctx.user);
  return { consentRequested: p.messagingConsent === 'pending' && held > 0 && !p.consentRequestedAt };
}

export const hasOptIn = (p: Pick<PatientRec, 'optInAt'>) => p.optInAt !== null;
