import { audit } from './audit';
import { append } from './consent';
import { db } from './db';
import type { ConsentPurpose } from './generated/client';
import { patientInclude, type PatientRec } from './people';

/**
 * Who is who (PRODUCT_PLAN decision 3; the P1b review ruling). A Profile is the person: global, owning the name and the language, at most
 * 3 CONFIRMED per phone. A clinic that adds a patient creates a PROVISIONAL profile, which uses no place and is never matched by name.
 * Only the phone holder, over WhatsApp, says whether it is an existing person or someone new; the clinic is never told which.
 */

/** The people on this phone the holder has already confirmed. */
export const confirmedOn = (contactId: string) => db.profile.findMany({ where: { contactId, status: 'CONFIRMED', erasedAt: null }, orderBy: { createdAt: 'asc' } });

/** Holder said "someone new" (or nobody else is on the phone): the provisional profile becomes a confirmed person. Fails if the phone already has 3. */
export async function confirmProfile(profileId: string): Promise<'ok' | 'full'> {
  try {
    await db.profile.update({ where: { id: profileId }, data: { status: 'CONFIRMED', provisionalClinicId: null } });
    return 'ok';
  } catch (e) {
    if (e instanceof Error && /at most 3 profiles/.test(e.message)) return 'full';
    throw e;
  }
}

const PURPOSES: ConsentPurpose[] = ['MESSAGING', 'SHARING', 'PARTNER_ROLE'];

/**
 * Holder said the provisional person is someone already on the phone. In one transaction: the clinic's record is repointed to that
 * person (or merged into the clinic's existing record for them), the provisional profile is marked MERGED, and each consent decision
 * already recorded for the provisional profile at this clinic is appended again on the person. Nothing old is edited or deleted.
 * The person's own name and language are kept; the clinic's entered ones were only used for the first message.
 */
export async function mergeProvisional(clinicPatientId: string, targetProfileId: string): Promise<PatientRec | null> {
  const merged = await db.$transaction(async (tx) => {
    const cp = await tx.clinicPatient.findUnique({ where: { id: clinicPatientId }, include: { profile: true } });
    const target = await tx.profile.findUnique({ where: { id: targetProfileId } });
    if (!cp || !target || cp.profile.status !== 'PROVISIONAL' || target.status !== 'CONFIRMED' || target.contactId !== cp.profile.contactId || target.id === cp.profileId) return null;
    const provisionalId = cp.profileId;

    // Decisions already made at this clinic for the provisional profile, newest per purpose.
    const records = [];
    for (const purpose of PURPOSES) {
      const r = await tx.consentRecord.findFirst({ where: { profileId: provisionalId, clinicId: cp.clinicId, purpose }, orderBy: [{ at: 'desc' }, { id: 'desc' }] });
      if (r) records.push(r);
    }

    const existing = await tx.clinicPatient.findUnique({ where: { clinicId_profileId: { clinicId: cp.clinicId, profileId: targetProfileId } } });
    let keepId = cp.id;
    if (existing) {
      // The clinic already has this person: everything the provisional record collected moves onto it.
      for (const model of ['visit', 'doseEvent', 'flag', 'message', 'reminderGroup', 'connectCode'] as const) {
        await (tx[model] as unknown as { updateMany: (a: object) => Promise<unknown> }).updateMany({ where: { clinicPatientId: cp.id }, data: { clinicPatientId: existing.id } });
      }
      await tx.clinicPatient.update({
        where: { id: existing.id },
        data: {
          optInMethod: existing.optInMethod ?? cp.optInMethod, optInAt: existing.optInAt ?? cp.optInAt, optInByUserId: existing.optInByUserId ?? cp.optInByUserId,
          todayOn: existing.todayOn ?? cp.todayOn, consentRequestedAt: existing.consentRequestedAt ?? cp.consentRequestedAt,
          ...(existing.partnerStatus === 'none' && cp.partnerStatus !== 'none' ? { partnerStatus: cp.partnerStatus, partnerContactId: cp.partnerContactId, partnerNameEnc: cp.partnerNameEnc, partnerLanguage: cp.partnerLanguage } : {}),
        },
      });
      await tx.clinicPatient.delete({ where: { id: cp.id } });
      keepId = existing.id;
    } else {
      await tx.clinicPatient.update({ where: { id: cp.id }, data: { profileId: targetProfileId } });
    }
    await tx.profile.update({ where: { id: provisionalId }, data: { status: 'MERGED', mergedIntoId: targetProfileId, provisionalClinicId: null } });
    for (const r of records) {
      await append(tx, { profileId: targetProfileId, clinicId: cp.clinicId, purpose: r.purpose, action: r.action, language: r.language, channel: r.channel, waMessageId: r.waMessageId ?? undefined, contactId: r.contactId ?? undefined });
    }
    return keepId;
  });
  if (!merged) return null;
  const rec = await db.clinicPatient.findUnique({ where: { id: merged }, include: patientInclude });
  if (rec) await audit({ actorType: 'CONTACT', actorId: rec.profile.contactId, clinicId: rec.clinicId, action: 'identity.merge', targetType: 'ClinicPatient', targetId: rec.id, metadata: { into: targetProfileId } });
  return rec;
}
