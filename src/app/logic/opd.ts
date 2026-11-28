import type { OpdHours, Weekday } from '../client';

export const WEEKDAYS: { key: Weekday; label: string }[] = [
  { key: 'mon', label: 'Monday' }, { key: 'tue', label: 'Tuesday' }, { key: 'wed', label: 'Wednesday' }, { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' }, { key: 'sat', label: 'Saturday' }, { key: 'sun', label: 'Sunday' },
];

export const DEFAULT_WINDOW = { open: '09:00', close: '13:00' };

/** The same rules the server enforces: at most three windows a day, each closing after it opens, none overlapping, at least one window. Returns the problem, or null. */
export function opdProblem(h: OpdHours): string | null {
  let any = false;
  for (const { key, label } of WEEKDAYS) {
    const w = [...(h[key] ?? [])].sort((a, b) => a.open.localeCompare(b.open));
    if (w.length > 3) return `${label}: at most three time ranges.`;
    for (let i = 0; i < w.length; i++) {
      if (!/^\d\d:\d\d$/.test(w[i].open) || !/^\d\d:\d\d$/.test(w[i].close)) return `${label}: enter both times.`;
      if (w[i].open >= w[i].close) return `${label}: closing time must be after opening time.`;
      if (i > 0 && w[i].open < w[i - 1].close) return `${label}: time ranges overlap.`;
      any = true;
    }
  }
  return any ? null : 'Add the hours your clinic is open on at least one day.';
}

export const copyToWeekdays = (h: OpdHours, from: Weekday): OpdHours => {
  const src = h[from] ?? [];
  const out: OpdHours = { ...h };
  for (const d of ['mon', 'tue', 'wed', 'thu', 'fri'] as Weekday[]) out[d] = src.map((w) => ({ ...w }));
  return out;
};

export const TIMEZONES = ['Asia/Kolkata'] as const;
