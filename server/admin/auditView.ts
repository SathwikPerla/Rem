import { db } from '../db';
import { redactText } from '../log';

/** Metadata keys are ids and counters by contract; anything else is dropped, and any string is redacted and shortened before it leaves. */
function safeMetadata(m: unknown): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  if (!m || typeof m !== 'object') return out;
  for (const [k, v] of Object.entries(m as Record<string, unknown>)) {
    if (typeof v === 'number' || typeof v === 'boolean' || v === null) out[k] = v;
    else if (typeof v === 'string') out[k] = redactText(v).slice(0, 80);
  }
  return out;
}

export async function listAudit(f: { actorType?: 'USER' | 'ADMIN' | 'SYSTEM' | 'CONTACT'; action?: string; clinicId?: string; before?: bigint; limit: number }) {
  const rows = await db.auditLog.findMany({
    where: { ...(f.actorType ? { actorType: f.actorType } : {}), ...(f.action ? { action: { startsWith: f.action } } : {}), ...(f.clinicId ? { clinicId: f.clinicId } : {}), ...(f.before ? { id: { lt: f.before } } : {}) },
    orderBy: { id: 'desc' }, take: f.limit + 1,
  });
  const page = rows.slice(0, f.limit);
  const [admins, clinics] = await Promise.all([
    db.adminUser.findMany({ where: { id: { in: page.filter((r) => r.actorType === 'ADMIN' && r.actorId).map((r) => r.actorId!) } }, select: { id: true, email: true } }),
    db.clinic.findMany({ where: { id: { in: [...new Set(page.map((r) => r.clinicId).filter((x): x is string => !!x))] } }, select: { id: true, name: true, displayName: true } }),
  ]);
  return {
    rows: page.map((r) => ({
      id: String(r.id), at: r.at, actorType: r.actorType,
      // A USER or CONTACT actor is shown as its opaque id only (no name, no phone).
      actor: r.actorType === 'ADMIN' ? (admins.find((a) => a.id === r.actorId)?.email ?? r.actorId) : r.actorId,
      clinic: clinics.find((c) => c.id === r.clinicId)?.name || clinics.find((c) => c.id === r.clinicId)?.displayName || null,
      clinicId: r.clinicId, action: r.action, targetType: r.targetType, targetId: r.targetId, metadata: safeMetadata(r.metadata),
    })),
    next: rows.length > f.limit ? String(page[page.length - 1].id) : null,
  };
}
