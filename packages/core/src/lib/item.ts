import type { DoseSlot, DurationUnit, Food, Item, ItemType, Repeat, Slot } from '../types';
import { numberToWords } from './numbers';

/** `crypto.randomUUID` exists in browsers and Node 19+; the fallback only covers very old runtimes. */
const webCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
export const uid = () => webCrypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36);

/** Default dose times from the spec. "Before lunch" and "before dinner" are 30 minutes before the meal time. */
export function slotTime(slot: Slot, food: Food): string {
  switch (slot) {
    case 'morning': return food === 'before' ? '07:30' : '08:00';
    case 'afternoon': return food === 'before' ? '13:00' : '13:30';
    case 'evening': return '18:00';
    case 'night': return food === 'before' ? '20:00' : '20:30';
    case 'bedtime': return '22:00';
    default: return '08:00';
  }
}

export function slotFromTime(time: string): Slot {
  const h = Number(time.split(':')[0]);
  if (h < 11) return 'morning';
  if (h < 16) return 'afternoon';
  if (h < 19) return 'evening';
  if (h < 22) return 'night';
  return 'bedtime';
}

export function fmt12(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${ap}`;
}

export function fmt12Short(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hh}:${String(m).padStart(2, '0')} ${ap}` : `${hh} ${ap}`;
}

/** "9 pm" / "9:15 am" / "21:00" → "21:00" */
export function parseClock(text: string): string | undefined {
  const m = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/);
  if (m) {
    let h = Number(m[1]) % 12;
    if (m[3] === 'pm') h += 12;
    const min = Number(m[2] ?? 0);
    if (h > 23 || min > 59) return undefined;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  const m24 = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  return m24 ? `${m24[1].padStart(2, '0')}:${m24[2]}` : undefined;
}

export function newItem(type: ItemType, name = ''): Item {
  return {
    id: uid(), type, name, times: [], food: 'any', confidence: 1, flags: [],
    schedule: [], uncertain: [], nameState: 'ok', candidates: [],
  };
}

export function durationDays(value: number, unit: DurationUnit): number {
  return Math.round(value * (unit === 'month' ? 30 : unit === 'week' ? 7 : 1));
}

/** Recompute the derived fields (times, food, quantity, durationDays, flags). */
export function syncItem(item: Item): Item {
  const it = { ...item };
  it.schedule = [...it.schedule].sort((a, b) => a.time.localeCompare(b.time));
  it.times = it.schedule.map((s) => s.time);
  const foods = new Set(it.schedule.map((s) => s.food));
  it.food = foods.size === 1 ? [...foods][0] : 'any';
  const qtys = new Set(it.schedule.map((s) => s.qty));
  it.quantity = qtys.size === 1 ? [...qtys][0] : undefined;
  it.durationDays = it.durationValue !== undefined && it.durationUnit ? durationDays(it.durationValue, it.durationUnit) : undefined;
  it.flags = computeFlags(it);
  return it;
}

export function computeFlags(it: Item): string[] {
  const f: string[] = [];
  if (it.nameState === 'unknown') f.push('unknown_name');
  if (it.nameState === 'ambiguous') f.push('ambiguous_name');
  if (it.unsupported) f.push('unsupported_schedule');
  if (it.repeat?.kind === 'weekly' && !it.repeat.days.length) f.push('missing:days');
  if (it.type === 'medicine') {
    if (it.dose === undefined) f.push('missing:dose');
    if (!it.schedule.length && !it.listedOnly) f.push('missing:times');
    if (it.durationValue === undefined && !it.listedOnly) f.push('missing:duration');
  }
  if (it.type === 'followup' && it.durationValue === undefined) f.push('missing:duration');
  if (it.freq && it.schedule.length && it.schedule.length !== it.freq) f.push('freq_mismatch');
  for (const u of it.uncertain) f.push('uncertain:' + u);
  return f;
}

export type Status = 'green' | 'yellow' | 'red';
export function itemStatus(it: Item): Status {
  if (it.flags.some((f) => f === 'unknown_name' || f === 'unsupported_schedule' || f.startsWith('missing:'))) return 'red';
  if (it.flags.length) return 'yellow';
  return 'green';
}

export function fieldIsUnclear(it: Item, field: string): boolean {
  return it.uncertain.includes(field) || (field === 'dose' && it.uncertain.includes('dose_high')) || it.flags.includes('missing:' + field) || (field === 'times' && it.flags.includes('freq_mismatch'));
}

// ---------- English phrasing (doctor side) ----------

const MEAL: Partial<Record<Slot, string>> = { morning: 'breakfast', afternoon: 'lunch', night: 'dinner' };

export function slotPhraseEn(e: DoseSlot): string {
  const meal = MEAL[e.slot];
  let p: string;
  if (meal && e.food !== 'any') p = `${e.food} ${meal}`;
  else if (e.slot === 'morning') p = 'in the morning';
  else if (e.slot === 'afternoon') p = 'in the afternoon';
  else if (e.slot === 'evening') p = 'in the evening';
  else if (e.slot === 'night') p = 'at night';
  else if (e.slot === 'bedtime') p = 'at bedtime';
  else p = `at ${fmt12Short(e.time)}`;
  if (!meal && e.food !== 'any') p += ` ${e.food} food`;
  if (e.slot !== 'custom' && e.time !== slotTime(e.slot, e.food)) p += ` at ${fmt12Short(e.time)}`;
  return p;
}

