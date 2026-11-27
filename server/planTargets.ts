import type { Prisma } from './generated/client';

/** One medicine of one plan: what a doctor's stop or pause is aimed at. Ids only. */
export interface Target { visitId: string; itemId: string }

/** The targets stored on a PlanAction (JSON in the database). */
export const targetsOf = (a: { targets: Prisma.JsonValue }): Target[] => a.targets as unknown as Target[];
