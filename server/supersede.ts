import type { Item } from '@rem/core';
import { medLabel } from '@rem/core';
import { db } from './db';
import { settleGroups } from './doses';
import { visitItems } from './helpers';
import { targetsOf } from './planTargets';

/**
 * Plan versioning (PRODUCT_PLAN F14). A new confirmed visit replaces the same medicine's still-pending doses, within the same clinic only
 * (a ClinicPatient is one clinic's view of a person, so nothing here can reach another clinic's plan).
 *
 * Design: there is no per-medicine column on Visit. The link "item X of the new visit replaces item Y of an earlier visit" is a row in
 * ItemSupersede (ids only, no patient data, queryable without decrypting), written when the doctor confirms and applied when the plan is
 * released after the 10-second undo. The old visit's pending doses become `superseded`; once every item of an old visit is replaced the visit
 * itself becomes `superseded`. Same medicine means same generic name (case-insensitive) and the same type: Metformin never matches Metoprolol.
 * Because the doctor can see "Replaces: Amlodipine 5 mg from 12 Oct" before confirming (rule 2), a confirm that does not acknowledge exactly that list is refused.
 */

const norm = (it: Pick<Item, 'name' | 'type'>) => `${it.type}:${it.name.trim().toLowerCase().replace(/\s+/g, ' ')}`;

export interface ReplaceLink { itemId: string; oldVisitId: string; oldItemId: string; name: string; dose?: number; unit?: string; type: Item['type']; from: Date }

/** The key a doctor's client sends back to say "I saw this line". */
export const linkKey = (l: Pick<ReplaceLink, 'itemId' | 'oldVisitId' | 'oldItemId'>) => `${l.itemId}>${l.oldVisitId}:${l.oldItemId}`;

/** Items of this patient's current plans at this clinic that a new plan would replace. */
export async function findReplaced(clinicPatientId: string, items: Item[], excludeVisitId?: string): Promise<ReplaceLink[]> {
  const visits = await db.visit.findMany({ where: { clinicPatientId, status: 'active', ...(excludeVisitId ? { id: { not: excludeVisitId } } : {}) }, orderBy: { date: 'asc' } });
  if (!visits.length) return [];
  const gone = await db.itemSupersede.findMany({ where: { oldVisitId: { in: visits.map((v) => v.id) }, appliedAt: { not: null } }, select: { oldVisitId: true, oldItemId: true } });
  const stopped = await stoppedItems(clinicPatientId);
  const out: ReplaceLink[] = [];
  const seen = new Set<string>();
  for (const v of visits) {
    for (const old of visitItems(v)) {
      const k = `${v.id}:${old.id}`;
      if (gone.some((g) => `${g.oldVisitId}:${g.oldItemId}` === k) || stopped.has(k)) continue;
      for (const it of items) {
        if (norm(it) !== norm(old) || seen.has(`${it.id}>${k}`)) continue;
        seen.add(`${it.id}>${k}`);
        out.push({ itemId: it.id, oldVisitId: v.id, oldItemId: old.id, name: old.name, dose: old.dose, unit: old.unit, type: old.type, from: v.date });
      }
    }
  }
  return out;
}

/** Items a doctor has stopped: they are no longer part of the current plan, so a new plan does not "replace" them. ("Reminders only" leaves the plan standing.) */
async function stoppedItems(clinicPatientId: string): Promise<Set<string>> {
  const actions = await db.planAction.findMany({ where: { clinicPatientId, kind: 'doctor_stopped' }, select: { targets: true } });
  return new Set(actions.flatMap((a) => targetsOf(a).map((t) => `${t.visitId}:${t.itemId}`)));
}

const dayMonth = (d: Date, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short' }).format(d);

/** What the doctor sees in the read-back and the confirm sheet: "Replaces: Amlodipine 5 mg from 12 Oct". English, doctor-side. */
export function replacesView(links: ReplaceLink[], tz: string) {
  return links.map((l) => ({
    key: linkKey(l), itemId: l.itemId, oldVisitId: l.oldVisitId, oldItemId: l.oldItemId, name: l.name, from: l.from,
    line: `Replaces: ${medLabel({ name: l.name, dose: l.dose, unit: l.unit } as Item)} from ${dayMonth(l.from, tz)}`,
  }));
}

/** Records the links for a held visit (applied when it is released). */
export async function recordLinks(clinicId: string, visitId: string, links: ReplaceLink[]) {
  if (!links.length) return;
  await db.itemSupersede.createMany({ data: links.map((l) => ({ clinicId, visitId, itemId: l.itemId, oldVisitId: l.oldVisitId, oldItemId: l.oldItemId })), skipDuplicates: true });
}

/**
 * The plan has been released: the replaced items' pending doses become `superseded`, and an earlier visit whose every item is replaced becomes
 * `superseded`. Returns how many items were replaced. Safe to run twice.
 */
export async function applySupersede(visitId: string): Promise<number> {
  const links = await db.itemSupersede.findMany({ where: { visitId, appliedAt: null } });
  for (const l of links) {
    const doses = await db.doseEvent.findMany({ where: { visitId: l.oldVisitId, itemId: l.oldItemId, status: { in: ['pending', 'paused'] } }, select: { id: true, groupId: true } });
    await db.doseEvent.updateMany({ where: { id: { in: doses.map((d) => d.id) } }, data: { status: 'superseded', holdActionId: null } });
    await settleGroups(doses.map((d) => d.groupId).filter((g): g is string => !!g));
    await db.itemSupersede.update({ where: { id: l.id }, data: { appliedAt: new Date() } });
  }
  for (const oldId of new Set(links.map((l) => l.oldVisitId))) {
    const old = await db.visit.findUnique({ where: { id: oldId } });
    if (!old) continue;
    const replaced = new Set((await db.itemSupersede.findMany({ where: { oldVisitId: oldId, appliedAt: { not: null } }, select: { oldItemId: true } })).map((r) => r.oldItemId));
    if (visitItems(old).every((i) => replaced.has(i.id))) await db.visit.update({ where: { id: oldId }, data: { status: 'superseded' } });
  }
  return links.length;
}

/** A cancelled plan leaves no links behind. */
export const removeLinks = (visitId: string) => db.itemSupersede.deleteMany({ where: { visitId, appliedAt: null } });
