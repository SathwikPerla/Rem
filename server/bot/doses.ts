import { T, fill as fillCore, medLabel, type Item, type Lang } from '@rem/core';
import { db } from '../db';
import type { DoseEvent, ReminderGroup } from '../generated/client';
import { LATE_TAKEN_HOURS, MISSED_MIN, hasActivePartner, minutes, partnerLanguage, patientName, visitItems } from '../helpers';
import { env } from '../config';
import { enqueue } from '../outbox';
import type { PatientRec } from '../people';
import { slotTime } from '../reminders';
import { checkStreak, inQuietHours, timings } from '../scheduler';

/**
 * What a person's answer to a reminder does (PRODUCT_PLAN 5.3). The unit is the slot (a ReminderGroup): "Taken" means everything in it, and
 * the buttons carry the group's id, tied to the sender's own records.
 *  - Taken: counts as taken. After the slot is marked missed it still counts, as taken_late, until 12 hours after T or the next dose of the same
 *    medicine, whichever is first. A routine's Done works the same way while the reminder is open.
 *  - Remind later: the repeat moves to now+30, once, and the reply names the exact time. Never into quiet hours or past the missed time.
 *  - "Didn't take": noted, the dose is skipped (it counts toward a streak like a miss). Never any advice.
 * A bare "ok" is never counted (rule 3): the caller asks "Did you take ...?" first.
 */

export type GroupRow = ReminderGroup & { doseEvents: DoseEvent[] };
export interface Awaiting { group: GroupRow; rec: PatientRec; profileId: string }

const HOUR = 3_600_000;

/** The slot each record is being reminded about right now: the latest one that was sent and is still open (or missed but still countable as late). */
export async function awaitingGroups(records: PatientRec[], now: Date): Promise<Awaiting[]> {
  const out: Awaiting[] = [];
  for (const rec of records) {
    const open = await db.reminderGroup.findMany({
      where: { clinicPatientId: rec.id, kind: { in: ['medicine', 'routine'] }, remindersSent: { gte: 1 }, OR: [{ status: 'pending' }, { status: 'missed', scheduledAt: { gte: new Date(now.getTime() - LATE_TAKEN_HOURS * HOUR) } }] },
      include: { doseEvents: true }, orderBy: { scheduledAt: 'desc' }, take: 1,
    });
    if (open[0]) out.push({ group: open[0], rec, profileId: rec.profileId });
  }
  return out;
}

export type TakeResult = 'taken' | 'late' | 'already' | 'closed';

/** Marks a slot taken, by the patient or the partner. */
export async function takeGroup(groupId: string, by: 'patient' | 'partner', now: Date): Promise<TakeResult> {
  const g = await db.reminderGroup.findUnique({ where: { id: groupId }, include: { doseEvents: true } });
  if (!g) return 'closed';
  const done = (s: string) => s === 'taken' || s === 'taken_late';
  if (g.status === 'taken') return 'already';
  if (g.status === 'pending') {
    const won = await db.reminderGroup.updateMany({ where: { id: g.id, status: 'pending' }, data: { status: 'taken', confirmedBy: by, nextActionAt: null, partnerNextAt: null } });
    if (!won.count) return takeGroup(groupId, by, now);
    await db.doseEvent.updateMany({ where: { groupId: g.id, status: 'pending' }, data: { status: 'taken', confirmedBy: by, confirmedAt: now } });
    return 'taken';
  }
  if (g.status === 'missed' && g.kind === 'medicine' && now.getTime() < g.scheduledAt.getTime() + LATE_TAKEN_HOURS * HOUR) {
    // Late: only doses with no later dose of the same medicine already due.
    const eligible: string[] = [];
    for (const d of g.doseEvents.filter((x) => x.status === 'missed' || x.status === 'skipped')) {
      const next = await db.doseEvent.count({ where: { visitId: d.visitId, itemId: d.itemId, scheduledTime: { gt: d.scheduledTime, lte: now }, status: { notIn: ['superseded', 'cancelled'] } } });
      if (!next) eligible.push(d.id);
    }
    if (!eligible.length) return g.doseEvents.some((d) => done(d.status)) ? 'already' : 'closed';
    await db.doseEvent.updateMany({ where: { id: { in: eligible }, status: { in: ['missed', 'skipped'] } }, data: { status: 'taken_late', confirmedBy: by, confirmedAt: now } });
    await db.reminderGroup.update({ where: { id: g.id }, data: { status: 'taken', confirmedBy: by } });
    return 'late';
  }
  return g.doseEvents.some((d) => done(d.status)) ? 'already' : 'closed';
}

