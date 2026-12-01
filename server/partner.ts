import { coreLang } from '@rem/core';
import { bareDoctorName, fill, type Lang } from '@rem/core';
import { R } from './bot/lifecycleStrings';
import { B } from './bot/strings';
import { doctorNameFor } from './bot/sender';
import { recordConsent } from './consent';
import { db } from './db';
import { addFlag, firstName, partnerLanguage, partnerName, partnerPhone, patientLanguage, patientName } from './helpers';
import { enqueue, sendTo, windowOpen } from './outbox';
import { loadPatient, type PatientRec } from './people';
import { render } from './templates';

/**
 * The accountability partner (PRODUCT_PLAN 6, F7). Nobody is messaged without agreeing:
 *   awaiting_patient  the doctor added a partner. Nothing is sent to anybody yet.
 *   awaiting_partner  the patient allowed it (asked right after their "I agree"). The partner gets `partner_invite` in their own language.
 *   active            the partner agreed. Only now does a partner check ever go out (scheduler.ts).
 *   stopped / none    the partner said No or STOP, the patient said Don't allow or removed them, or the doctor ended it. No more messages.
 * Approval is needed whenever a partner is added or changed. A partner sees only the medicine name and time of the slot they are asked about,
 * and only for the clinic that added them (a group belongs to one clinic). The partner emergency alert is V1 and is not built.
 */

const CLEARED = { partnerContactId: null, partnerNameEnc: null, partnerLanguage: null, partnerOptInAt: null } as const;

/** Round-trips of approval for this person at this clinic, so a partner who is added again after a "No" can be asked again. */
const askRound = (p: PatientRec) => db.consentRecord.count({ where: { profileId: p.profileId, clinicId: p.clinicId, purpose: 'PARTNER_ROLE' } });

/** Stops any partner message still waiting to go out and any partner check still to come. */
export async function cancelPartnerTraffic(clinicPatientId: string) {
  await db.message.updateMany({ where: { clinicPatientId, side: 'partner', direction: 'out', status: 'queued' }, data: { status: 'skipped', error: 'partner_ended' } });
  await db.reminderGroup.updateMany({ where: { clinicPatientId, status: 'pending' }, data: { partnerNextAt: null } });
}

/** A courtesy message to the patient, sent only while their window is open (there is no approved template for it, and no flag if it cannot go). */
async function tellPatient(p: PatientRec, text: string, key: string) {
  if (!windowOpen(p.profile.contact)) return;
  await sendTo(p, 'patient', { class: 'reply', text, idempotencyKey: key });
}

/**
 * Called after a plan has been sent to the patient and their window is open. If the doctor changed the partner, the old partner gets a neutral
 * note; if a new partner is waiting for the patient's approval, the patient is asked (once per round).
 */
export async function afterPlanSent(p: PatientRec): Promise<void> {
  const fresh = (await loadPatient(p.id))!;
  await flushPartnerChange(fresh);
  if (fresh.partnerStatus !== 'awaiting_patient' || !fresh.partnerContactId || !fresh.partnerNameEnc) return;
  if (!windowOpen(fresh.profile.contact)) return; // asked when the patient next opens the window ("View plan")
  const lang = patientLanguage(fresh);
  const phone = partnerPhone(fresh) ?? '';
  await sendTo(fresh, 'patient', {
    class: 'reply', language: lang,
    text: fill(R[lang].partnerAsk, { doctor: await doctorNameFor(fresh), partner: partnerName(fresh)!, last4: phone.slice(-4) }),
    buttons: [{ id: `pa:${fresh.id}:yes`, title: R[lang].partnerAllow }, { id: `pa:${fresh.id}:no`, title: R[lang].partnerDeny }],
    idempotencyKey: `pa:${fresh.id}:${fresh.partnerContactId}:${await askRound(fresh)}`,
  });
}

/** The doctor replaced the partner: the old one gets the same neutral note as when a patient removes a helper. */
async function flushPartnerChange(p: PatientRec) {
  if (!p.partnerPrevContactId) return;
  const lang: Lang = p.partnerPrevLanguage ? coreLang(p.partnerPrevLanguage) : patientLanguage(p);
  await enqueue({
    to: { contactId: p.partnerPrevContactId }, clinicId: p.clinicId, clinicPatientId: p.id, side: 'partner', language: lang, class: 'reply',
    text: fill(B[lang].partnerRemoved, { patient: firstName(patientName(p)) }), idempotencyKey: `partner-changed:${p.id}:${p.partnerPrevContactId}`,
  });
  await db.clinicPatient.update({ where: { id: p.id }, data: { partnerPrevContactId: null, partnerPrevLanguage: null } });
}

