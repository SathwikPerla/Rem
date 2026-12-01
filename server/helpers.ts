import { coreLang, isExtraLang, type Item, type Lang, type PatientLang } from '@rem/core';
import { pilotLanguages } from './config';
import { decrypt, encrypt } from './crypto';
import { db } from './db';
import type { Clinic, FlagKind, FlagPriority, User } from './generated/client';
import type { PatientRec } from './people';
import { sttName } from './stt';

export const firstName = (full: string): string => full.trim().split(/\s+/)[0] || full;

export const LANGS: Lang[] = ['en', 'hi', 'te', 'ta', 'kn'];
export const isLang = (x: unknown): x is Lang => typeof x === 'string' && (LANGS as string[]).includes(x);
/** A language the pilot has reviewed text and approved templates for (PILOT_LANGUAGES). Only these may be chosen by a doctor or a patient. */
export const isPilotLang = (x: unknown): x is Lang => isLang(x) && pilotLanguages().includes(x);
/**
 * The language bot text is actually sent in. Normally the person's own; a person whose language is outside the pilot (an old record) gets English,
 * because the other languages have no reviewed text yet and an unreviewed consent or safety message must never reach a patient. English is the stated fallback.
 */
export const effectiveLang = (l: PatientLang): Lang => {
  const pilot = pilotLanguages();
  const own = coreLang(l);
  return pilot.includes(own) ? own : pilot.includes('en') ? 'en' : (pilot[0] ?? 'en');
};

/** The reminder cadence (PRODUCT_PLAN 5.3), in minutes after the slot time T. */
export const REPEAT_MIN = 30;
export const PARTNER_MIN = 45;
export const MISSED_MIN = 120;
/** A reminder that could not go out on time is still sent up to T+60 (showing the original time); after that it is undelivered. */
export const LATE_MIN = 60;
/** A "Taken" reply counts as late up to this long after T, and only before the next dose of the same medicine. */
export const LATE_TAKEN_HOURS = 12;
/** REMINDER_SPEED makes live tests fast: 60 → a repeat 30 s after the first reminder, missed after 2 min. */
export const minutes = (m: number, speed: number) => (m * 60_000) / speed;

/** Empty after erasure (the name is blanked, see retention.ts). */
export const patientName = (p: PatientRec): string => (p.profile.nameEnc ? decrypt(p.profile.nameEnc) : '');
export const patientPhone = (p: PatientRec): string => (p.profile.contact.phoneEnc ? decrypt(p.profile.contact.phoneEnc) : '');
export const patientLanguage = (p: PatientRec): Lang => effectiveLang(p.profile.language);
/** What the doctor chose, for the app's screens. Message text uses patientLanguage: nothing is sent automatically in an extra language (outbox.ts). */
export const chosenLanguage = (p: PatientRec): PatientLang => (isExtraLang(p.profile.language) ? p.profile.language : patientLanguage(p));
export const partnerPhone = (p: PatientRec): string | null => (p.partnerContact?.phoneEnc ? decrypt(p.partnerContact.phoneEnc) : null);
export const partnerName = (p: PatientRec): string | null => (p.partnerNameEnc ? decrypt(p.partnerNameEnc) : null);
/** The partner follows the patient's language unless one was set. */
export const partnerLanguage = (p: PatientRec): Lang => effectiveLang(p.partnerLanguage ?? p.profile.language);
export const hasActivePartner = (p: PatientRec): boolean => p.partnerStatus === 'active' && !!p.partnerContact && !!p.partnerNameEnc;

export function patientView(p: PatientRec) {
  const name = partnerName(p);
  return {
    id: p.id,
    name: patientName(p),
    phone: patientPhone(p),
    language: chosenLanguage(p),
    consent: p.messagingConsent,
    companion: hasActivePartner(p) && name ? { name, phone: partnerPhone(p), language: partnerLanguage(p) } : null,
  };
}

export function doctorView(u: User, clinic: Clinic) {
  return {
    id: u.id,
    name: u.name,
    clinic: clinic.name,
    languageProfile: u.languageProfile,
    personalDictionary: u.personalDictionary as { heard: string; correct: string }[],
    /** Which speech-to-text the dictation screen uses (never the key). */
    speech: sttName(),
  };
}

/** Visit items are stored encrypted (they name the patient's medicines). */
export const encryptItems = (items: Item[]): string => encrypt(JSON.stringify(items));
export function visitItems(v: { itemsEnc: string }): Item[] {
  const parsed: unknown = JSON.parse(decrypt(v.itemsEnc));
  return Array.isArray(parsed) ? (parsed as Item[]) : [];
}

const FLAG_PRIORITY: Record<FlagKind, FlagPriority> = {
  emergency: 'P0', self_harm: 'P0',
  question: 'P1', directed: 'P1', voice: 'P1', pause_due: 'P1',
  missed: 'P2', streak: 'P2',
  delivery: 'P3', wrong_number: 'P3', declined: 'P3', opt_out: 'P3', data_request: 'P3', no_response: 'P3',
};

/** What the doctor app understands today. P3 replaces this with the full inbox. */
export const legacyFlagKind = (k: FlagKind): 'missed' | 'question' | 'emergency' =>
  k === 'emergency' || k === 'self_harm' ? 'emergency' : k === 'missed' || k === 'streak' ? 'missed' : 'question';

/**
 * Flags can quote what a patient wrote (symptoms), so the text is stored encrypted. A P0 starts its escalation ladder (escalation.ts):
 * the first alert is due at once.
 */
export async function addFlag(f: { kind: FlagKind; clinicId: string; clinicPatientId?: string | null; text: string; priority?: FlagPriority; incidentKey?: string; messageId?: string }) {
  const priority = f.priority ?? FLAG_PRIORITY[f.kind];
  // The same inbound message raises each flag once, so a retried event (after a crash or a transient failure) never doubles it.
  if (f.messageId) {
    const done = await db.flag.findFirst({ where: { messageId: f.messageId, kind: f.kind, clinicId: f.clinicId, clinicPatientId: f.clinicPatientId ?? null } });
    if (done) return done;
  }
  return db.flag.create({
    data: { kind: f.kind, priority, clinicId: f.clinicId, clinicPatientId: f.clinicPatientId ?? null, textEnc: encrypt(f.text), messageId: f.messageId, incidentKey: f.incidentKey, nextEscalationAt: priority === 'P0' ? new Date() : null },
  });
}

/**
 * One flag per incident: while an unresolved flag with this key exists (and is younger than `windowMs`), the new text replaces its text
 * instead of raising another. Used for an outage, a run of failed deliveries, a missed-dose streak and an unreachable phone.
 */
export async function raiseIncident(key: string, f: Parameters<typeof addFlag>[0], windowMs: number, merge?: (previous: string) => string) {
  const open = await db.flag.findFirst({ where: { clinicId: f.clinicId, incidentKey: key, resolvedAt: null, createdAt: { gte: new Date(Date.now() - windowMs) } } });
  if (!open) return addFlag({ ...f, incidentKey: key });
  if (merge) await db.flag.update({ where: { id: open.id }, data: { textEnc: encrypt(merge(open.textEnc ? decrypt(open.textEnc) : '')) } });
  return open;
}

export const flagText = (f: { textEnc: string | null }): string => {
  if (!f.textEnc) return '';
  try {
    return decrypt(f.textEnc);
  } catch {
    return f.textEnc;
  }
};

export { encrypt, decrypt };
