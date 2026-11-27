/**
 * Time zone arithmetic on the platform's IANA database (`Intl`), so there is no dependency and no reliance on the machine's own zone
 * (PRODUCT_PLAN 11.4). Every instant is a UTC epoch in milliseconds; a "local" time is wall-clock time in a named zone such as Asia/Kolkata.
 * Nothing in here reads the machine's time zone setting or the host's local time.
 */

/** Rem's pilot is in India; a patient's zone defaults to this. */
export const DEFAULT_TZ = 'Asia/Kolkata';

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday */
  weekday: number;
}

const formats = new Map<string, Intl.DateTimeFormat>();
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formats.set(tz, f);
  }
  return f;
}

/** Is this a zone name the platform knows? (`new Intl.DateTimeFormat` throws for an unknown one.) */
export function isValidTimeZone(tz: string): boolean {
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock fields of an instant in a zone. */
export function localParts(ms: number, tz: string = DEFAULT_TZ): LocalParts {
  const out: Record<string, number> = {};
  let weekday = 0;
  for (const p of formatter(tz).formatToParts(new Date(ms))) {
    if (p.type === 'weekday') weekday = WEEKDAYS.indexOf(p.value);
    else if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return { year: out.year, month: out.month, day: out.day, hour: out.hour === 24 ? 0 : out.hour, minute: out.minute, second: out.second, weekday };
}

/** Local wall-clock minus UTC, in ms, at that instant (+19 800 000 for IST). */
export function offsetMs(ms: number, tz: string = DEFAULT_TZ): number {
  const p = localParts(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** The UTC instant at which a zone's wall clock reads this date and time. In a daylight-saving gap the clock moves forward; an ambiguous time takes the first occurrence. */
export function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, tz: string = DEFAULT_TZ): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let utc = guess - offsetMs(guess, tz);
  const second = offsetMs(utc, tz);
  if (guess - second !== utc) utc = guess - second; // the guess crossed a daylight-saving change
  return utc;
}

/** Midnight (start of the local day) containing this instant, as a UTC instant. */
export function startOfLocalDay(ms: number, tz: string = DEFAULT_TZ): number {
  const p = localParts(ms, tz);
  return zonedToUtc(p.year, p.month, p.day, 0, 0, tz);
}

/** The local calendar date shifted by whole days (calendar arithmetic, so a day is a day across a daylight-saving change). */
export function shiftDate(p: Pick<LocalParts, 'year' | 'month' | 'day'>, days: number): { year: number; month: number; day: number; weekday: number } {
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: d.getUTCDay() };
}

/** "HH:mm" to minutes since midnight. */
export const hhmmToMinutes = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Minutes since local midnight. */
export function localMinutes(ms: number, tz: string = DEFAULT_TZ): number {
  const p = localParts(ms, tz);
  return p.hour * 60 + p.minute;
}

/** Is the local time inside a window that may wrap midnight (22:00 to 07:00)? The start is inside, the end is not. */
export function inWindow(ms: number, tz: string, start: string, end: string): boolean {
  const m = localMinutes(ms, tz);
  const s = hhmmToMinutes(start);
  const e = hhmmToMinutes(end);
  if (s === e) return false;
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** The first instant at or after `ms` whose local time is `hhmm` (e.g. the next 08:00). */
export function nextLocalTime(ms: number, tz: string, hhmm: string): number {
  const p = localParts(ms, tz);
  const [h, m] = [Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5))];
  const today = zonedToUtc(p.year, p.month, p.day, h, m, tz);
  if (today >= ms) return today;
  const n = shiftDate(p, 1);
  return zonedToUtc(n.year, n.month, n.day, h, m, tz);
}
