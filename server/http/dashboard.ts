import { startOfLocalDay } from '@rem/core';
import { noteIfForeign } from '../access';
import { auditRequest } from '../audit';
import { T2_FLAGS } from '../flags';
import { flagText, hasActivePartner, legacyFlagKind, partnerLanguage, partnerName, patientName, visitItems } from '../helpers';
import { patientInclude } from '../people';
import { sharingSet } from '../patients';
import { repo } from '../tenant';
import { Router } from 'express';
import { closeEscalation } from '../escalation';
import { guard } from './guard';

export const dashboardRouter = Router();

function adherenceOf(events: { status: string; tracked: boolean; scheduledTime: Date }[], at = new Date()) {
  const due = events.filter((e) => e.tracked && e.scheduledTime <= at);
  return { taken: due.filter((e) => e.status === 'taken' || e.status === 'taken_late').length, missed: due.filter((e) => e.status === 'missed').length, scheduled: due.length };
}

dashboardRouter.get('/dashboard', guard('dashboard.read'), async (req, res) => {
  const r = repo(req.ctx!);
  const startOfDay = new Date(startOfLocalDay(Date.now(), req.ctx!.clinic.timezone));
  const [missed, flags, patients] = await Promise.all([
    r.doseEvent.findMany({ where: { status: 'missed', scheduledTime: { gte: startOfDay } }, include: { clinicPatient: { include: patientInclude }, visit: true }, orderBy: { scheduledTime: 'desc' }, take: 100 }),
    r.flag.findMany({ where: { resolvedAt: null }, include: { clinicPatient: { include: patientInclude } }, orderBy: { createdAt: 'desc' }, take: 100 }),
    r.clinicPatient.findMany({ include: { ...patientInclude, visits: { include: { doseEvents: true } } } }),
  ]);
  const sharing = await sharingSet(req.ctx!, patients.map((p) => p.profileId));
  const sharesWith = (p: { profileId: string }) => sharing.has(p.profileId);
  await auditRequest(req, 'dashboard.read');
  res.json({
    missedToday: missed.filter((e) => sharesWith(e.clinicPatient)).map((e) => ({ id: e.id, patient: patientName(e.clinicPatient), patientId: e.clinicPatientId, time: e.scheduledTime, medicine: visitItems(e.visit).find((i) => i.id === e.itemId)?.name ?? '' })),
    flags: flags.filter((f) => !f.clinicPatient || sharesWith(f.clinicPatient) || !T2_FLAGS.has(f.kind)).map((f) => ({ id: f.id, kind: legacyFlagKind(f.kind), patient: f.clinicPatient ? patientName(f.clinicPatient) : '', patientId: f.clinicPatientId, text: flagText(f), at: f.createdAt })),
    patients: patients.map((p) => ({ id: p.id, name: patientName(p), consent: p.messagingConsent, adherence: sharesWith(p) ? adherenceOf(p.visits.flatMap((v) => v.doseEvents)) : null, partner: hasActivePartner(p) ? { name: partnerName(p), language: partnerLanguage(p) } : null })),
  });
});

dashboardRouter.post('/flags/:id/resolve', guard('flag.resolve'), async (req, res) => {
  const ctx = req.ctx!;
  const id = req.params.id as string;
  const flag = await repo(ctx).flag.findFirst({ where: { id } });
  if (!flag) {
    await noteIfForeign(req, 'flag', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  // An urgent flag is closed only through the inbox, with an outcome (PRODUCT_PLAN 4.2: Urgent can never be bulk-closed).
  if (flag.priority === 'P0') return void res.status(409).json({ error: 'outcome_required' });
  if (!flag.resolvedAt) await repo(ctx).flag.update({ where: { id }, data: { resolvedAt: new Date(), resolvedByUserId: ctx.user.id } });
  await closeEscalation(id);
  await auditRequest(req, 'flag.resolve', { targetType: 'Flag', targetId: id });
  res.json({ ok: true });
});
