import { db } from '../db';
import type { OpsActionKind } from '../generated/client';
import { AdminError } from './errors';

const minutes = (from: Date, now: Date) => Math.max(0, Math.floor((now.getTime() - from.getTime()) / 60_000));

/**
 * Unacknowledged urgent (P0) flags across clinics (PRODUCT_PLAN 7). Only clinic, age, escalation level, the clinic's own phone and
 * after-hours: the Flag text, kind and patient are never selected, so there is nothing here that could leak.
 */
export async function p0Board(now = new Date()) {
  const flags = await db.flag.findMany({
    where: { priority: 'P0', acknowledgedAt: null, resolvedAt: null },
    select: { id: true, clinicId: true, createdAt: true, escalationLevel: true }, orderBy: { createdAt: 'asc' }, take: 200,
  });
  const ids = flags.map((f) => f.id);
  const [clinics, escalations, actions] = await Promise.all([
    db.clinic.findMany({ where: { id: { in: [...new Set(flags.map((f) => f.clinicId))] } }, select: { id: true, name: true, displayName: true, phone: true } }),
    db.opsEscalation.findMany({ where: { flagId: { in: ids } }, select: { flagId: true, afterHours: true } }),
    db.opsAction.findMany({ where: { flagId: { in: ids } }, orderBy: { at: 'desc' } }),
  ]);
  const log = await actionLog();
  return {
    open: flags.map((f) => {
      const c = clinics.find((x) => x.id === f.clinicId);
      const e = escalations.find((x) => x.flagId === f.id);
      const last = actions.find((a) => a.flagId === f.id);
      return {
        flagId: f.id, clinicId: f.clinicId, clinic: c?.name || c?.displayName || '', clinicPhone: c?.phone ?? null,
        ageMinutes: minutes(f.createdAt, now), escalationLevel: f.escalationLevel, onCallRaised: !!e, afterHours: e?.afterHours ?? null,
        lastAction: last ? { kind: last.kind, at: last.at } : null,
      };
    }),
    log,
  };
}

/** The on-call log: who called which clinic, and how it went. */
export async function actionLog(limit = 50) {
  const rows = await db.opsAction.findMany({ orderBy: { at: 'desc' }, take: limit });
  const [clinics, admins] = await Promise.all([
    db.clinic.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.clinicId))] } }, select: { id: true, name: true, displayName: true } }),
    db.adminUser.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.adminId))] } }, select: { id: true, name: true } }),
  ]);
  return rows.map((r) => ({
    id: r.id, flagId: r.flagId, at: r.at, kind: r.kind, note: r.note,
    clinic: clinics.find((c) => c.id === r.clinicId)?.name || clinics.find((c) => c.id === r.clinicId)?.displayName || '',
    by: admins.find((a) => a.id === r.adminId)?.name ?? 'unknown',
  }));
}

export async function logAction(adminId: string, flagId: string, kind: OpsActionKind, note: string) {
  const flag = await db.flag.findFirst({ where: { id: flagId, priority: 'P0' }, select: { clinicId: true } });
  if (!flag) throw new AdminError(404, 'not_found');
  const a = await db.opsAction.create({ data: { flagId, clinicId: flag.clinicId, adminId, kind, note } });
  return { id: a.id, clinicId: flag.clinicId };
}
