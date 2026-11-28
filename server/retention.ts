import { audit } from './audit';
import { append } from './consent';
import { lookupHash } from './crypto';
import { db } from './db';
import type { Prisma } from './generated/client';

/**
 * The only way to delete from the append-only tables (AuditLog, ConsentRecord), and the helpers the retention and erasure
 * jobs use (PRODUCT_PLAN section 9 retention table, section 5.5 "Delete my data").
 *
 * How the guarantees fit together:
 *  - UPDATE on AuditLog and ConsentRecord is blocked by a database trigger, always. Nothing here changes a row.
 *  - DELETE is blocked too, unless the transaction has set `rem.retention = 'on'` (SET LOCAL). withRetention() is the only code
 *    that sets it. Request handlers never call it, and every use writes a `retention.run` audit row that survives the purge.
 *  - Content that must go before the row does is stored in nullable ciphertext columns (Visit.transcriptEnc, Message.bodyEnc,
 *    Flag.textEnc, Profile.nameEnc): the jobs set them to NULL; no sentinel values.
 *  - Erasure of a person sets Profile.erasedAt and blanks nameEnc (see eraseProfile); the plan itself stays as the clinic's legal record.
 * This is a guard against mistakes and stray ORM code, not against a hostile database role. Separate roles come in V1.
 */
