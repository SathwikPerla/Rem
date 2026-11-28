import { db } from '../db';
import type { DataRequestKind, DataRequestStatus } from '../generated/client';
import { AdminError } from './errors';

const DAY = 86_400_000;
const ACK_DAYS = 2; // 01-features 5.11: acknowledge within 48 hours
const OPEN: DataRequestStatus[] = ['RECEIVED', 'VERIFIED', 'IN_PROGRESS', 'LEGAL_HOLD'];

/**
 * Where a request may go next. An erasure is executed by the worker 48 hours after it is received (retention.ts), so the console may only
 * hold it (LEGAL_HOLD), reject it, or release it back (VERIFIED); it never marks an erasure done itself.
 */
type Moves = Partial<Record<DataRequestStatus, DataRequestStatus[]>>;
const ERASURE_MOVES: Moves = { RECEIVED: ['VERIFIED', 'LEGAL_HOLD', 'REJECTED'], VERIFIED: ['LEGAL_HOLD', 'REJECTED'], LEGAL_HOLD: ['VERIFIED', 'REJECTED'] };
const OTHER_MOVES: Moves = { RECEIVED: ['VERIFIED', 'IN_PROGRESS', 'REJECTED', 'LEGAL_HOLD'], VERIFIED: ['IN_PROGRESS', 'COMPLETED', 'REJECTED', 'LEGAL_HOLD'], IN_PROGRESS: ['COMPLETED', 'REJECTED', 'LEGAL_HOLD'], LEGAL_HOLD: ['IN_PROGRESS', 'COMPLETED', 'REJECTED'] };
const allowed = (kind: DataRequestKind, from: DataRequestStatus) => (kind === 'ERASURE' ? ERASURE_MOVES : OTHER_MOVES)[from] ?? [];

/** Status tracking only. A request row names no patient: the contact and profile ids are never selected. */
export async function listRequests(f: { open?: boolean }, now = new Date()) {
  const rows = await db.dataRequest.findMany({
    where: f.open ? { status: { in: OPEN } } : {},
    select: { id: true, kind: true, channel: true, status: true, receivedAt: true, dueAt: true, completedAt: true, resolutionNote: true, handledByAdminId: true, clinicId: true },
    orderBy: { receivedAt: 'desc' }, take: 200,
  });
  const [clinics, admins] = await Promise.all([
    db.clinic.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.clinicId).filter((x): x is string => !!x))] } }, select: { id: true, name: true, displayName: true } }),
    db.adminUser.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.handledByAdminId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } }),
  ]);
  return rows.map((r) => ({
    id: r.id, kind: r.kind, channel: r.channel, status: r.status, receivedAt: r.receivedAt, dueAt: r.dueAt, completedAt: r.completedAt, note: r.resolutionNote,
    clinic: clinics.find((c) => c.id === r.clinicId)?.name || clinics.find((c) => c.id === r.clinicId)?.displayName || null,
    handledBy: admins.find((a) => a.id === r.handledByAdminId)?.name ?? null,
    ackDueAt: new Date(r.receivedAt.getTime() + ACK_DAYS * DAY),
    overdue: OPEN.includes(r.status) && r.dueAt < now, next: allowed(r.kind, r.status),
  }));
}

export async function setRequestStatus(adminId: string, id: string, to: DataRequestStatus, note?: string) {
  const r = await db.dataRequest.findUnique({ where: { id }, select: { kind: true, status: true } });
  if (!r) throw new AdminError(404, 'not_found');
  if (!allowed(r.kind, r.status).includes(to)) throw new AdminError(409, 'bad_transition');
  const won = await db.dataRequest.updateMany({
    where: { id, status: r.status },
    data: { status: to, handledByAdminId: adminId, ...(note !== undefined ? { resolutionNote: note } : {}), ...(to === 'COMPLETED' || to === 'REJECTED' ? { completedAt: new Date() } : {}) },
  });
  if (!won.count) throw new AdminError(409, 'changed');
  return { kind: r.kind, from: r.status };
}
