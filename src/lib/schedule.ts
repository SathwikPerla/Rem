import type { DoseSlot, Item } from '../types';

export const MIN = 60_000;
export const DAY = 24 * 60 * MIN;
/** Routines without a duration get reminders for this many days. */
export const ROUTINE_DAYS = 14;

export interface DoseDraft {
  itemId: string;
  scheduledTime: number;
  entry: DoseSlot;
  tracked: boolean;
}

const dayStart = (ms: number) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
const hm = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h * 60 + m) * MIN;
};

/** Every dose/reminder time (epoch ms) for a visit's items, from `startMs` on. Pure: used by the browser demo and the server. */
export function buildDoseDrafts(items: Item[], startMs: number, after: number): DoseDraft[] {
  const out: DoseDraft[] = [];
  const base = dayStart(startMs);
  for (const it of items) {
    if (it.type === 'followup') {
      if (!it.durationDays) continue;
      const t = base + (it.durationDays - 1) * DAY + hm(it.schedule[0]?.time ?? '09:00');
      if (t > after) out.push({ itemId: it.id, scheduledTime: t, entry: it.schedule[0], tracked: false });
      continue;
    }
    const days = it.durationDays ?? (it.type === 'routine' ? ROUTINE_DAYS : 0);
    for (let d = 0; d < days; d++) {
      for (const e of it.schedule) {
        const t = base + d * DAY + hm(e.time);
        if (t > after) out.push({ itemId: it.id, scheduledTime: t, entry: e, tracked: true });
      }
    }
  }
  return out.sort((a, b) => a.scheduledTime - b.scheduledTime);
}
