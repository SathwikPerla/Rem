import { db } from '../db';
import { AdminError } from './errors';

/** The switches the product knows about. A key not listed here cannot be set. Resolution: clinic override, then global row, then the default. */
export const KNOWN_FLAGS = [
  { key: 'llm_parser', description: 'Server LLM parse of dictation segments the rules left unclear', default: true },
  { key: 'qr_checkin', description: 'Scan-to-connect QR for patients', default: true },
  { key: 'voice_reminders', description: 'Voice-note reminders', default: false },
  { key: 'native_script_stt', description: 'Native-script speech recognition', default: false },
  { key: 'outbound_pause', description: 'Kill switch: hold outbound messages (urgent safety replies excepted)', default: false },
] as const;
export type FlagKey = (typeof KNOWN_FLAGS)[number]['key'];
export const FLAG_KEYS = KNOWN_FLAGS.map((f) => f.key) as [FlagKey, ...FlagKey[]];

/** Is the feature on for this clinic? The seam the product code reads. */
export async function isFeatureEnabled(key: FlagKey, clinicId?: string): Promise<boolean> {
  const rows = await db.featureFlag.findMany({ where: { key, OR: [{ clinicId: null }, ...(clinicId ? [{ clinicId }] : [])] } });
  const own = clinicId ? rows.find((r) => r.clinicId === clinicId) : undefined;
  return own?.enabled ?? rows.find((r) => r.clinicId === null)?.enabled ?? KNOWN_FLAGS.find((f) => f.key === key)!.default;
}

export async function listFlags() {
  const rows = await db.featureFlag.findMany({ where: { key: { in: KNOWN_FLAGS.map((f) => f.key) } }, include: { clinic: { select: { id: true, name: true, displayName: true } } } });
  return KNOWN_FLAGS.map((f) => ({
    key: f.key, description: f.description, default: f.default,
    global: rows.find((r) => r.key === f.key && r.clinicId === null)?.enabled ?? null,
    clinics: rows.filter((r) => r.key === f.key && r.clinicId).map((r) => ({ clinicId: r.clinicId!, clinic: r.clinic?.name || r.clinic?.displayName || '', enabled: r.enabled })),
  }));
}

/** enabled null removes the override (back to the default or the global value). Returns the value before. */
export async function setFlag(key: FlagKey, clinicId: string | null, enabled: boolean | null) {
  if (clinicId && !(await db.clinic.findUnique({ where: { id: clinicId }, select: { id: true } }))) throw new AdminError(404, 'not_found');
  return db.$transaction(async (tx) => {
    const row = await tx.featureFlag.findFirst({ where: { key, clinicId } });
    if (enabled === null) {
      if (row) await tx.featureFlag.delete({ where: { id: row.id } });
    } else if (row) await tx.featureFlag.update({ where: { id: row.id }, data: { enabled } });
    else await tx.featureFlag.create({ data: { key, clinicId, enabled } });
    return row?.enabled ?? null;
  });
}
