import { db } from '../db';
import type { AdminRole } from '../generated/client';
import { AdminError } from './errors';

export const listAdmins = () =>
  db.adminUser.findMany({ select: { id: true, email: true, name: true, role: true, active: true, lastLoginAt: true, createdAt: true }, orderBy: { createdAt: 'asc' } });

export async function createAdmin(i: { email: string; name: string; role: AdminRole }) {
  const email = i.email.toLowerCase();
  if (await db.adminUser.findUnique({ where: { email }, select: { id: true } })) throw new AdminError(409, 'exists');
  return (await db.adminUser.create({ data: { email, name: i.name, role: i.role } })).id;
}

/**
 * Role and active flag. Only a SUPER_ADMIN gets here, and not for their own row, so at least one active SUPER_ADMIN (the caller) always remains.
 * Deactivating takes effect on the next request: access is checked against this table every time.
 */
export async function updateAdmin(actorId: string, id: string, patch: { role?: AdminRole; active?: boolean }) {
  if (id === actorId) throw new AdminError(409, 'not_yourself');
  const target = await db.adminUser.findUnique({ where: { id } });
  if (!target) throw new AdminError(404, 'not_found');
  await db.adminUser.update({ where: { id }, data: patch });
  return { role: target.role, active: target.active };
}
