import { EXTRA_LANGS } from '@rem/core';
import { db } from './db';
import { hasOptIn } from './connect';
import { env } from './config';
import { log } from './log';
import { loadPatient } from './people';
import { sendConsentRequest, sendPlan } from './plan';
import { applySupersede, removeLinks } from './supersede';
import { sentByHandOnly } from './share/offered';
import { sendRxSms } from './rxSms';

/**
 * The 10-second server-held undo (PRODUCT_PLAN decision 9). Confirming a plan creates a Visit with status `pending_send` and `undoUntil` = now + 10 s.
 * Nothing at all goes to the patient or the partner until the worker releases it after that time. The cancel endpoint works inside the window
 * and is refused after it; a cancelled plan never sends anything and leaves no links behind. The hold lives in the database, so a killed app cannot
 * double-send or lose the undo.
 */
export const undoUntil = (now = new Date()) => new Date(now.getTime() + env.UNDO_HOLD_MS);

export type CancelResult = 'cancelled' | 'too_late' | 'not_found';

export async function cancelVisit(clinicId: string, visitId: string, now = new Date()): Promise<CancelResult> {
  const won = await db.visit.updateMany({ where: { id: visitId, clinicId, status: 'pending_send', undoUntil: { gt: now } }, data: { status: 'cancelled' } });
  if (won.count) {
    await removeLinks(visitId);
    return 'cancelled';
  }
  return (await db.visit.count({ where: { id: visitId, clinicId } })) ? 'too_late' : 'not_found';
}

/** What happens to a released plan: sent if the patient has consented (supersede, plan or plan_update, schedule, partner approval), else the consent request. */
export async function dispatchVisit(visitId: string) {
  const visit = await db.visit.findUnique({ where: { id: visitId }, include: { doctor: true } });
  if (!visit || visit.status !== 'active' || visit.planSentAt) return;
  const p = await loadPatient(visit.clinicPatientId);
  if (!p) return;
  // A machine-translated language: Rem sends nothing by itself (never another language, rule 5). The earlier plan is still replaced; the
  // doctor sends this one by hand ("Send to patient").
  if (sentByHandOnly(p.profile.language)) return void (await applySupersede(visit.id));
  // The prescription by SMS, once the patient agreed to messages (the doctor's tick or the QR join) and has not said no or withdrawn since.
  // Consent and reminders stay on WhatsApp.
  const smsOk = p.messagingConsent === 'given' || (p.messagingConsent === 'pending' && hasOptIn(p));
  if (env.RX_CHANNEL === 'sms' && smsOk) await sendRxSms(p, visit, visit.doctor);
  if (p.messagingConsent === 'given') return void (await sendPlan(p, visit, visit.doctor));
  // No message of any kind goes to a phone before a recorded opt-in (decision 6).
  if (p.messagingConsent === 'pending' && hasOptIn(p) && !p.consentRequestedAt) await sendConsentRequest(p, visit.doctor);
}

/** Worker job: releases every plan whose undo window has passed, and re-sends any whose release was interrupted. */
export async function releaseDuePlans(now = new Date()): Promise<number> {
  const due = await db.visit.findMany({ where: { status: 'pending_send', undoUntil: { lte: now } }, orderBy: { undoUntil: 'asc' }, take: 100, select: { id: true } });
  let n = 0;
  for (const { id } of due) {
    if (!(await db.visit.updateMany({ where: { id, status: 'pending_send' }, data: { status: 'active' } })).count) continue;
    await dispatchVisit(id).catch((e) => log.error('dispatch_failed', e, { visitId: id }));
    n++;
  }
  // A release that died half way (status active, consent given, never sent) is picked up again; every step is idempotent.
  const stuck = await db.visit.findMany({ where: { status: 'active', planSentAt: null, undoUntil: { lte: new Date(now.getTime() - 60_000) }, clinicPatient: { messagingConsent: 'given', profile: { language: { notIn: [...EXTRA_LANGS] } } } }, take: 50, select: { id: true } });
  for (const { id } of stuck) await dispatchVisit(id).catch((e) => log.error('dispatch_failed', e, { visitId: id }));
  return n;
}
