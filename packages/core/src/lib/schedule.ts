import type { DoseSlot, Item, ItemType } from '../types';
import { DEFAULT_TZ, hhmmToMinutes, localParts, shiftDate, zonedToUtc } from './zone';

export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;
/** Routines without a duration get reminders for this many days. */
export const ROUTINE_DAYS = 14;

export interface DoseDraft {
  itemId: string;
  scheduledTime: number;
  entry: DoseSlot;
  /** Counts toward adherence. Follow-up reminders do not. */
  tracked: boolean;
  /** What the item is, so the server can group medicines, routines and follow-ups separately. */
  kind: ItemType;
}

const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

/**
 * Every dose or reminder time (UTC epoch ms) for a visit's items, from `startMs` on, strictly after `after`. Pure: used by the browser demo and the server.
 * Slots are wall-clock times in the patient's IANA time zone (default Asia/Kolkata), so they stay put across a daylight-saving change,
 * and the instants are UTC. Weekly and alternate-day items skip the days they do not fall on; every-N-hours items run on the clock from the
 * first dose; "listed, not reminded" items (SOS, as needed, taper) produce nothing.
 */
export function buildDoseDrafts(items: Item[], startMs: number, after: number, tz: string = DEFAULT_TZ): DoseDraft[] {
  const out: DoseDraft[] = [];
  const start = localParts(startMs, tz);
  const at = (dayOffset: number, time: string) => {
    const d = shiftDate(start, dayOffset);
    return zonedToUtc(d.year, d.month, d.day, Math.floor(hhmmToMinutes(time) / 60), hhmmToMinutes(time) % 60, tz);
  };

  for (const it of items) {
    if (it.listedOnly) continue;
    if (it.type === 'followup') {
      if (!it.durationDays) continue;
      const t = at(it.durationDays - 1, it.schedule[0]?.time ?? '09:00');
      if (t > after) out.push({ itemId: it.id, scheduledTime: t, entry: it.schedule[0], tracked: false, kind: 'followup' });
      continue;
    }
    const days = it.durationDays ?? (it.type === 'routine' ? ROUTINE_DAYS : 0);
    const rep = it.repeat;

    if (rep?.kind === 'every_hours') {
      const first = it.schedule[0];
      if (!first || !days) continue;
      const step = rep.hours * HOUR;
      const end = at(days, '00:00');
      let t = at(0, first.time);
      if (t <= after) t += Math.ceil((after - t + 1) / step) * step;
      for (; t < end; t += step) {
        const p = localParts(t, tz);
        out.push({ itemId: it.id, scheduledTime: t, entry: { time: hhmm(p.hour, p.minute), slot: 'custom', food: first.food, qty: first.qty }, tracked: true, kind: it.type });
      }
      continue;
    }

    // Alternate days count from the first day that still has a dose to give, so a plan confirmed after today's last slot starts tomorrow.
    let firstDay = 0;
    if (rep?.kind === 'alternate') {
      while (firstDay < days && !it.schedule.some((e) => at(firstDay, e.time) > after)) firstDay++;
    }
    for (let d = 0; d < days; d++) {
      if (rep?.kind === 'alternate' && (d < firstDay || (d - firstDay) % 2 !== 0)) continue;
      if (rep?.kind === 'weekly' && !rep.days.includes(shiftDate(start, d).weekday)) continue;
      for (const e of it.schedule) {
        const t = at(d, e.time);
        if (t > after) out.push({ itemId: it.id, scheduledTime: t, entry: e, tracked: true, kind: it.type });
      }
    }
  }
  return out.sort((a, b) => a.scheduledTime - b.scheduledTime);
}