/** The medicines of a slot, in a person's language, for the "patient took it" note to the partner. */
async function slotNames(g: GroupRow, lang: Lang): Promise<string> {
  const visits = new Map<string, Item[]>();
  for (const v of await db.visit.findMany({ where: { id: { in: [...new Set(g.doseEvents.map((d) => d.visitId))] } } })) visits.set(v.id, visitItems(v));
  const names = g.doseEvents.map((d) => visits.get(d.visitId)?.find((i) => i.id === d.itemId)).filter((i): i is Item => !!i).map((i) => medLabel(i, lang));
  return [...new Set(names)].join(' · ');
}

/** The patient took a slot: if their partner was asked about it, the partner is told so they stop worrying. */
export async function tellPartnerPatientTook(g: GroupRow, rec: PatientRec, key: string) {
  if (!hasActivePartner(rec) || !rec.partnerContactId) return;
  const asked = await db.message.count({ where: { reminderGroupId: g.id, class: 'partner_check' } });
  if (!asked) return;
  const pl = partnerLanguage(rec);
  await enqueue({
    to: { contactId: rec.partnerContactId }, clinicId: rec.clinicId, clinicPatientId: rec.id, side: 'partner', language: pl, class: 'reply',
    text: fillCore(T[pl].partnerPatientTook, { patient: patientName(rec), medicine: await slotNames(g, pl), time: slotTime(g.scheduledAt, rec.timezone, pl) }), idempotencyKey: `${key}:partner:${g.id}`,
  });
}

export type SnoozeResult = { at: Date } | 'none';

/** "Remind later": the repeat moves to now+30, once. Returns the time promised, or 'none' when no further reminder can honestly be promised. */
export async function snoozeGroup(g: GroupRow, rec: PatientRec, now: Date, speed = env.REMINDER_SPEED): Promise<SnoozeResult> {
  if (g.kind !== 'medicine' || g.status !== 'pending' || g.remindersSent !== 1 || g.snoozeUntil) return 'none';
  const at = new Date(now.getTime() + timings(speed).repeat);
  if (at.getTime() >= g.scheduledAt.getTime() + minutes(MISSED_MIN, speed) || inQuietHours(rec, at)) return 'none';
  const next = Math.min(at.getTime(), g.partnerNextAt?.getTime() ?? Infinity);
  const won = await db.reminderGroup.updateMany({ where: { id: g.id, status: 'pending', remindersSent: 1, snoozeUntil: null }, data: { snoozeUntil: at, nextActionAt: new Date(next) } });
  return won.count ? { at } : 'none';
}

/** "I didn't take it": noted and skipped. The slot counts toward a streak like a miss. */
export async function skipGroup(g: GroupRow, now: Date): Promise<boolean> {
  if (g.status !== 'pending' || g.kind !== 'medicine') return false;
  const won = await db.reminderGroup.updateMany({ where: { id: g.id, status: 'pending' }, data: { status: 'missed', nextActionAt: null, partnerNextAt: null } });
  if (!won.count) return false;
  await db.doseEvent.updateMany({ where: { groupId: g.id, status: 'pending' }, data: { status: 'skipped', confirmedBy: 'patient', confirmedAt: now } });
  await checkStreak(g.id);
  return true;
}

/** Said clearly that the medicine was not taken ("didn't take", "nahi liya", ...). "Not yet" is not this. */
const NOT_TAKEN: RegExp[] = [
  /\b(?:i\s+)?(?:did\s*n'?t|did not|have\s*n'?t|have not|has\s*n'?t|has not)\s+(?:take|taken|took|had|have)\b/i,
  /\bnot\s+taken\b|\bforgot to take\b/i,
  /\bnahi\s+(?:li|liya|khayi|khaya)\b|नहीं\s+(?:ली|लिया)/i,
  /వేసుకోలేదు|తీసుకోలేదు|vesukoledu/i,
  /எடுக்கவில்லை|எடுக்கல|edukkala/i,
  /ತೆಗೆದುಕೊಂಡಿಲ್ಲ|ತಗೊಂಡಿಲ್ಲ|tegedukondilla/i,
];
export const saysNotTaken = (text: string): boolean => NOT_TAKEN.some((re) => re.test(text));