/** Card chip: "8:00 AM after breakfast" */
export function chipText(e: DoseSlot): string {
  const meal = MEAL[e.slot];
  const rel = meal && e.food !== 'any' ? ` ${e.food} ${meal}` : e.food !== 'any' ? ` ${e.food} food` : e.slot === 'bedtime' ? ' bedtime' : '';
  return `${fmt12(e.time)}${rel}`;
}

export function durationText(value?: number, unit?: DurationUnit): string {
  if (value === undefined || !unit) return '';
  return `${value} ${unit}${value === 1 ? '' : 's'}`;
}

export function unitWord(unit?: string, value?: number): string {
  if (!unit || unit === 'mg') return 'milligram';
  if (unit === 'mcg') return 'microgram';
  if (unit === 'units') return value === 1 ? 'unit' : 'units';
  if (unit === 'minutes') return value === 1 ? 'minute' : 'minutes';
  return unit;
}

/** For doses, always say the number as digits and words: "500, five hundred milligram". */
export function doseSpoken(it: Item): string {
  if (it.dose === undefined) return '';
  return `${it.dose}, ${numberToWords(it.dose)} ${unitWord(it.unit, it.dose)}`;
}

const EVERY: Record<Slot, string> = {
  morning: 'every morning', afternoon: 'every afternoon', evening: 'every evening',
  night: 'every night', bedtime: 'at bedtime', custom: '',
};

function joinAnd(parts: string[]): string {
  if (parts.length <= 1) return parts.join('');
  return parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1];
}

const DAY_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "every Monday and Thursday", "every other day", "every 8 hours": how a schedule other than daily is read back. */
export function repeatPhraseEn(r?: Repeat): string {
  if (!r) return '';
  if (r.kind === 'alternate') return 'every other day';
  if (r.kind === 'every_hours') return `every ${r.hours} hours`;
  return r.days.length ? `every ${joinAnd(r.days.map((d) => DAY_EN[d]))}` : 'once a week';
}

/** One read-back sentence per item. Fixed template, never free text. */
export function itemSentence(it: Item): string {
  if (it.type === 'medicine' && it.listedOnly) {
    const how = it.listedOnly === 'as_needed' ? 'only when needed' : 'tapering, as the doctor said';
    return [`${it.name} ${doseSpoken(it)}`.trim(), how, durationText(it.durationValue, it.durationUnit), 'no reminders'].filter(Boolean).join(', ') + '.';
  }
  if (it.type === 'medicine' && it.repeat?.kind === 'every_hours') {
    const first = it.schedule[0] ? `first dose at ${fmt12Short(it.schedule[0].time)}` : '';
    return [`${it.name} ${doseSpoken(it)}`.trim(), repeatPhraseEn(it.repeat), first, durationText(it.durationValue, it.durationUnit)].filter(Boolean).join(', ') + '.';
  }
  if (it.type === 'medicine') {
    const qtys = it.schedule.map((s) => s.qty);
    const showQty = qtys.some((q) => q !== undefined && q !== 1) || new Set(qtys).size > 1;
    const when = joinAnd(it.schedule.map((s) => (showQty && s.qty !== undefined ? `${s.qty} ${s.qty === 1 ? 'tablet' : 'tablets'} ` : '') + slotPhraseEn(s)));
    const parts = [`${it.name} ${doseSpoken(it)}`.trim(), repeatPhraseEn(it.repeat), when, durationText(it.durationValue, it.durationUnit)].filter(Boolean);
    return parts.join(', ') + '.';
  }
  if (it.type === 'routine') {
    const amount = it.dose !== undefined ? ` ${it.dose} ${unitWord(it.unit, it.dose)}` : '';
    const when = joinAnd(it.schedule.map((s) => (s.slot === 'custom' ? `at ${fmt12Short(s.time)}` : EVERY[s.slot])));
    const dur = it.durationValue !== undefined ? `, for ${durationText(it.durationValue, it.durationUnit)}` : '';
    const noReminder = it.schedule.length ? '' : ', no reminder';
    const rep = repeatPhraseEn(it.repeat);
    return `${it.name}${amount}${rep ? ' ' + rep : ''}${when ? ' ' + when : ''}${it.notes ? ', ' + it.notes : ''}${dur}${noReminder}.`;
  }
  const dur = durationText(it.durationValue, it.durationUnit);
  return `Come back in ${dur || 'an unknown time'}${it.notes ? ' with ' + it.notes : ''}, reminder one day before.`;
}

export function plural(n: number, w: string): string {
  return `${n} ${w}${n === 1 ? '' : 's'}`;
}

export function readbackText(items: Item[], recipients = ''): string {
  const meds = items.filter((i) => i.type === 'medicine');
  const routines = items.filter((i) => i.type === 'routine');
  const fus = items.filter((i) => i.type === 'followup');
  const counts = [
    meds.length ? plural(meds.length, 'medicine') : '',
    routines.length ? plural(routines.length, 'routine') : '',
    fus.length ? plural(fus.length, 'follow-up') : '',
  ].filter(Boolean);
  const ordered = [...meds, ...routines, ...fus];
  return `I heard ${joinAnd(counts) || 'nothing'}. ${ordered.map(itemSentence).join(' ')}${recipients ? ' ' + recipients : ''} Say confirm, or tell me what to change.`;
}
