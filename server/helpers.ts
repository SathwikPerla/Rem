import type { Lang, Item } from '../src/types';
import { decrypt, encrypt, lookupHash, normalizePhone, waNumber } from './crypto';
import { db } from './db';
import type { Doctor, Patient } from './generated/client';

export const LANGS: Lang[] = ['en', 'hi', 'te', 'ta', 'kn'];
export const isLang = (x: unknown): x is Lang => typeof x === 'string' && (LANGS as string[]).includes(x);

export const REPEAT_MIN = 15;
export const MISSED_MIN = 120;
/** REMINDER_SPEED makes live tests fast: 60 → repeat every 15 s, missed after 2 min. */
export const minutes = (m: number, speed: number) => (m * 60_000) / speed;

export function patientPhone(p: Patient): string {
  return decrypt(p.phoneEnc);
}
export function partnerPhone(p: Patient): string | null {
  return p.companionPhoneEnc ? decrypt(p.companionPhoneEnc) : null;
}
export const partnerLanguage = (p: Patient): Lang => (isLang(p.companionLanguage) ? p.companionLanguage : (p.language as Lang));

export function patientView(p: Patient) {
  return {
    id: p.id,
    name: p.name,
    phone: patientPhone(p),
    language: p.language as Lang,
    consent: p.consent,
    companion: p.companionOn && p.companionName ? { name: p.companionName, phone: partnerPhone(p), language: partnerLanguage(p) } : null,
  };
}

export async function findPatientByPhone(raw: string): Promise<Patient | null> {
  const phone = normalizePhone(raw);
  return phone ? db.patient.findUnique({ where: { phoneHash: lookupHash(phone) } }) : null;
}

export function doctorView(d: Doctor) {
  return {
    id: d.id,
    name: d.name,
    clinic: d.clinic,
    languageProfile: d.languageProfile,
    personalDictionary: d.personalDictionary as { heard: string; correct: string }[],
  };
}

export const itemsOf = (json: unknown): Item[] => (Array.isArray(json) ? (json as Item[]) : []);

export async function addFlag(f: { kind: 'missed' | 'question' | 'emergency'; patientId: string; doctorId?: string | null; text: string }) {
  const doctorId = f.doctorId ?? (await db.visit.findFirst({ where: { patientId: f.patientId }, orderBy: { date: 'desc' }, select: { doctorId: true } }))?.doctorId ?? null;
  // Flags can quote what a patient wrote (symptoms), so the text is stored encrypted.
  await db.flag.create({ data: { kind: f.kind, patientId: f.patientId, doctorId, text: encrypt(f.text) } });
}

export { encrypt, decrypt, waNumber };

export const flagText = (f: { text: string }): string => {
  try {
    return decrypt(f.text);
  } catch {
    return f.text;
  }
};
