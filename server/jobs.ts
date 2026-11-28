import { db } from './db';
import { addFlag } from './helpers';
import { askConsent } from './bot/consentFlow';
import { loadPatient } from './people';
export { runErasureJob } from './retention';

/**
 * Consent follow-ups (PRODUCT_PLAN 5.2): the consent request is nudged once at 24 hours, an admin flag "check the number" is raised at
 * 72 hours, and the held plan expires at 7 days. Run by the worker every few minutes; each step happens once.
 */
const H = 3_600_000;

export async function runConsentJobs(now = new Date()) {
  const result = { nudged: 0, flagged: 0, expired: 0 };
  const pending = { messagingConsent: 'pending' as const, numberLockedAt: null, archivedAt: null };

  const toNudge = await db.clinicPatient.findMany({ where: { ...pending, consentNudgedAt: null, consentRequestedAt: { lte: new Date(now.getTime() - 24 * H), not: null } }, select: { id: true } });
  for (const { id } of toNudge) {
    const won = await db.clinicPatient.updateMany({ where: { id, consentNudgedAt: null }, data: { consentNudgedAt: now } });
    if (!won.count) continue;
    const p = await loadPatient(id);
    if (p && (await askConsent(p, { kind: 'nudge' }))) result.nudged++;
  }

  const toFlag = await db.clinicPatient.findMany({ where: { ...pending, consentFlaggedAt: null, consentRequestedAt: { lte: new Date(now.getTime() - 72 * H), not: null } }, select: { id: true, clinicId: true } });
  for (const cp of toFlag) {
    const won = await db.clinicPatient.updateMany({ where: { id: cp.id, consentFlaggedAt: null }, data: { consentFlaggedAt: now } });
    if (won.count) {
      await addFlag({ kind: 'no_response', clinicId: cp.clinicId, clinicPatientId: cp.id, text: 'No response to the consent request after 3 days. Please check the phone number.' });
      result.flagged++;
    }
  }

  const toExpire = await db.clinicPatient.findMany({ where: { ...pending, consentRequestedAt: { lte: new Date(now.getTime() - 7 * 24 * H), not: null } }, select: { id: true, clinicId: true } });
  for (const cp of toExpire) {
    const held = await db.visit.updateMany({ where: { clinicPatientId: cp.id, planSentAt: null, status: 'active' }, data: { status: 'cancelled' } });
    // The request is closed; a later visit asks again.
    await db.clinicPatient.update({ where: { id: cp.id }, data: { consentRequestedAt: null, consentNudgedAt: null, consentFlaggedAt: null } });
    if (held.count) {
      await addFlag({ kind: 'no_response', clinicId: cp.clinicId, clinicPatientId: cp.id, text: 'The plan was never sent: the patient did not answer the consent request in 7 days, so the held plan expired.' });
      result.expired++;
    }
  }
  return result;
}
