import type { Inbound } from '../whatsapp';
import type { Lang } from '@rem/core';
import { lookupHash, normalizePhone } from '../crypto';
import { db } from '../db';
import type { Contact, MsgClass, Side } from '../generated/client';
import { partnerLanguage, patientName, patientLanguage } from '../helpers';
import { enqueue, type Attachment, type Button } from '../outbox';
import { patientInclude, type PatientRec } from '../people';

/**
 * Who is writing. A phone (Contact) can hold up to 3 confirmed people, and each person can be a patient of several clinics, so a sender
 * is a list of clinic records, never "the newest one". Partners are looked up separately (a partner is not a patient).
 */
export interface Sender {
  contact: Contact;
  /** Patient-side records on this phone: not archived, not erased, not merged away. */
  people: PatientRec[];
  /** Records where this phone is the accountability partner. */
  partnerOf: PatientRec[];
}

export const isKnown = (s: Sender) => s.people.length > 0 || s.partnerOf.length > 0;

export async function findContact(from: string): Promise<{ phone: string; contact: Contact | null } | null> {
  const phone = normalizePhone(from);
  if (!phone) return null;
  const contact = await db.contact.findUnique({ where: { phoneHash: lookupHash(phone) } });
  return { phone, contact: contact && !contact.erasedAt ? contact : null };
}

export async function loadSender(contact: Contact): Promise<Sender> {
  const people = await db.clinicPatient.findMany({
    where: { profile: { contactId: contact.id, erasedAt: null, status: { in: ['CONFIRMED', 'PROVISIONAL'] } }, archivedAt: null, deceasedAt: null },
    include: patientInclude, orderBy: { createdAt: 'asc' },
  });
  const partnerOf = await db.clinicPatient.findMany({ where: { partnerContactId: contact.id, partnerStatus: { in: ['awaiting_partner', 'active'] }, archivedAt: null, deceasedAt: null }, include: patientInclude, orderBy: { createdAt: 'asc' } });
  return { contact, people, partnerOf };
}

/** The distinct people (profiles) on the phone, confirmed ones first. */
export function personsOf(s: Sender): { profileId: string; name: string; language: Lang; confirmed: boolean; records: PatientRec[] }[] {
  const by = new Map<string, PatientRec[]>();
  for (const r of s.people) by.set(r.profileId, [...(by.get(r.profileId) ?? []), r]);
  return [...by.entries()]
    .map(([profileId, records]) => ({ profileId, name: patientName(records[0]), language: patientLanguage(records[0]), confirmed: records[0].profile.status === 'CONFIRMED', records }))
    .sort((a, b) => Number(b.confirmed) - Number(a.confirmed));
}

/** The language replies to this phone go out in (rule 5): the person's own setting, the partner's for a partner. */
export function senderLanguage(s: Sender): Lang {
  const first = personsOf(s)[0];
  if (first) return first.language;
  return s.partnerOf[0] ? partnerLanguage(s.partnerOf[0]) : 'en';
}

export const clinicLabel = (p: PatientRec): string => p.clinic.displayName || p.clinic.name || 'the clinic';

/** The doctor a patient knows at a clinic: the one who wrote the latest plan, else the clinic's owner. */
export async function doctorNameFor(p: Pick<PatientRec, 'id' | 'clinicId'>): Promise<string> {
  const v = await db.visit.findFirst({ where: { clinicPatientId: p.id }, orderBy: { date: 'desc' }, include: { doctor: true } });
  if (v) return v.doctor.name;
  const owner = await db.membership.findFirst({ where: { clinicId: p.clinicId, role: 'OWNER', status: 'ACTIVE' }, include: { user: true }, orderBy: { createdAt: 'asc' } });
  return owner?.user.name ?? 'the doctor';
}

export interface SayOptions {
  cp?: PatientRec | null;
  side?: Side;
  lang?: Lang;
  buttons?: Button[];
  attachment?: Attachment;
  cls?: MsgClass;
}
export type Say = (text: string, o?: SayOptions) => Promise<void>;

/**
 * Replies to one inbound message. Each reply gets an idempotency key made from the message id, so if the event is processed twice
 * (a crash and replay) the person still gets each reply once.
 */
export function replier(m: Pick<Inbound, 'id'>, s: Sender | { contact: Contact }, fallbackLang: Lang): Say {
  let n = 0;
  return async (text, o = {}) => {
    await enqueue({
      to: { contactId: s.contact.id }, clinicId: o.cp?.clinicId ?? null, clinicPatientId: o.cp?.id ?? null, side: o.side ?? 'patient', language: o.lang ?? fallbackLang,
      class: o.cls ?? 'reply', text, buttons: o.buttons, attachment: o.attachment, idempotencyKey: `r:${m.id}:${n++}`,
    });
  };
}

/** Which of the five languages a message is written in, judged by script, or null for Latin (English or romanized: ambiguous). */
export function scriptLanguage(text: string): Lang | null {
  if (/[ऀ-ॿ]/.test(text)) return 'hi';
  if (/[ఀ-౿]/.test(text)) return 'te';
  if (/[஀-௿]/.test(text)) return 'ta';
  if (/[ಀ-೿]/.test(text)) return 'kn';
  return null;
}