/** The patient's answer to "Dr X suggested Lakshmi as your helper". Returns the reply to show them. */
export async function patientDecides(p: PatientRec, allow: boolean, messageId: string): Promise<string | null> {
  if (p.partnerStatus !== 'awaiting_patient' || !p.partnerContactId) return null; // a stale tap changes nothing
  const lang = patientLanguage(p);
  const partner = partnerName(p) ?? '';
  const won = await db.clinicPatient.updateMany({ where: { id: p.id, partnerStatus: 'awaiting_patient' }, data: allow ? { partnerStatus: 'awaiting_partner' } : { partnerStatus: 'none', ...CLEARED } });
  if (!won.count) return null;
  await recordConsent({ profileId: p.profileId, clinicId: p.clinicId, purpose: 'PARTNER_ROLE', action: allow ? 'GIVEN' : 'DECLINED', language: lang, channel: 'WHATSAPP_BUTTON', waMessageId: messageId });
  if (!allow) {
    await addFlag({ kind: 'declined', clinicId: p.clinicId, clinicPatientId: p.id, text: `${patientName(p)} did not allow ${partner} as their helper. Nobody was messaged.` });
    return fill(R[lang].partnerNotAllowed, { partner });
  }
  const pl = partnerLanguage(p);
  const r = render('partner_invite', pl, { name: firstName(patientName(p)), doctor: bareDoctorName(await doctorNameFor(p)) });
  await sendTo(p, 'partner', {
    class: 'info', language: pl, text: r.text, template: { name: 'partner_invite', params: r.params },
    buttons: [{ id: `partner:${p.id}:yes`, title: r.buttons[0] }, { id: `partner:${p.id}:no`, title: r.buttons[1] }], idempotencyKey: `partner_invite:${p.id}:${p.partnerContactId}:${await askRound(p)}`,
  });
  return fill(R[lang].partnerAsked, { partner });
}

/** The partner's answer to `partner_invite`. Only an "I agree" makes them active. */
export async function partnerDecides(p: PatientRec, agree: boolean, messageId: string, contactId: string): Promise<'agreed' | 'declined' | 'stale'> {
  if (p.partnerStatus !== 'awaiting_partner' || p.partnerContactId !== contactId) return 'stale';
  const pl = partnerLanguage(p);
  const won = await db.clinicPatient.updateMany({ where: { id: p.id, partnerStatus: 'awaiting_partner' }, data: agree ? { partnerStatus: 'active', partnerOptInAt: new Date() } : { partnerStatus: 'stopped' } });
  if (!won.count) return 'stale';
  await recordConsent({ profileId: p.profileId, clinicId: p.clinicId, purpose: 'PARTNER_ROLE', action: agree ? 'GIVEN' : 'DECLINED', language: pl, channel: 'WHATSAPP_BUTTON', waMessageId: messageId, contactId });
  const lang = patientLanguage(p);
  const partner = partnerName(p) ?? '';
  if (agree) await tellPatient(p, fill(R[lang].partnerAgreed, { partner }), `partner-agreed:${p.id}:${messageId}`);
  else {
    await addFlag({ kind: 'declined', clinicId: p.clinicId, clinicPatientId: p.id, text: `${partner}, the helper added for ${patientName(p)}, did not agree. Nobody else was messaged.` });
    await tellPatient(p, fill(R[lang].partnerNotAgreed, { partner }), `partner-declined:${p.id}:${messageId}`);
  }
  return agree ? 'agreed' : 'declined';
}

/** The partner sent STOP: the link ends, the patient is told neutrally, the clinic is told in the app. */
export async function partnerStops(p: PatientRec, messageId: string, contactId: string) {
  if (p.partnerContactId !== contactId || !['awaiting_partner', 'active'].includes(p.partnerStatus)) return;
  const lang = patientLanguage(p);
  const partner = partnerName(p) ?? '';
  await db.clinicPatient.update({ where: { id: p.id }, data: { partnerStatus: 'stopped' } });
  await recordConsent({ profileId: p.profileId, clinicId: p.clinicId, purpose: 'PARTNER_ROLE', action: 'WITHDRAWN', language: partnerLanguage(p), channel: 'WHATSAPP_TEXT', waMessageId: messageId, contactId });
  await cancelPartnerTraffic(p.id);
  await addFlag({ kind: 'opt_out', clinicId: p.clinicId, clinicPatientId: p.id, text: `The partner of ${patientName(p)} sent STOP. Reminders to the partner stopped.` });
  await tellPatient(p, fill(R[lang].partnerStopped, { partner }), `partner-stopped:${p.id}:${messageId}`);
}

/**
 * The patient removes their helper (menu 6). The partner gets a neutral note ("You will no longer get messages about Ramesh", no reason),
 * pending checks are cancelled and the partner's number is removed from the record.
 */
export async function patientRemoves(p: PatientRec, messageId: string): Promise<void> {
  const to = p.partnerContactId;
  const pl = partnerLanguage(p);
  await db.clinicPatient.update({ where: { id: p.id }, data: { partnerStatus: 'stopped', ...CLEARED } });
  if (p.partnerStatus === 'active' || p.partnerStatus === 'awaiting_partner') {
    await recordConsent({ profileId: p.profileId, clinicId: p.clinicId, purpose: 'PARTNER_ROLE', action: 'WITHDRAWN', language: patientLanguage(p), channel: 'WHATSAPP_TEXT', waMessageId: messageId });
  }
  await cancelPartnerTraffic(p.id);
  if (to && p.partnerStatus !== 'awaiting_patient') {
    await enqueue({ to: { contactId: to }, clinicId: p.clinicId, clinicPatientId: p.id, side: 'partner', language: pl, class: 'reply', text: fill(B[pl].partnerRemoved, { patient: firstName(patientName(p)) }), idempotencyKey: `r:${messageId}:partner-removed` });
  }
}

/** Deceased: the link ends silently. Nobody is messaged, the partner included. */
export async function endSilently(clinicPatientId: string) {
  await db.clinicPatient.update({ where: { id: clinicPatientId }, data: { partnerStatus: 'stopped', partnerPrevContactId: null, partnerPrevLanguage: null, ...CLEARED } });
  await cancelPartnerTraffic(clinicPatientId);
}

