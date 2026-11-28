import { Router } from 'express';
import { noteIfForeign } from '../access';
import { auditRequest } from '../audit';
import { hasOptIn } from '../connect';
import { patientView } from '../helpers';
import { patientInclude } from '../people';
import { repo } from '../tenant';
import { guard } from './guard';
import { readDetails } from '../healthDetails';

export const rxRouter = Router();

/**
 * Opening a patient on the prescription screen: the header the doctor dictates against (name, full number, language, consent, partner)
 * and whether an opt-in is already recorded. The full number is shown to the doctor only here and on the read-back, so opening it is audited.
 */
rxRouter.get('/patients/:id/rx-header', guard('visit.create'), async (req, res) => {
  const id = req.params.id as string;
  const p = await repo(req.ctx!).clinicPatient.findFirst({ where: { id, archivedAt: null }, include: patientInclude });
  if (!p) {
    await noteIfForeign(req, 'clinicPatient', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  await auditRequest(req, 'patient.rx_open', { targetType: 'ClinicPatient', targetId: p.id, metadata: { phoneRevealed: true } });
  res.json({ patient: patientView(p), optedIn: hasOptIn(p), details: readDetails(p.detailsEnc) });
});
