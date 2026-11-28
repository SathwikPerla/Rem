import type { Request } from 'express';
import { auditRequest } from './audit';
import { db } from './db';

const EXISTS = {
  clinicPatient: (id: string) => db.clinicPatient.count({ where: { id } }),
  flag: (id: string) => db.flag.count({ where: { id } }),
  invite: (id: string) => db.invite.count({ where: { id } }),
  membership: (id: string) => db.membership.count({ where: { id } }),
  visit: (id: string) => db.visit.count({ where: { id } }),
  planAction: (id: string) => db.planAction.count({ where: { id } }),
};

/**
 * Call after a clinic-scoped lookup found nothing. If the id does exist, it belongs to another clinic: that is a
 * cross-clinic access attempt, so it is written to the audit log (the caller still answers 404, never revealing which case it was).
 */
export async function noteIfForeign(req: Request, model: keyof typeof EXISTS, id: string): Promise<void> {
  if (await EXISTS[model](id)) await auditRequest(req, 'access.denied', { targetType: model, targetId: id, metadata: { reason: 'other_clinic' } });
}
