import { Router } from 'express';
import { noteIfForeign } from '../access';
import { auditRequest } from '../audit';
import { patientInclude } from '../people';
import { patientDetail } from '../patientDetail';
import { sharingSet } from '../patients';
import { repo } from '../tenant';
import { guard } from './guard';

/** The patient page: identity, the clinic's own plans and versions, and (only while the patient shares) doses and adherence. */
export const patientDetailRouter = Router();

patientDetailRouter.get('/patients/:id/detail', guard('plans.read'), async (req, res) => {
  const ctx = req.ctx!;
  const id = req.params.id as string;
  const p = await repo(ctx).clinicPatient.findFirst({ where: { id }, include: patientInclude });
  if (!p) {
    await noteIfForeign(req, 'clinicPatient', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  const shared = (await sharingSet(ctx, [p.profileId])).has(p.profileId);
  await auditRequest(req, 'patient.read', { targetType: 'ClinicPatient', targetId: p.id, metadata: { view: 'detail' } });
  res.json(await patientDetail(ctx, p, shared));
});
