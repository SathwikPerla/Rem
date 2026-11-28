import { Router } from 'express';
import { noteIfForeign } from '../access';
import { auditRequest } from '../audit';
import { createConnectCode, recordDoctorOptIn } from '../connect';
import { patientInclude } from '../people';
import { repo } from '../tenant';
import { guard } from './guard';

export const connectRouter = Router();

/** The patient of this clinic, or null (an id from another clinic is audited as a cross-clinic attempt and also answers "not found"). */
async function ownPatient(req: Parameters<typeof noteIfForeign>[0], id: string) {
  const p = await repo(req.ctx!).clinicPatient.findFirst({ where: { id, archivedAt: null }, include: patientInclude });
  if (!p) await noteIfForeign(req, 'clinicPatient', id);
  return p;
}

/**
 * "Scan to connect" (PRODUCT_PLAN 5.2): a single-use code and the wa.me link for the QR. The patient's own phone sends `JOIN <code>`,
 * which records the opt-in and starts the language and consent steps.
 */
connectRouter.post('/patients/:id/connect-code', guard('patient.connect'), async (req, res) => {
  const p = await ownPatient(req, req.params.id as string);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  const made = await createConnectCode(req.ctx!, p);
  await auditRequest(req, 'connect.code', { targetType: 'ClinicPatient', targetId: p.id });
  res.json(made);
});

/** The doctor ticks "Patient agreed to get WhatsApp messages" (recorded with who and when; the patient's own tap is still the consent). */
connectRouter.post('/patients/:id/opt-in', guard('patient.connect'), async (req, res) => {
  const p = await ownPatient(req, req.params.id as string);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  res.json({ ok: true, ...(await recordDoctorOptIn(req.ctx!, p)) });
});
