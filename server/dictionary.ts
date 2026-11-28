import type { Prisma } from './generated/client';
import { db } from './db';

export interface DictEntry { heard: string; correct: string }

const view = (u: { personalDictionary: unknown; shareDictionary: boolean }) => ({ entries: u.personalDictionary as DictEntry[], share: u.shareDictionary });

/** The doctor's taught words and the "help improve Rem's medicine list (anonymous)" choice, which is off until they turn it on. */
export async function readDictionary(userId: string) {
  return view(await db.user.findUniqueOrThrow({ where: { id: userId } }));
}

export async function writeDictionary(userId: string, v: { entries?: DictEntry[]; share?: boolean }) {
  return view(await db.user.update({ where: { id: userId }, data: { ...(v.entries ? { personalDictionary: v.entries as unknown as Prisma.InputJsonValue } : {}), ...(v.share !== undefined ? { shareDictionary: v.share } : {}) } }));
}
