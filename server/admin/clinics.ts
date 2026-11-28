import { normalizePhone } from '../crypto';
import { inviteOwner } from '../accounts';
import { db } from '../db';
import type { ClinicStatus, VerificationOutcome } from '../generated/client';
import { AdminError } from './errors';

/** Clinic metadata only: the clinic's own contact details and counts. No patient, no message, no plan. */
const clinicSelect = {
  id: true, name: true, displayName: true, city: true, phone: true, status: true, createdAt: true,
  _count: { select: { patients: true, memberships: true } },
} as const;

type Row = { id: string; name: string; displayName: string; city: string | null; phone: string | null; status: ClinicStatus; createdAt: Date; _count: { patients: number; memberships: number } };

async function decorate(rows: Row[]) {
  const ids = rows.map((r) => r.id);
  const [checks, owners, openInvites] = await Promise.all([
    db.clinicVerification.findMany({ where: { clinicId: { in: ids } }, orderBy: { checkedAt: 'desc' } }),
    db.membership.groupBy({ by: ['clinicId'], where: { clinicId: { in: ids }, role: 'OWNER', status: 'ACTIVE' }, _count: true }),
    db.invite.groupBy({ by: ['clinicId'], where: { clinicId: { in: ids }, role: 'OWNER', acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } }, _count: true }),
  ]);
  return rows.map((r) => {
    const v = checks.find((c) => c.clinicId === r.id);
    return {
      id: r.id, name: r.name || r.displayName, city: r.city, phone: r.phone, status: r.status, createdAt: r.createdAt,
      patients: r._count.patients,
      owners: owners.find((o) => o.clinicId === r.id)?._count ?? 0,
      openInvites: openInvites.find((o) => o.clinicId === r.id)?._count ?? 0,
      verification: v ? { outcome: v.outcome, checkedAt: v.checkedAt, council: v.council, registrationNumber: v.registrationNumber } : null,
    };
  });
}

export async function listClinics(f: { status?: ClinicStatus; q?: string }) {
  const q = f.q?.trim();
  const rows = await db.clinic.findMany({
    where: { ...(f.status ? { status: f.status } : {}), ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { displayName: { contains: q, mode: 'insensitive' } }, { city: { contains: q, mode: 'insensitive' } }] } : {}) },
    select: clinicSelect, orderBy: { createdAt: 'desc' }, take: 200,
  });
  return decorate(rows);
}

export async function getClinic(id: string) {
  const row = await db.clinic.findUnique({ where: { id }, select: clinicSelect });
  if (!row) throw new AdminError(404, 'not_found');
  const [clinic] = await decorate([row]);
  const [verifications, withReminders, failed24h] = await Promise.all([
    db.clinicVerification.findMany({ where: { clinicId: id }, orderBy: { checkedAt: 'desc' }, take: 20 }),
    db.doseEvent.groupBy({ by: ['clinicPatientId'], where: { clinicId: id, status: 'pending' } }),
    db.message.count({ where: { clinicId: id, direction: 'out', status: 'failed', createdAt: { gt: new Date(Date.now() - 86_400_000) } } }),
  ]);
  const admins = await db.adminUser.findMany({ where: { id: { in: [...new Set(verifications.map((v) => v.checkedByAdminId))] } }, select: { id: true, name: true } });
  return {
    ...clinic,
    /** What suspending touches: patients who have reminders running right now (a count only). */
    patientsWithReminders: withReminders.length,
    failedMessages24h: failed24h,
    verifications: verifications.map((v) => ({ id: v.id, outcome: v.outcome, doctorName: v.doctorName, registrationNumber: v.registrationNumber, council: v.council, notes: v.notes, checkedAt: v.checkedAt, checkedBy: admins.find((a) => a.id === v.checkedByAdminId)?.name ?? 'unknown' })),
  };
}

export async function createClinic(i: { name: string; city?: string; phone?: string }) {
  const clinic = await db.clinic.create({ data: { name: i.name, displayName: i.name.slice(0, 30), city: i.city, phone: i.phone, status: 'PENDING' } });
  return clinic.id;
}

/** A human checked the registration number against the council register. Verified moves a pending clinic to active. */
export async function recordVerification(adminId: string, clinicId: string, v: { doctorName: string; registrationNumber: string; council: string; outcome: VerificationOutcome; notes: string }) {
  const clinic = await db.clinic.findUnique({ where: { id: clinicId }, select: { status: true } });
  if (!clinic) throw new AdminError(404, 'not_found');
  await db.$transaction([
    db.clinicVerification.create({ data: { clinicId, checkedByAdminId: adminId, ...v } }),
    ...(v.outcome === 'VERIFIED' && clinic.status === 'PENDING' ? [db.clinic.update({ where: { id: clinicId }, data: { status: 'ACTIVE' } })] : []),
  ]);
  return { activated: v.outcome === 'VERIFIED' && clinic.status === 'PENDING' };
}

/** Invites a doctor to own this clinic (or, with no clinic, to create their own). The token is returned once; only its hash is stored. */
export async function inviteClinicOwner(adminId: string, clinicId: string | null, phone: string) {
  const p = normalizePhone(phone);
  if (!p) throw new AdminError(400, 'bad_phone');
  if (clinicId) {
    const c = await db.clinic.findUnique({ where: { id: clinicId }, select: { status: true } });
    if (!c) throw new AdminError(404, 'not_found');
    if (c.status === 'SUSPENDED' || c.status === 'CLOSED') throw new AdminError(409, 'clinic_not_open');
  }
  const { invite, token } = await inviteOwner({ phone: p, adminId, clinicId: clinicId ?? undefined });
  return { inviteId: invite.id, token, expiresAt: invite.expiresAt };
}

/** Suspend = block the doctors' logins (so no new plans) and keep patients' reminders running (PRODUCT_PLAN 7). */
export async function setClinicStatus(clinicId: string, to: 'SUSPENDED' | 'ACTIVE') {
  const from: ClinicStatus[] = to === 'SUSPENDED' ? ['ACTIVE', 'PENDING'] : ['SUSPENDED'];
  const c = await db.clinic.findUnique({ where: { id: clinicId }, select: { status: true } });
  if (!c) throw new AdminError(404, 'not_found');
  if (!from.includes(c.status)) throw new AdminError(409, 'bad_state');
  await db.clinic.update({ where: { id: clinicId }, data: { status: to } });
  if (to === 'SUSPENDED') await db.authSession.updateMany({ where: { clinicId, revokedAt: null }, data: { revokedAt: new Date() } });
  return { from: c.status, to };
}
