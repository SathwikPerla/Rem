import { z } from 'zod';
import { noteIfForeign } from '../access';
import { auditRequest } from '../audit';
import { decrypt } from '../crypto';
import { isPilotLang, patientName, patientPhone, patientView, visitItems } from '../helpers';
import { isOfferedLang } from '../share/offered';
import { patientInclude } from '../people';
import { clinicToday, identityView, maskedPhone, sharingSet, upsertPatient } from '../patients';
import { can, type Ctx } from '../policy';
import { repo } from '../tenant';
import { clean } from './clinic';
import { Router } from 'express';
import { guard } from './guard';

export const patientsRouter = Router();

export const PatientIn = z.object({
  name: clean(80).pipe(z.string().min(1)),
  phone: z.string().max(20),
  language: z.string().refine(isOfferedLang, 'language_not_available'),
  companion: z.object({ name: clean(80).pipe(z.string().min(1)), phone: z.string().max(20), language: z.string().refine(isPilotLang, 'language_not_available').optional() }).optional(),
});

function adherenceOf(events: { status: string; tracked: boolean; scheduledTime: Date }[], at = new Date()) {
  const due = events.filter((e) => e.tracked && e.scheduledTime <= at);
  return { taken: due.filter((e) => e.status === 'taken' || e.status === 'taken_late').length, missed: due.filter((e) => e.status === 'missed').length, scheduled: due.length };
}

/** This clinic's patient, or null. An id that belongs to another clinic is audited as a cross-clinic attempt and also answers "not found". */
async function ownPatient(req: Parameters<typeof noteIfForeign>[0], ctx: Ctx, id: string) {
  const p = await repo(ctx).clinicPatient.findFirst({ where: { id }, include: patientInclude });
  if (!p) await noteIfForeign(req, 'clinicPatient', id);
  return p;
}

/** Everyone in the clinic (front desk included) may list and search; the extra columns are the doctor's (T1/T2). */
patientsRouter.get('/patients', guard('patient.list'), async (req, res) => {
  const ctx = req.ctx!;
  const query = typeof req.query.query === 'string' ? req.query.query.trim().toLowerCase() : '';
  const doctor = can(ctx, 'patient.adherence.read').allow;
  // The doctor's columns are only fetched for the doctor: the front desk's query never loads visits or doses.
  const rows = await repo(ctx).clinicPatient.findMany({ where: { archivedAt: null }, include: patientInclude, orderBy: { createdAt: 'desc' } });
  // Names are encrypted, so the search happens here (a clinic has a few hundred patients at most in the pilot).
  const found = query ? rows.filter((p) => patientName(p).toLowerCase().includes(query) || patientPhone(p).endsWith(query.replace(/\D/g, '') || '\u0000')) : rows;
  const shared = await sharingSet(ctx, found.map((p) => p.profileId));
  const visits = doctor ? await repo(ctx).visit.findMany({ where: { clinicPatientId: { in: found.map((p) => p.id) } }, include: { doseEvents: true }, orderBy: { date: 'desc' } }) : [];
  res.json({
    patients: found.map((p) => {
      const base = identityView(p, shared.has(p.profileId));
      if (!doctor) return base;
      const mine = visits.filter((v) => v.clinicPatientId === p.id);
      // Own plans (lastVisit) are T1 and always shown. Adherence is T2: only while the patient shares with this clinic (rule 4).
      return { ...base, phone: maskedPhone(p), lastVisit: mine[0]?.date ?? null, adherence: shared.has(p.profileId) ? adherenceOf(mine.flatMap((v) => v.doseEvents)) : null };
    }),
  });
});

patientsRouter.post('/patients', guard('patient.create'), async (req, res) => {
  const ctx = req.ctx!;
  const parsed = PatientIn.extend({ confirmName: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: 'invalid_request' });
  const r = await upsertPatient(ctx, { ...parsed.data, today: true });
  if (!r.ok) {
    if (r.error === 'name_mismatch') return void res.status(409).json({ error: 'name_mismatch', needsConfirm: true, existingName: r.existingName });
    return void res.status(r.error === 'too_many_profiles' || r.error === 'number_locked' ? 409 : 400).json({ error: r.error });
  }
  if (r.created) await auditRequest(req, 'patient.create', { targetType: 'ClinicPatient', targetId: r.patient.id });
  const shared = await sharingSet(ctx, [r.patient.profileId]);
  res.status(r.created ? 201 : 200).json({ patient: identityView(r.patient, shared.has(r.patient.profileId)) });
});

patientsRouter.get('/patients/:id', guard('patient.read'), async (req, res) => {
  const ctx = req.ctx!;
  const p = await ownPatient(req, ctx, req.params.id as string);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  const shared = await sharingSet(ctx, [p.profileId]);
  await auditRequest(req, 'patient.read', { targetType: 'ClinicPatient', targetId: p.id });
  res.json({ patient: identityView(p, shared.has(p.profileId)) });
});

