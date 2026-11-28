import { localParts, shiftDate, zonedToUtc, type Item } from '@rem/core';
import { maskPhone } from './crypto';
import { db } from './db';
import { hasActivePartner, partnerLanguage, partnerName, patientLanguage, patientPhone, visitItems } from './helpers';
import type { PatientRec } from './people';
import { identityView } from './patients';
import type { Ctx } from './policy';
import { repo } from './tenant';
import { readDetails, readNotes } from './healthDetails';

/**
 * One patient's page for the doctor (PRODUCT_PLAN 4.2 Patient detail). The tiers decide what is in it (3.2):
 *  - identity (T0): name, last digits, language, consent and sharing chips, partner status;
 *  - this clinic's own plans and their versions (T1): always, they are the clinic's own record;
 *  - doses and adherence (T2): only while the patient shares with this clinic. Without sharing, `doses` is null and the screen says why.
 */
const DAYS = 7;

/** Only what the plan card shows: no confidence scores, candidate lists or working fields. */
const planItem = (i: Item) => ({
  id: i.id, type: i.type, name: i.name, brand: i.brand, dose: i.dose, unit: i.unit, food: i.food, notes: i.notes,
  schedule: i.schedule.map((s) => ({ time: s.time, slot: s.slot, food: s.food, qty: s.qty })),
  durationValue: i.durationValue, durationUnit: i.durationUnit, repeat: i.repeat, listedOnly: i.listedOnly,
});
export type PlanItemView = ReturnType<typeof planItem>;

const partnerView = (p: PatientRec) =>
  hasActivePartner(p) || p.partnerStatus !== 'none'
    ? { status: p.partnerStatus, name: p.partnerNameEnc ? partnerName(p) : null, language: partnerLanguage(p) }
    : null;

export async function patientDetail(ctx: Ctx, p: PatientRec, shared: boolean, now = new Date()) {
  const r = repo(ctx);
  const tz = ctx.clinic.timezone;
  const visits = await r.visit.findMany({ where: { clinicPatientId: p.id }, orderBy: [{ date: 'desc' }], take: 30, include: { doctor: true } });
  const identity = identityView(p, shared);
  // The pause the doctor set, if it is still open: the id is what "resume or stop" is answered against (P2b's plan-actions route).
  const pause = await db.planAction.findFirst({ where: { clinicPatientId: p.id, clinicId: ctx.clinic.id, kind: 'paused', resolvedAt: null }, orderBy: { createdAt: 'desc' } });

  let doses: null | { days: { date: string; taken: number; late: number; missed: number; pending: number; skipped: number }[]; totals: { taken: number; missed: number; scheduled: number } } = null;
  if (shared) {
    const base = localParts(now.getTime(), tz);
    const first = shiftDate(base, -(DAYS - 1));
    const from = new Date(zonedToUtc(first.year, first.month, first.day, 0, 0, tz));
    const events = await r.doseEvent.findMany({ where: { clinicPatientId: p.id, tracked: true, scheduledTime: { gte: from } }, orderBy: { scheduledTime: 'asc' } });
    const days = Array.from({ length: DAYS }, (_, k) => {
      const d = shiftDate(base, k - (DAYS - 1));
      const key = `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
      const day = events.filter((e) => {
        const l = localParts(e.scheduledTime.getTime(), tz);
        return l.year === d.year && l.month === d.month && l.day === d.day;
      });
      const n = (s: string) => day.filter((e) => e.status === s).length;
      return { date: key, taken: n('taken'), late: n('taken_late'), missed: n('missed'), pending: n('pending'), skipped: n('skipped') };
    });
    const due = events.filter((e) => e.scheduledTime <= now);
    doses = { days, totals: { taken: due.filter((e) => e.status === 'taken' || e.status === 'taken_late').length, missed: due.filter((e) => e.status === 'missed').length, scheduled: due.length } };
  }

  return {
    patient: {
      ...identity,
      phone: maskPhone(patientPhone(p)),
      language: patientLanguage(p),
      canRead: p.canRead,
      partner: partnerView(p),
      pausedUntil: p.pausedUntil,
      pause: pause ? { actionId: pause.id, until: pause.pauseUntil, due: !!pause.promptedAt } : null,
      deceasedAt: p.deceasedAt,
    },
    plans: visits.map((v) => ({
      id: v.id, version: v.version, status: v.status, supersedesId: v.supersedesId, date: v.date, confirmedAt: v.confirmedAt, planSentAt: v.planSentAt,
      remindersStoppedAt: v.remindersStoppedAt, doctor: v.doctor.name, items: visitItems(v).map(planItem),
    })),
    doses,
    // The patient's record as this clinic wrote it down (the route is the owner's only). An undone prescription is not part of it.
    health: {
      details: readDetails(p.detailsEnc),
      visits: visits.filter((v) => v.notesEnc && v.status !== 'cancelled').map((v) => ({ id: v.id, date: v.date, doctor: v.doctor.name, notes: readNotes(v.notesEnc) })),
    },
  };
}
