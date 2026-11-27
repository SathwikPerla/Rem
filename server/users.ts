import { db } from './db';
import type { Prisma } from './generated/client';
import type { Ctx } from './policy';

/** The logged-in user's own settings: the target is always the caller, never an id a route passes in. */
export const updateUser = (ctx: Pick<Ctx, 'user'>, data: { name?: string; languageProfile?: string; personalDictionary?: { heard: string; correct: string }[] }) =>
  db.user.update({ where: { id: ctx.user.id }, data: { ...data, personalDictionary: data.personalDictionary as Prisma.InputJsonValue | undefined } });

/** The caller's own clinic. */
export const updateClinicName = (ctx: Pick<Ctx, 'clinic'>, name: string) => db.clinic.update({ where: { id: ctx.clinic.id }, data: { name, displayName: name.slice(0, 30) } });
