import { Router } from 'express';
import { z } from 'zod';
import { noteIfForeign } from '../access';
import { auditRequest } from '../audit';
import { clearAway, setAway } from '../away';
import { patientInclude } from '../people';
import { applyPlanAction, currentItems, resolvePause } from '../stops';
import { repo } from '../tenant';
import { clean } from './clinic';
import { guard } from './guard';

export const planRouter = Router();

async function ownPatient(req: Parameters<typeof noteIfForeign>[0], id: string) {
  const p = await repo(req.ctx!).clinicPatient.findFirst({ where: { id, archivedAt: null }, include: patientInclude });
  if (!p) await noteIfForeign(req, 'clinicPatient', id);
  return p;
}

/** The patient's current medicines at this clinic (T1: the clinic's own plans), each with the ids a stop or pause is aimed at. */
planRouter.get('/patients/:id/plan', guard('plan.read'), async (req, res) => {
  const p = await ownPatient(req, req.params.id as string);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  await auditRequest(req, 'patient.plan.read', { targetType: 'ClinicPatient', targetId: p.id });
  res.json({ items: (await currentItems(p.id)).map((c) => ({ visitId: c.visitId, status: c.status, item: c.item })) });
});

const ActionIn = z.object({
  kind: z.enum(['doctor_stopped', 'reminders_only', 'paused', 'deceased']),
  /** The whole plan, or single medicines (targets). */
  wholePlan: z.boolean().default(false),
  targets: z.array(z.object({ visitId: z.string().max(64), itemId: z.string().max(64) })).max(60).optional(),
  until: z.coerce.date().optional(),
  /** Optional, kept for the doctor, never shown to the patient. */
  reason: clean(300).optional(),
});

/** Doctor stopped this medicine / Reminders only / Pause until a date / Deceased (PRODUCT_PLAN 4.2). */
planRouter.post('/patients/:id/plan-actions', guard('plan.stop'), async (req, res) => {
  const p = await ownPatient(req, req.params.id as string);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  const body = ActionIn.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const r = await applyPlanAction(req.ctx!, p, body.data);
  if (!r.ok) return void res.status(400).json({ error: r.error });
  res.status(201).json({ id: r.action.id, kind: r.action.kind, doses: r.doses });
});

/** "Resume or stop?" for a pause that has ended. */
planRouter.post('/plan-actions/:id/resolve', guard('plan.stop'), async (req, res) => {
  const id = req.params.id as string;
  const body = z.object({ decision: z.enum(['resume', 'stop']) }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const r = await resolvePause(req.ctx!, id, body.data.decision);
  if (r === 'not_found') {
    await noteIfForeign(req, 'planAction', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  res.json({ result: r });
});

/** Away mode: urgent alerts go to the delegate (no patient data) and the bot says when the doctor is back (away.ts). */
planRouter.put('/clinic/away', guard('clinic.update'), async (req, res) => {
  const body = z.object({ from: z.coerce.date().optional(), until: z.coerce.date(), delegatePhone: z.string().max(20) }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const r = await setAway(req.ctx!.clinic.id, body.data);
  if (!r.ok) return void res.status(400).json({ error: r.error });
  await auditRequest(req, 'clinic.away');
  res.json({ ok: true });
});

planRouter.delete('/clinic/away', guard('clinic.update'), async (req, res) => {
  await clearAway(req.ctx!.clinic.id);
  res.json({ ok: true });
});
