import { startOfLocalDay } from '@rem/core';
import { patientLanguage, patientName } from './helpers';
import { inboxList } from './flags';
import { clinicToday, identityView, sharingSet } from './patients';
import { patientInclude } from './people';
import type { Ctx } from './policy';
import { opdStatus } from './hours';
import { repo } from './tenant';

const HOUR = 3_600_000;

/**
 * The Today screen for the owner (PRODUCT_PLAN 4.2 Today): urgent first, then what needs the doctor, then today's numbers. Everything
 * here is T0 or the clinic's own record (T1). The missed-dose count is T2 and only counts patients who share with the clinic.
 */
export async function todayOverview(ctx: Ctx, now = new Date()) {
  const r = repo(ctx);
  const tz = ctx.clinic.timezone;
  const dayStart = new Date(startOfLocalDay(now.getTime(), tz));
  const listed = await r.clinicPatient.findMany({ where: { todayOn: clinicToday(tz, now), archivedAt: null }, include: patientInclude, orderBy: { createdAt: 'asc' } });
  const visitsToday = await r.visit.findMany({ where: { confirmedAt: { gte: dayStart }, status: { notIn: ['cancelled'] } }, include: { clinicPatient: { include: patientInclude } }, orderBy: { confirmedAt: 'desc' } });
  const waiting = await r.clinicPatient.findMany({ where: { messagingConsent: 'pending', consentRequestedAt: { not: null }, archivedAt: null, deceasedAt: null }, include: patientInclude, orderBy: { consentRequestedAt: 'asc' } });
  const held = await r.visit.findMany({
    where: { planSentAt: null, status: { in: ['active', 'pending_send'] }, OR: [{ undoUntil: null }, { undoUntil: { lt: now } }], clinicPatient: { messagingConsent: 'pending' } },
    include: { clinicPatient: { include: patientInclude } }, orderBy: { confirmedAt: 'asc' },
  });
  const missed = await r.doseEvent.findMany({ where: { status: 'missed', scheduledTime: { gte: dayStart }, tracked: true }, include: { clinicPatient: true } });
  const sharing = await sharingSet(ctx, [...new Set([...listed, ...visitsToday.map((v) => v.clinicPatient), ...waiting, ...held.map((v) => v.clinicPatient), ...missed.map((m) => m.clinicPatient)].map((p) => p.profileId))]);

  const inbox = await inboxList(ctx, 'open', now);
  const urgent = inbox.flags.filter((f) => f.priority === 'P0');
  const hoursAgo = (d: Date) => Math.max(0, Math.floor((now.getTime() - d.getTime()) / HOUR));

  return {
    now,
    clinic: { name: ctx.clinic.name, status: ctx.clinic.status, opd: opdStatus(ctx.clinic, now) },
    urgent: {
      open: urgent.length,
      unacknowledged: inbox.unacknowledgedUrgent.length,
      items: urgent.map((f) => ({ id: f.id, at: f.at, acknowledged: !!f.acknowledgedAt, patient: f.patient?.name ?? '', text: f.text })),
    },
    inbox: inbox.counts,
    today: listed.map((p) => ({ ...identityView(p, sharing.has(p.profileId)), planToday: visitsToday.some((v) => v.clinicPatientId === p.id) })),
    sentToday: visitsToday.map((v) => ({ visitId: v.id, patientId: v.clinicPatientId, name: patientName(v.clinicPatient), language: patientLanguage(v.clinicPatient), consent: v.clinicPatient.messagingConsent, sent: v.planSentAt !== null, at: v.confirmedAt })),
    waitingForConsent: waiting.map((p) => ({ patientId: p.id, name: patientName(p), hours: hoursAgo(p.consentRequestedAt!), overdue: now.getTime() - p.consentRequestedAt!.getTime() > 24 * HOUR })),
    heldPlans: held.map((v) => ({ visitId: v.id, patientId: v.clinicPatientId, name: patientName(v.clinicPatient), hours: hoursAgo(v.confirmedAt) })),
    numbers: { sent: visitsToday.filter((v) => v.planSentAt).length, missed: missed.filter((m) => sharing.has(m.clinicPatient.profileId)).length, questions: inbox.counts.P1 },
  };
}
