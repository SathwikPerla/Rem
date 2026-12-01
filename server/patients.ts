import type { Lang, PatientLang } from '@rem/core';
import { encrypt, maskPhone, normalizePhone } from './crypto';
import type { PartnerStatus } from './generated/client';
import { chosenLanguage, patientName, patientPhone } from './helpers';
import { addProfile, ensureContact, patientInclude, ProfileLimitError, type PatientRec } from './people';
import type { Ctx } from './policy';
import { repo } from './tenant';

const firstWord = (s: string) => s.trim().toLowerCase().split(/\s+/)[0] ?? '';

/** The clinic-local calendar day as a date (UTC midnight of that day), for Today's list. */
export function clinicToday(timezone: string, now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  return new Date(`${ymd}T00:00:00.000Z`);
}

/**
 * T0 identity (PRODUCT_PLAN 3.2): what everyone in the clinic may see, front desk included. No medicines, no adherence,
 * no messages. The phone is reduced to its last four digits.
 */
export function identityView(p: PatientRec, shared: boolean) {
  const phone = patientPhone(p);
  return {
    id: p.id,
    name: patientName(p),
    last4: phone.slice(-4),
    language: chosenLanguage(p),
    consent: p.messagingConsent,
    sharing: shared,
    // T0: whether a partner is named (waiting for approval counts); nothing about who.
    hasPartner: !!p.partnerContactId && ['awaiting_patient', 'awaiting_partner', 'active'].includes(p.partnerStatus),
    onToday: p.todayOn !== null,
  };
}

/** Which of these people currently share their history with the clinic. */
export async function sharingSet(ctx: Ctx, profileIds: string[]): Promise<Set<string>> {
  const grants = await repo(ctx).sharingGrant.findMany({ where: { profileId: { in: profileIds }, revokedAt: null }, select: { profileId: true } });
  return new Set(grants.map((g) => g.profileId));
}

export interface PatientInput {
  name: string;
  phone: string;
  language: PatientLang;
  companion?: { name: string; phone: string; language?: Lang };
  confirmName?: boolean;
  /** Put them on Today's list. */
  today?: boolean;
}

/** This clinic's existing patient for this phone and first name, or null (nothing is created). Used to show "Replaces: ..." before the doctor confirms. */
export async function lookupPatient(ctx: Ctx, input: Pick<PatientInput, 'name' | 'phone'>): Promise<PatientRec | null> {
  const phone = normalizePhone(input.phone);
  if (!phone) return null;
  const contact = await ensureContact(phone);
  const here = await repo(ctx).clinicPatient.findMany({ where: { profile: { contactId: contact.id } }, include: patientInclude });
  return here.find((p) => firstWord(patientName(p)) === firstWord(input.name)) ?? null;
}

type PartnerFields = {
  partnerStatus?: PartnerStatus; partnerContactId?: string | null; partnerNameEnc?: string | null; partnerLanguage?: Lang | null; partnerOptInAt?: Date | null;
  partnerPrevContactId?: string | null; partnerPrevLanguage?: PatientLang | null;
};

export type UpsertResult =
  | { ok: true; patient: PatientRec; created: boolean }
  | { ok: false; error: 'invalid_phone' | 'invalid_partner_phone' | 'too_many_profiles' | 'number_locked' }
  | { ok: false; error: 'name_mismatch'; existingName: string };

/**
 * Adds a patient to this clinic, or finds the one already here (same phone, same first name).
 *
 * Privacy (rule 4, PRODUCT_PLAN F2 and critic item 05(d)): a clinic never learns about, or attaches itself to, a person another clinic
 * already knows. The phone is looked up only among THIS clinic's patients. If none matches, the clinic gets a PROVISIONAL profile (it uses
 * no place on the phone); whether it is someone already on the phone or someone new is decided by the phone holder over WhatsApp
 * (identity.ts), never inferred from a phone or a name here. An existing Profile's name and language are never read or changed.
 */
export async function upsertPatient(ctx: Ctx, input: PatientInput): Promise<UpsertResult> {
  const phone = normalizePhone(input.phone);
  if (!phone) return { ok: false, error: 'invalid_phone' };
  const cphone = input.companion ? normalizePhone(input.companion.phone) : null;
  if (input.companion && !cphone) return { ok: false, error: 'invalid_partner_phone' };

  const r = repo(ctx);
  const contact = await ensureContact(phone);
  const here = await r.clinicPatient.findMany({ where: { profile: { contactId: contact.id } }, include: patientInclude, orderBy: { createdAt: 'asc' } });
  const known = here.find((p) => firstWord(patientName(p)) === firstWord(input.name));
  // The phone holder said this is the wrong number for this clinic and name: it stays locked (PRODUCT_PLAN 5.6).
  if (known?.numberLockedAt) return { ok: false, error: 'number_locked' };
  // Another name on a phone this clinic already has: the doctor must say it is a different person (this clinic's own data, so the name may be shown).
  if (!known && here.length && !input.confirmName) return { ok: false, error: 'name_mismatch', existingName: patientName(here[0]) };

  let profileId = known?.profileId;
  if (!profileId) {
    try {
      profileId = (await addProfile(contact.id, input.name, input.language, { provisionalClinicId: ctx.clinic.id })).id;
    } catch (e) {
      if (e instanceof ProfileLimitError) return { ok: false, error: 'too_many_profiles' };
      throw e;
    }
  }

  const partnerContact = input.companion && cphone ? await ensureContact(cphone) : null;
  // A partner added or changed by the doctor never becomes active here: the patient must approve first, then the partner opts in (partner.ts).
  // Nobody is messaged by this call. A replaced partner is remembered only so they get a neutral note when the plan is sent.
  let partner: PartnerFields = {};
  if (input.companion && partnerContact) {
    const live = ['awaiting_patient', 'awaiting_partner', 'active'].includes(known?.partnerStatus ?? 'none');
    const same = live && known?.partnerContactId === partnerContact.id;
    const replaced = !same && live && ['awaiting_partner', 'active'].includes(known!.partnerStatus) ? known!.partnerContactId : null;
    partner = same
      ? { partnerNameEnc: encrypt(input.companion.name), partnerLanguage: input.companion.language ?? null }
      : {
          partnerStatus: 'awaiting_patient', partnerContactId: partnerContact.id, partnerNameEnc: encrypt(input.companion.name), partnerLanguage: input.companion.language ?? null, partnerOptInAt: null,
          partnerPrevContactId: replaced ?? known?.partnerPrevContactId ?? null, partnerPrevLanguage: replaced ? (known!.partnerLanguage ?? known!.profile.language) : (known?.partnerPrevLanguage ?? null),
        };
  } else if (!known) partner = { partnerStatus: 'none' };
  const today = input.today ? { todayOn: clinicToday(ctx.clinic.timezone) } : {};
  const row = await r.clinicPatient.upsert({
    where: { clinicId_profileId: { clinicId: ctx.clinic.id, profileId } },
    create: { clinicId: ctx.clinic.id, profileId, ...partner, ...today },
    update: { ...partner, ...today },
  });
  const patient = (await r.clinicPatient.findFirst({ where: { id: row.id }, include: patientInclude }))!;
  return { ok: true, patient, created: !known };
}

export const maskedPhone = (p: PatientRec) => maskPhone(patientPhone(p));