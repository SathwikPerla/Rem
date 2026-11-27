import { bareDoctorName, fill, type Lang } from '@rem/core';
import { R } from './bot/lifecycleStrings';
import { hoursLines } from './bot/safety';
import { doctorNameFor } from './bot/sender';
import { decrypt, encrypt, normalizePhone } from './crypto';
import { db } from './db';
import type { Clinic } from './generated/client';
import type { PatientRec } from './people';

/**
 * Away mode (PRODUCT_PLAN 4.2, 8h). While a clinic is away, urgent alerts go to the delegate number (a covering doctor or the clinic phone) with no
 * patient data (escalation.ts), and the bot tells the patient: "Dr X is away until {date}. For urgent problems call {clinic phone} or 108."
 * (fixed strings, in the patient's language; the 108 line always stays first, see bot/safety.ts).
 */

export const isAway = (c: Pick<Clinic, 'awayFrom' | 'awayUntil'>, now = new Date()): boolean =>
  !!c.awayUntil && c.awayUntil > now && (!c.awayFrom || c.awayFrom <= now);

export const delegatePhone = (c: Pick<Clinic, 'awayDelegatePhoneEnc'>): string | null => (c.awayDelegatePhoneEnc ? decrypt(c.awayDelegatePhoneEnc) : null);

export type AwayResult = { ok: true } | { ok: false; error: 'invalid_phone' | 'invalid_dates' };

/** Away dates and the delegate who gets urgent alerts meanwhile. */
export async function setAway(clinicId: string, o: { from?: Date; until: Date; delegatePhone: string }, now = new Date()): Promise<AwayResult> {
  const phone = normalizePhone(o.delegatePhone);
  if (!phone) return { ok: false, error: 'invalid_phone' };
  if (o.until <= now || (o.from && o.from >= o.until)) return { ok: false, error: 'invalid_dates' };
  await db.clinic.update({ where: { id: clinicId }, data: { awayFrom: o.from ?? now, awayUntil: o.until, awayDelegatePhoneEnc: encrypt(phone) } });
  return { ok: true };
}

export const clearAway = (clinicId: string) => db.clinic.update({ where: { id: clinicId }, data: { awayFrom: null, awayUntil: null, awayDelegatePhoneEnc: null } });

const untilText = (d: Date, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short' }).format(d);

/**
 * The line(s) that tell a patient when their message will be seen: the away notice for a clinic that is away, otherwise the honest
 * "clinic is closed, opens at ..." line (nothing at all when the hours are not set).
 */
export async function availabilityLines(targets: PatientRec[], lang: Lang, now: Date): Promise<string[]> {
  const lines: string[] = [];
  for (const t of targets) {
    if (!isAway(t.clinic, now)) {
      lines.push(...hoursLines([t], lang, now));
      continue;
    }
    const v = { doctor: bareDoctorName(await doctorNameFor(t)), date: untilText(t.clinic.awayUntil!, t.clinic.timezone), phone: t.clinic.phone ?? '' };
    lines.push(fill(t.clinic.phone ? R[lang].awayLine : R[lang].awayLineNoPhone, v));
  }
  return lines;
}
