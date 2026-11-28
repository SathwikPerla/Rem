import type { Request } from 'express';
import { lookupHash } from './crypto';
import { db } from './db';
import type { ActorType, Prisma } from './generated/client';

/**
 * Append-only record of who did what (the table refuses UPDATE and DELETE). Ids and counters only: never a patient name,
 * phone number, medicine or message text. Writes are awaited, so an action that must be audited does not happen unaudited.
 */
export interface AuditEntry {
  actorType: ActorType;
  actorId?: string | null;
  clinicId?: string | null;
  /** e.g. auth.login, invite.create, patient.create, visit.confirm, access.denied */
  action: string;
  targetType?: string;
  targetId?: string;
  requestId?: string;
  ipHash?: string;
  metadata?: Prisma.InputJsonObject;
}

export const audit = (e: AuditEntry) =>
  db.auditLog.create({
    data: { actorType: e.actorType, actorId: e.actorId ?? null, clinicId: e.clinicId ?? null, action: e.action, targetType: e.targetType, targetId: e.targetId, requestId: e.requestId, ipHash: e.ipHash, metadata: e.metadata ?? {} },
  });

/** A keyed hash of the caller's address: enough to correlate requests, not to identify a person. */
const ipHashOf = (req: Request) => (req.ip ? lookupHash(`ip:${req.ip}`).slice(0, 16) : undefined);

/** Audit an action taken by the logged-in user of this request. */
export function auditRequest(req: Request, action: string, extra: Pick<AuditEntry, 'targetType' | 'targetId' | 'metadata'> = {}) {
  const ctx = req.ctx;
  return audit({ actorType: 'USER', actorId: ctx?.user.id, clinicId: ctx?.clinic.id, action, requestId: req.requestId, ipHash: ipHashOf(req), ...extra });
}

/** Audit something done by someone who is not logged in yet (a login, an invite accepted). */
export const auditAnonymous = (req: Request, entry: Omit<AuditEntry, 'requestId' | 'ipHash'>) => audit({ ...entry, requestId: req.requestId, ipHash: ipHashOf(req) });