/** Rule 4: history is visible only if the patient has agreed to share it with this clinic. */
patientsRouter.get('/patients/:id/history', guard('patient.history.read'), async (req, res) => {
  const ctx = req.ctx!;
  const p = await ownPatient(req, ctx, req.params.id as string);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  const shared = (await sharingSet(ctx, [p.profileId])).has(p.profileId);
  if (!can(ctx, 'patient.history.read', { clinicId: p.clinicId, shared }).allow) {
    await auditRequest(req, 'access.denied', { targetType: 'ClinicPatient', targetId: p.id, metadata: { action: 'patient.history.read', reason: 'not_shared' } });
    return void res.status(403).json({ error: 'not_shared', consent: p.messagingConsent });
  }
  // The view below carries the patient's full phone number, so opening it is audited as a chart open and a phone reveal.
  await auditRequest(req, 'patient.history.read', { targetType: 'ClinicPatient', targetId: p.id, metadata: { phoneRevealed: true } });
  const visits = await repo(ctx).visit.findMany({ where: { clinicPatientId: p.id, status: { not: 'cancelled' } }, orderBy: { date: 'desc' }, include: { doctor: true, doseEvents: true } });
  res.json({
    patient: patientView(p),
    visits: visits.map((v) => ({ id: v.id, date: v.date, doctor: v.doctor.name, items: visitItems(v), adherence: adherenceOf(v.doseEvents) })),
  });
});

/**
 * This clinic's thread with the patient. The plans and consent requests the clinic itself sent are its own record (T1) and
 * always show. Everything else (replies, reminders, what the patient did) is T2 and shows only while the patient shares with the clinic.
 */
patientsRouter.get('/patients/:id/messages', guard('patient.messages.read'), async (req, res) => {
  const ctx = req.ctx!;
  const p = await ownPatient(req, ctx, req.params.id as string);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  const shared = (await sharingSet(ctx, [p.profileId])).has(p.profileId);
  const t2 = can(ctx, 'patient.replies.read', { clinicId: p.clinicId, shared }).allow;
  const msgs = await repo(ctx).message.findMany({
    where: { clinicPatientId: p.id, ...(t2 ? {} : { direction: 'out', class: { in: ['plan', 'consent'] } }) }, orderBy: { seq: 'asc' }, take: 200,
  });
  await auditRequest(req, 'patient.messages.read', { targetType: 'ClinicPatient', targetId: p.id, metadata: { phoneRevealed: true, replies: t2 } });
  res.json({
    patient: patientView(p),
    shared: t2,
    messages: msgs.map((m) => ({
      id: m.id, to: m.side, direction: m.direction, language: m.language, audio: m.kind === 'audio', sms: m.attachment === 'sms', buttons: m.buttons, buttonActions: m.buttonActions,
      doseEventId: m.doseEventId, status: m.mock ? 'mock' : m.status, sentAt: m.createdAt, text: m.bodyEnc ? decrypt(m.bodyEnc) : '',
    })),
  });
});

// ---------- Today's list (front desk and doctor) ----------

patientsRouter.get('/today', guard('today.read'), async (req, res) => {
  const ctx = req.ctx!;
  const rows = await repo(ctx).clinicPatient.findMany({ where: { todayOn: clinicToday(ctx.clinic.timezone) }, include: patientInclude, orderBy: { createdAt: 'asc' } });
  const shared = await sharingSet(ctx, rows.map((p) => p.profileId));
  res.json({ patients: rows.map((p) => identityView(p, shared.has(p.profileId))) });
});

patientsRouter.post('/today', guard('today.manage'), async (req, res) => {
  const ctx = req.ctx!;
  const body = z.object({ patientId: z.string().min(1).max(64) }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const done = await repo(ctx).clinicPatient.updateMany({ where: { id: body.data.patientId, archivedAt: null }, data: { todayOn: clinicToday(ctx.clinic.timezone) } });
  if (!done.count) {
    await noteIfForeign(req, 'clinicPatient', body.data.patientId);
    return void res.status(404).json({ error: 'not_found' });
  }
  res.json({ ok: true });
});

patientsRouter.delete('/today/:patientId', guard('today.manage'), async (req, res) => {
  const done = await repo(req.ctx!).clinicPatient.updateMany({ where: { id: req.params.patientId as string }, data: { todayOn: null } });
  if (!done.count) {
    await noteIfForeign(req, 'clinicPatient', req.params.patientId as string);
    return void res.status(404).json({ error: 'not_found' });
  }
  res.json({ ok: true });
});
