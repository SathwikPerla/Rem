import { fmtLocal, type Lang } from '@rem/core';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
interface Window { open: string; close: string }

export type OpdStatus =
  | { known: false }
  | { known: true; open: true }
  | { known: true; open: false; next: { daysAhead: number; weekday: number; time: string } | null };

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function windowsOf(opdHours: unknown, weekday: number): Window[] {
  if (!opdHours || typeof opdHours !== 'object') return [];
  const raw = (opdHours as Record<string, unknown>)[DAYS[weekday]];
  if (!Array.isArray(raw)) return [];
  return raw.filter((w): w is Window => !!w && typeof w === 'object' && /^\d\d:\d\d$/.test((w as Window).open) && /^\d\d:\d\d$/.test((w as Window).close)).sort((a, b) => minutesOf(a.open) - minutesOf(b.open));
}

/** The clinic's local weekday (0 = Sunday) and minutes since midnight. */
function localClock(timezone: string, now: Date): { weekday: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { weekday: DAYS.indexOf(get('weekday').toLowerCase().slice(0, 3) as (typeof DAYS)[number]), minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

/**
 * Is the clinic in OPD hours right now, in its own time zone? Unknown (no hours set) is reported as unknown so the bot never claims
 * the clinic is open or closed without knowing.
 */
export function opdStatus(clinic: { opdHours: unknown; timezone: string }, now = new Date()): OpdStatus {
  const anyWindow = DAYS.some((_, d) => windowsOf(clinic.opdHours, d).length);
  if (!anyWindow) return { known: false };
  const { weekday, minutes } = localClock(clinic.timezone, now);
  const today = windowsOf(clinic.opdHours, weekday);
  if (today.some((w) => minutesOf(w.open) <= minutes && minutes < minutesOf(w.close))) return { known: true, open: true };
  const later = today.find((w) => minutesOf(w.open) > minutes);
  if (later) return { known: true, open: false, next: { daysAhead: 0, weekday, time: later.open } };
  for (let ahead = 1; ahead <= 7; ahead++) {
    const d = (weekday + ahead) % 7;
    const w = windowsOf(clinic.opdHours, d)[0];
    if (w) return { known: true, open: false, next: { daysAhead: ahead, weekday: d, time: w.open } };
  }
  return { known: true, open: false, next: null };
}

/** The weekday's name in the patient's language, from the platform's locale data (not hand-translated text). */
export const weekdayName = (weekday: number, lang: Lang): string => new Intl.DateTimeFormat(`${lang}-IN`, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + weekday)));

export const localTime = (hhmm: string, lang: Lang) => fmtLocal(hhmm, lang);
