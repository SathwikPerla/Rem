import { normalize, parseDictation } from '@rem/core';
import { loadPatient } from './people';
import { createSchedule } from './schedule';
import { everGaveMessagingConsent, grantSharing, recordConsent } from './consent';
import { encrypt, lookupHash } from './crypto';
import { db } from './db';
import { encryptItems } from './helpers';
import { addProfile, ensureContact } from './people';

/** Synthetic data only: every name, phone number and email below is made up. Nothing here is ever sent to WhatsApp. */
export const DEMO = {
  ownerPhone: '9000000001',
  frontDeskPhone: '9000000002',
  adminEmail: 'admin@rem.example.com',
  patients: [
    { name: 'Demo Patient One', phone: '9000000101', language: 'te' as const, consent: true, partner: { name: 'Demo Partner', phone: '9000000102', language: 'hi' as const }, rx: 'Metformin 500 milligram, 1 tablet after breakfast and 1 after dinner, for 3 months. Amlodipine 5 once at night for 30 days' },
    { name: 'Demo Patient Two', phone: '9000000103', language: 'hi' as const, consent: false, partner: null, rx: 'Amlodipine 5 once at night for 30 days' },
  ],
};

const OPD_HOURS = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map((d) => [d, [{ open: '09:00', close: '13:00' }, { open: '17:00', close: '20:00' }]]));

/** Creates the demo clinic, an owner, a front-desk user, a super admin and two patients. Safe to run again: it never duplicates. */
export async function seedDemo() {
  await db.adminUser.upsert({ where: { email: DEMO.adminEmail }, create: { email: DEMO.adminEmail, name: 'Demo Admin', role: 'SUPER_ADMIN' }, update: {} });

  let owner = await db.user.findUnique({ where: { phoneHash: lookupHash(DEMO.ownerPhone) }, include: { memberships: true } });
  const clinicId =
    owner?.memberships[0]?.clinicId ??
    (
      await db.clinic.create({
        data: { name: 'Demo Clinic', displayName: 'Demo Clinic', phone: '9000000100', city: 'Hyderabad', languages: ['en', 'hi', 'te'], opdHours: OPD_HOURS, status: 'ACTIVE' },
      })
    ).id;
  owner ??= await db.user.create({ data: { name: 'Dr. Demo Owner', phoneHash: lookupHash(DEMO.ownerPhone), phoneEnc: encrypt(DEMO.ownerPhone) }, include: { memberships: true } });
  await db.membership.upsert({ where: { userId_clinicId: { userId: owner.id, clinicId } }, create: { userId: owner.id, clinicId, role: 'OWNER' }, update: {} });

  const desk = await db.user.upsert({
    where: { phoneHash: lookupHash(DEMO.frontDeskPhone) },
    create: { name: 'Demo Front Desk', phoneHash: lookupHash(DEMO.frontDeskPhone), phoneEnc: encrypt(DEMO.frontDeskPhone) },
    update: {},
  });
  await db.membership.upsert({ where: { userId_clinicId: { userId: desk.id, clinicId } }, create: { userId: desk.id, clinicId, role: 'FRONT_DESK' }, update: {} });

  for (const sp of DEMO.patients) {
    const contact = await ensureContact(sp.phone);
    const profile = (await db.profile.findFirst({ where: { contactId: contact.id } })) ?? (await addProfile(contact.id, sp.name, sp.language));
    const partnerContact = sp.partner ? await ensureContact(sp.partner.phone) : null;
    const cp = await db.clinicPatient.upsert({
      where: { clinicId_profileId: { clinicId, profileId: profile.id } },
      create: {
        clinicId, profileId: profile.id, optInMethod: 'DOCTOR_TICK', optInAt: new Date(),
        ...(sp.partner && partnerContact ? { partnerStatus: 'active' as const, partnerContactId: partnerContact.id, partnerNameEnc: encrypt(sp.partner.name), partnerLanguage: sp.partner.language } : {}),
      },
      update: {},
    });
    if (await db.visit.findFirst({ where: { clinicPatientId: cp.id }, select: { id: true } })) continue; // already seeded
    const items = parseDictation(normalize(sp.rx)).items;
    const visit = await db.visit.create({
      data: { clinicId, clinicPatientId: cp.id, doctorUserId: owner.id, transcriptEnc: encrypt(sp.rx), itemsEnc: encryptItems(items), planSentAt: sp.consent ? new Date() : null },
    });
    if (!sp.consent) continue; // plan held until the patient agrees
    if (!(await everGaveMessagingConsent(profile.id, clinicId))) {
      await recordConsent({ profileId: profile.id, clinicId, purpose: 'MESSAGING', action: 'GIVEN', language: sp.language, channel: 'DOCTOR_TICK' });
    }
    await grantSharing(profile.id, clinicId, 'CONSENT_BUTTON', sp.language, 'WHATSAPP_BUTTON');
    await createSchedule((await loadPatient(cp.id))!, visit);
  }
  return { clinicId, ownerId: owner.id };
}