export async function withRetention<T>(reason: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('rem.retention', 'on', true)`;
    const out = await fn(tx);
    await tx.$executeRaw`SELECT set_config('rem.retention', 'off', true)`;
    await tx.auditLog.create({ data: { actorType: 'SYSTEM', action: 'retention.run', metadata: { reason } } });
    return out;
  });
}

/** AuditLog is kept 3 years. */
export const purgeAuditLogBefore = (cutoff: Date) => withRetention('audit_log_3y', async (tx) => (await tx.auditLog.deleteMany({ where: { at: { lt: cutoff }, action: { not: 'retention.run' } } })).count);

/** Consent records are kept for the relationship plus 3 years; the job decides which are due and passes the cutoff. */
export const purgeConsentRecordsBefore = (cutoff: Date) => withRetention('consent_records', async (tx) => (await tx.consentRecord.deleteMany({ where: { at: { lt: cutoff } } })).count);

/** Dictation transcripts: 90 days. */
export const scrubTranscriptsBefore = async (cutoff: Date) => (await db.visit.updateMany({ where: { date: { lt: cutoff }, OR: [{ transcriptEnc: { not: null } }, { notesEnc: { not: null } }] }, data: { transcriptEnc: null, notesEnc: null } })).count;

/** Outbound message text: 90 days (the row, its status and cost metadata stay for a year). */
export const scrubOutboundTextBefore = async (cutoff: Date) =>
  (await db.message.updateMany({ where: { direction: 'out', createdAt: { lt: cutoff }, OR: [{ bodyEnc: { not: null } }, { paramsEnc: { not: null } }] }, data: { bodyEnc: null, paramsEnc: null } })).count;

/** Tombstones are keyed by a hash of the person's id (never the phone), so a backup restore can find and re-erase them. Kept 60 days. */
const tombstoneKey = (profileId: string) => lookupHash(`profile:${profileId}`);

/**
 * "Delete my data" for one person (PRODUCT_PLAN 5.5, 8f), run by the worker 48 hours after the request unless cancelled. In one transaction:
 * the name and the partner link go; consent is withdrawn (append-only record) and sharing revoked; every message, dose, reminder group,
 * connect code, flag text and transcript tied to the person goes. The phone itself is erased when nobody else on it remains (its hash is
 * replaced, so the number is "unknown" again and a new consent makes a new person). Plans (Visit.itemsEnc) stay as the clinic's own legal
 * record ("your doctor may keep their prescription record"). A tombstone is written so a backup restore can re-apply the erasure.
 */
export async function eraseProfile(profileId: string, opts: { tombstone?: boolean } = {}) {
  const language = (await db.profile.findUnique({ where: { id: profileId }, select: { language: true } }))?.language ?? 'en';
  await db.$transaction(async (tx) => {
    const profile = await tx.profile.findUniqueOrThrow({ where: { id: profileId } });
    const patients = await tx.clinicPatient.findMany({ where: { profileId }, select: { id: true, clinicId: true } });
    const ids = patients.map((p) => p.id);
    await tx.profile.update({ where: { id: profileId }, data: { erasedAt: new Date(), nameEnc: null } });
    for (const clinicId of new Set(patients.map((p) => p.clinicId))) {
      await append(tx, { profileId, clinicId, purpose: 'MESSAGING', action: 'WITHDRAWN', language, channel: 'WHATSAPP_TEXT' });
    }
    await tx.sharingGrant.updateMany({ where: { profileId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.clinicPatient.updateMany({ where: { id: { in: ids } }, data: { partnerNameEnc: null, partnerContactId: null, partnerStatus: 'none', partnerLanguage: null, todayOn: null, detailsEnc: null } });
    await tx.doseEvent.deleteMany({ where: { clinicPatientId: { in: ids } } });
    await tx.reminderGroup.deleteMany({ where: { clinicPatientId: { in: ids } } });
    await tx.connectCode.deleteMany({ where: { clinicPatientId: { in: ids } } });
    await tx.message.deleteMany({ where: { clinicPatientId: { in: ids } } });
    await tx.flag.updateMany({ where: { clinicPatientId: { in: ids } }, data: { textEnc: null } });
    await tx.visit.updateMany({ where: { clinicPatientId: { in: ids } }, data: { transcriptEnc: null, notesEnc: null } });
    const remaining = await tx.profile.count({ where: { contactId: profile.contactId, erasedAt: null, status: { in: ['CONFIRMED', 'PROVISIONAL'] } } });
    if (!remaining) {
      await tx.message.deleteMany({ where: { contactId: profile.contactId } });
      await tx.contact.update({ where: { id: profile.contactId }, data: { phoneHash: `erased:${profile.contactId}`, phoneEnc: null, erasedAt: new Date(), awaiting: null, awaitingAt: null, unknownNoticeAt: null } });
    }
    if (opts.tombstone !== false) await tx.erasureTombstone.upsert({ where: { contactIdHash: tombstoneKey(profileId) }, create: { contactIdHash: tombstoneKey(profileId), erasedAt: new Date() }, update: {} });
  });
  await audit({ actorType: 'SYSTEM', action: 'erasure.execute', targetType: 'Profile', targetId: profileId });
}

/** After a backup restore: erase again everyone whose tombstone is still on file. Returns how many people were erased. */
export async function reapplyTombstones(): Promise<number> {
  const keys = new Set((await db.erasureTombstone.findMany({ select: { contactIdHash: true } })).map((t) => t.contactIdHash));
  if (!keys.size) return 0;
  let n = 0;
  for (const p of await db.profile.findMany({ where: { erasedAt: null }, select: { id: true } })) {
    if (keys.has(tombstoneKey(p.id))) {
      await eraseProfile(p.id, { tombstone: false });
      n++;
    }
  }
  return n;
}

/** A patient (or partner) asked to delete their data. Executed by runErasureJob after the 48-hour window; the DPO can still handle it by hand. */
export async function requestErasure(r: { contactId: string; profileId?: string; clinicId?: string; channel: 'whatsapp' | 'doctor' | 'dpo' }) {
  const req = await db.dataRequest.create({ data: { contactId: r.contactId, profileId: r.profileId, clinicId: r.clinicId, kind: 'ERASURE', channel: r.channel, dueAt: new Date(Date.now() + 7 * 86_400_000) } });
  await audit({ actorType: 'CONTACT', actorId: r.contactId, clinicId: r.clinicId, action: 'erasure.request', targetType: 'DataRequest', targetId: req.id, metadata: { channel: r.channel } });
  return req;
}

export const ERASURE_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Cancels the open erasure requests for these people (the patient sent CANCEL inside the 48 hours). Returns how many were cancelled. */
export async function cancelErasure(profileIds: string[]): Promise<number> {
  const open = await db.dataRequest.findMany({ where: { kind: 'ERASURE', profileId: { in: profileIds }, status: { in: ['RECEIVED', 'VERIFIED'] } }, select: { id: true } });
  if (!open.length) return 0;
  await db.dataRequest.updateMany({ where: { id: { in: open.map((o) => o.id) }, status: { in: ['RECEIVED', 'VERIFIED'] } }, data: { status: 'CANCELLED', completedAt: new Date() } });
  for (const o of open) await audit({ actorType: 'SYSTEM', action: 'erasure.cancel', targetType: 'DataRequest', targetId: o.id });
  return open.length;
}

/** Erasure requests whose 48 hours are up. */
export async function runErasureJob(now = new Date()): Promise<number> {
  const due = await db.dataRequest.findMany({ where: { kind: 'ERASURE', status: { in: ['RECEIVED', 'VERIFIED'] }, receivedAt: { lte: new Date(now.getTime() - ERASURE_WINDOW_MS) }, profileId: { not: null } } });
  let n = 0;
  for (const r of due) {
    const won = await db.dataRequest.updateMany({ where: { id: r.id, status: r.status }, data: { status: 'IN_PROGRESS' } });
    if (!won.count) continue;
    await eraseProfile(r.profileId!);
    await db.dataRequest.update({ where: { id: r.id }, data: { status: 'COMPLETED', completedAt: new Date() } });
    n++;
  }
  return n;
}

// ───────────────────────── scheduled retention (PRODUCT_PLAN section 9 table) ─────────────────────────

const DAY = 86_400_000;
export interface RetentionReport { [job: string]: number }

/** Patients whose whole course ended before the cutoff (their last dose is older than it, and nothing is still due). */
async function courseEndedBefore(cutoff: Date): Promise<string[]> {
  const rows = await db.doseEvent.groupBy({ by: ['clinicPatientId'], _max: { scheduledTime: true }, having: { scheduledTime: { _max: { lt: cutoff } } } });
  return rows.map((r) => r.clinicPatientId);
}

/** Phone numbers of strangers (a number nobody registered) are kept only for the 30-day notice window. */
async function purgeUnknownContacts(cutoff: Date): Promise<number> {
  const stale = await db.contact.findMany({ where: { createdAt: { lt: cutoff }, profiles: { none: {} }, partnerLinks: { none: {} }, erasedAt: null }, select: { id: true } });
  for (const c of stale) {
    await db.message.deleteMany({ where: { contactId: c.id } });
    await db.dataRequest.deleteMany({ where: { contactId: c.id } });
  }
  return (await db.contact.deleteMany({ where: { id: { in: stale.map((c) => c.id) } } })).count;
}

/** "Consent never answered": the phone and the held plan are deleted at 30 days. */
async function purgeUnansweredConsent(cutoff: Date): Promise<number> {
  const stale = await db.clinicPatient.findMany({
    where: { messagingConsent: 'pending', profile: { consentRecords: { none: {} } }, OR: [{ consentRequestedAt: { lt: cutoff } }, { consentRequestedAt: null, createdAt: { lt: cutoff } }] },
    include: { profile: true },
  });
  let n = 0;
  for (const cp of stale) {
    await db.$transaction(async (tx) => {
      await tx.message.deleteMany({ where: { clinicPatientId: cp.id } });
      await tx.clinicPatient.delete({ where: { id: cp.id } });
      const otherRecords = await tx.clinicPatient.count({ where: { profileId: cp.profileId } });
      if (!otherRecords) {
        await tx.profile.updateMany({ where: { mergedIntoId: cp.profileId }, data: { mergedIntoId: null } });
        await tx.profile.delete({ where: { id: cp.profileId } });
      }
    });
    n++;
  }
  return n;
}

/**
 * Everything the retention table says is due, as of `now`. Run daily by the worker. The append-only tables (audit log) go through
 * withRetention; consent records ("relationship + 3 years") are not purged by a schedule yet because the end of a relationship is
 * still to be defined with the lawyer.
 */
export async function runRetention(now = new Date()): Promise<RetentionReport> {
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  const report: RetentionReport = {};
  report.otpCodes = (await db.otpCode.deleteMany({ where: { createdAt: { lt: ago(1) } } })).count;
  report.transcripts = await scrubTranscriptsBefore(ago(90));
  report.outboundText = await scrubOutboundTextBefore(ago(90));
  report.otpMessages = (await db.message.updateMany({ where: { class: 'otp', createdAt: { lt: ago(1) }, paramsEnc: { not: null } }, data: { paramsEnc: null, bodyEnc: null } })).count; // login codes: 24 hours
  report.stalePrompts = (await db.contact.updateMany({ where: { awaiting: { not: null }, awaitingAt: { lt: ago(1) } }, data: { awaiting: null, awaitingAt: null } })).count; // a half-finished "message my doctor" is not kept
  report.webhookEvents = (await db.webhookEvent.deleteMany({ where: { processedAt: { lt: ago(30) } } })).count;
  report.tombstones = (await db.erasureTombstone.deleteMany({ where: { erasedAt: { lt: ago(60) } } })).count;
  report.unknownNumbers = await purgeUnknownContacts(ago(30));
  report.unansweredConsent = await purgeUnansweredConsent(ago(30));
  const ended = await courseEndedBefore(ago(365));
  report.inboundText = (await db.message.updateMany({ where: { clinicPatientId: { in: ended }, direction: 'in', bodyEnc: { not: null } }, data: { bodyEnc: null } })).count;
  report.flagText = (await db.flag.updateMany({ where: { clinicPatientId: { in: ended }, textEnc: { not: null } }, data: { textEnc: null } })).count;
  report.doseEvents = (await db.doseEvent.deleteMany({ where: { clinicPatientId: { in: ended } } })).count;
  const lastPlan = await db.visit.groupBy({ by: ['clinicPatientId'], _max: { date: true }, having: { date: { _max: { lt: ago(365 * 3) } } } });
  report.plans = (await db.visit.deleteMany({ where: { clinicPatientId: { in: lastPlan.map((v) => v.clinicPatientId) } } })).count;
  report.auditLog = await purgeAuditLogBefore(ago(365 * 3));
  await audit({ actorType: 'SYSTEM', action: 'retention.schedule', metadata: report });
  return report;
}
