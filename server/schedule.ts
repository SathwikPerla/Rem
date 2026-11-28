import { buildDoseDrafts, type Item } from '@rem/core';
import { db } from './db';
import type { Visit } from './generated/client';
import { visitItems } from './helpers';
import type { PatientRec } from './people';

/**
 * Turns a released visit into dose events, grouped into one ReminderGroup per clinic x patient x time slot (PRODUCT_PLAN 5.3, F6): the
 * medicines due at 20:30 are one message. Slots are wall-clock times in the patient's IANA time zone, stored as UTC. Medicines, routines and
 * follow-ups never share a group (a routine has no repeats and a follow-up is sent once). Safe to run twice: a visit that already has doses is left alone.
 */
export async function createSchedule(p: PatientRec, visit: Visit, now = Date.now()): Promise<number> {
  if (await db.doseEvent.count({ where: { visitId: visit.id } })) return 0;
  const items = visitItems(visit);
  const kindOf = new Map(items.map((i: Item) => [i.id, i.type]));
  const drafts = buildDoseDrafts(items, now, now, p.timezone);
  if (!drafts.length) return 0;

  const slots = new Map<string, { scheduledAt: Date; kind: 'medicine' | 'routine' | 'followup' }>();
  for (const d of drafts) slots.set(`${d.scheduledTime}:${d.kind}`, { scheduledAt: new Date(d.scheduledTime), kind: d.kind });
  await db.reminderGroup.createMany({
    data: [...slots.values()].map((s) => ({ clinicId: p.clinicId, clinicPatientId: p.id, scheduledAt: s.scheduledAt, kind: s.kind, nextActionAt: s.scheduledAt })),
    skipDuplicates: true,
  });
  const groups = await db.reminderGroup.findMany({ where: { clinicPatientId: p.id, scheduledAt: { in: [...slots.values()].map((s) => s.scheduledAt) } }, select: { id: true, scheduledAt: true, kind: true } });
  const groupId = new Map(groups.map((g) => [`${g.scheduledAt.getTime()}:${g.kind}`, g.id]));
  await db.doseEvent.createMany({
    data: drafts.map((d) => ({
      itemId: d.itemId, visitId: visit.id, clinicId: p.clinicId, clinicPatientId: p.id, scheduledTime: new Date(d.scheduledTime), entry: d.entry as object,
      // Routines are shown separately from medicine adherence, follow-ups never count.
      tracked: d.tracked && kindOf.get(d.itemId) === 'medicine', groupId: groupId.get(`${d.scheduledTime}:${d.kind}`),
    })),
  });
  return drafts.length;
}
