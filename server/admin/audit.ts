import type { Request } from 'express';
import { audit } from '../audit';
import { lookupHash } from '../crypto';
import type { Prisma } from '../generated/client';

/** Every console action writes an AuditLog row (actorType ADMIN). Ids and counters only; reasons are short staff notes, never patient detail. */
export function auditAdmin(req: Request, action: string, extra: { clinicId?: string; targetType?: string; targetId?: string; metadata?: Prisma.InputJsonObject } = {}) {
  return audit({
    actorType: 'ADMIN', actorId: req.admin?.id, requestId: req.requestId, ipHash: req.ip ? lookupHash(`ip:${req.ip}`).slice(0, 16) : undefined,
    action: `admin.${action}`, ...extra,
  });
}
