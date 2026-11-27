import { inWindow, nextLocalTime } from '@rem/core';

/** Informational messages (a plan change, a stop notice) wait until 08:00 when they would land inside quiet hours (PRODUCT_PLAN 5.3). Returns the earliest send time, or undefined for "now". */
export function quietHold(p: { timezone: string; quietStart: string; quietEnd: string }, now = new Date()): Date | undefined {
  if (!inWindow(now.getTime(), p.timezone, p.quietStart, p.quietEnd)) return undefined;
  return new Date(nextLocalTime(now.getTime(), p.timezone, '08:00'));
}
