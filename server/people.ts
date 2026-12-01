import type { PatientLang } from '@rem/core';
import { encrypt, lookupHash } from './crypto';
import { db } from './db';
import type { Prisma } from './generated/client';

/** A shared family phone can hold up to 3 confirmed people (PRODUCT_PLAN decision 3). The database enforces it too (trigger). */
export const MAX_PROFILES_PER_CONTACT = 3;

export class ProfileLimitError extends Error {
  constructor() {
    super(`A phone can hold at most ${MAX_PROFILES_PER_CONTACT} profiles`);
  }
}

/** The patient as one clinic knows them, with everything the messaging code needs. */
export const patientInclude = { profile: { include: { contact: true } }, partnerContact: true, clinic: true } satisfies Prisma.ClinicPatientInclude;
export type PatientRec = Prisma.ClinicPatientGetPayload<{ include: typeof patientInclude }>;

export const loadPatient = (id: string) => db.clinicPatient.findUnique({ where: { id }, include: patientInclude });

/** Finds or creates the Contact for a 10-digit phone number. */
export const ensureContact = (phone: string) =>
  db.contact.upsert({ where: { phoneHash: lookupHash(phone) }, create: { phoneHash: lookupHash(phone), phoneEnc: encrypt(phone) }, update: {} });

/**
 * The only way a Profile is created: locks the contact, so two requests cannot both take the last slot.
 * Without options the person is CONFIRMED (at most 3 per phone). A clinic adding a patient passes its id and gets a PROVISIONAL profile:
 * no place on the phone is used until the phone holder confirms who it is (see identity.ts), and a clinic holds at most 3 per phone.
 */
export async function addProfile(contactId: string, name: string, language: PatientLang, opts: { provisionalClinicId?: string } = {}) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Contact" WHERE "id" = ${contactId} FOR UPDATE`;
    const provisional = opts.provisionalClinicId;
    const taken = await tx.profile.count({ where: provisional ? { contactId, status: 'PROVISIONAL', provisionalClinicId: provisional } : { contactId, status: 'CONFIRMED' } });
    if (taken >= MAX_PROFILES_PER_CONTACT) throw new ProfileLimitError();
    return tx.profile.create({ data: { contactId, nameEnc: encrypt(name), language, ...(provisional ? { status: 'PROVISIONAL', provisionalClinicId: provisional } : {}) } });
  });
}
