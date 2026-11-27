import { db } from './db';
import type { DoseEvent, Prisma } from './generated/client';

/**
 * STOP and START for doses (PRODUCT_PLAN F3). STOP pauses every pending dose and keeps it; START brings back the ones still in the
 * future and drops the ones whose time passed while paused (they are not misses). A dose a doctor paused (holdActionId) is never touched by
 * either: only the doctor's "Resume" brings it back. The scheduler reads only pending doses, so a paused dose is never reminded.
 */
export async function pauseDoses(clinicPatientIds: string[]): Promise<number> {
  if (!clinicPatientIds.length) return 0;
  const groups = await db.doseEvent.findMany({ where: { clinicPatientId: { in: clinicPatientIds }, status: 'pending' }, select: { groupId: true } });
  const n = (await db.doseEvent.updateMany({ where: { clinicPatientId: { in: clinicPatientIds }, status: 'pending' }, data: { status: 'paused' } })).count;
  await settleGroups(groups.map((g) => g.groupId).filter((x): x is string => !!x));
  return n;
}

/** "Regenerate the remaining doses from now": paused doses still to come go back to pending (their reminder cycle starts over); earlier ones become cancelled. */
export async function resumeDoses(clinicPatientIds: string[], now = new Date()): Promise<{ resumed: DoseEvent[]; dropped: number }> {
  if (!clinicPatientIds.length) return { resumed: [], dropped: 0 };
  return releaseDoses({ clinicPatientId: { in: clinicPatientIds }, holdActionId: null }, now);
}

/** Puts paused doses matching `where` back (future ones) or drops them (past ones). Used by START and by a doctor's "Resume". */
export async function releaseDoses(where: Prisma.DoseEventWhereInput, now: Date): Promise<{ resumed: DoseEvent[]; dropped: number }> {
  const paused = await db.doseEvent.findMany({ where: { ...where, status: 'paused' } });
  const future = paused.filter((d) => d.scheduledTime > now);
  const past = paused.filter((d) => d.scheduledTime <= now);
  await db.doseEvent.updateMany({ where: { id: { in: future.map((d) => d.id) }, status: 'paused' }, data: { status: 'pending', remindersSent: 0, holdActionId: null } });
  await db.doseEvent.updateMany({ where: { id: { in: past.map((d) => d.id) }, status: 'paused' }, data: { status: 'cancelled', holdActionId: null } });
  const back = [...new Set(future.map((d) => d.groupId).filter((x): x is string => !!x))];
  for (const id of back) {
    const g = await db.reminderGroup.findUnique({ where: { id }, select: { scheduledAt: true, status: true } });
    if (g?.status === 'pending') await db.reminderGroup.update({ where: { id }, data: { remindersSent: 0, firstSentAt: null, snoozeUntil: null, partnerNextAt: null, nextActionAt: g.scheduledAt } });
  }
  await settleGroups([...new Set(past.map((d) => d.groupId).filter((x): x is string => !!x))]);
  return { resumed: future, dropped: past.length };
}

/**
 * Brings groups in line with their doses after something changed them (a stop, a pause, a supersede). A group with nothing left to remind
 * is finished; one holding only paused doses waits (no next action) until they are resumed.
 */
export async function settleGroups(groupIds: string[]): Promise<void> {
  for (const id of new Set(groupIds)) {
    const g = await db.reminderGroup.findUnique({ where: { id }, include: { doseEvents: { select: { status: true } } } });
    if (!g || g.status !== 'pending') continue;
    const states = g.doseEvents.map((d) => d.status);
    if (states.includes('pending')) continue;
    if (states.includes('paused')) {
      await db.reminderGroup.update({ where: { id }, data: { nextActionAt: null } });
      continue;
    }
    const status = states.length && states.every((s) => s === 'taken' || s === 'taken_late') ? 'taken' : states.includes('missed') ? 'missed' : states.includes('undelivered') ? 'undelivered' : states.includes('closed') ? 'closed' : 'cancelled';
    await db.reminderGroup.update({ where: { id }, data: { status, nextActionAt: null, partnerNextAt: null } });
  }
}

/** Erasure: nothing of this person's schedule survives, so no reminder can ever be sent. */
export async function deleteSchedule(clinicPatientIds: string[]): Promise<void> {
  if (!clinicPatientIds.length) return;
  await db.doseEvent.deleteMany({ where: { clinicPatientId: { in: clinicPatientIds } } });
  await db.reminderGroup.deleteMany({ where: { clinicPatientId: { in: clinicPatientIds } } });
}
