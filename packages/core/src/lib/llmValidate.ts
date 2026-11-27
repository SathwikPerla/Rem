import { defaultUnit } from '../data/medicines';
import type { Item } from '../types';
import { key, matchMedicine, titleCase } from './fuzzy';
import { newItem, slotTime, syncItem } from './item';
import { LlmOutput } from './llmSchema';
import type { ParseOutput } from './parser';
import { proposalFor } from './parser';

const wholeWord = (hay: string, needle: string) => needle.length >= 3 && new RegExp(`(^| )${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`).test(hay);
const numbersIn = (s: string) => new Set((s.match(/\d+(?:\.\d+)?/g) ?? []).map(Number));

/**
 * LLM output is untrusted (rule 1): it must pass Zod, every item must be named in the transcript, and
 * every number must appear in what was spoken. Anything not backed by the transcript becomes
 * "uncertain" (yellow) or the item is dropped. Names go through the same matcher as the rule parser.
 */
export function validateLlmOutput(raw: unknown, transcript: string, normalized: string, custom: string[]): ParseOutput | null {
  const parsed = LlmOutput.safeParse(raw);
  if (!parsed.success) return null;
  const hay = key(transcript + ' ' + normalized);
  const spoken = numbersIn(transcript + ' ' + normalized);
  const items: Item[] = [];
  const indexMap = new Map<number, number>();
  const extra: { itemIndex: number; field: string; reason: string }[] = [];
  parsed.data.items.forEach((li, idx) => {
    const heardKey = key(li.heard);
    if (!wholeWord(hay, heardKey)) return;
    const name = li.type === 'followup' ? 'Follow-up visit' : li.type === 'routine' ? titleCase(li.heard) : titleCase(li.name);
    let it = newItem(li.type, name);
    if (li.type === 'medicine') {
      const m = matchMedicine(li.heard, custom);
      if (m.kind === 'exact') {
        it.name = m.generic;
        it.brand = m.brand;
      } else if (m.kind === 'options') {
        it.name = m.options[0];
        it.nameState = 'ambiguous';
        it.candidates = m.options;
        it.heardAs = li.heard;
      } else {
        it.nameState = 'unknown';
        it.heardAs = li.heard;
        it.name = titleCase(li.heard);
      }
    }
    const unverified = (n: number | null | undefined) => n !== null && n !== undefined && !spoken.has(n);
    const here = items.length;
    if (li.dose !== null) {
      it.dose = li.dose;
      it.unit = li.unit ?? (li.type === 'medicine' ? defaultUnit(it.name) : undefined);
      if (unverified(li.dose)) extra.push({ itemIndex: idx, field: 'dose', reason: 'number not in transcript' });
    }
    it.schedule = li.times
      .filter((t) => /^\d{1,2}:\d{2}$/.test(t.time))
      .map((t) => ({ slot: t.slot, food: t.food, time: t.slot === 'custom' ? t.time.padStart(5, '0') : slotTime(t.slot, t.food), qty: t.quantity ?? undefined }));
    if (li.times.some((t) => unverified(t.quantity))) extra.push({ itemIndex: idx, field: 'dose', reason: 'quantity not in transcript' });
    if (li.type === 'followup') it.schedule = [{ time: '09:00', slot: 'morning', food: 'any' }];
    if (li.durationValue !== null && li.durationUnit) {
      it.durationValue = li.durationValue;
      it.durationUnit = li.durationUnit;
      if (unverified(li.durationValue)) extra.push({ itemIndex: idx, field: 'duration', reason: 'number not in transcript' });
    }
    if (li.freq) {
      it.freq = li.freq;
      if (it.schedule.length !== li.freq) it.proposal = proposalFor(li.freq, it.schedule[0]?.food ?? 'any', it.schedule[0]?.qty);
    }
    // Notes reach patient messages: keep them only if the words were spoken.
    if (li.notes && key(li.notes).split(' ').every((w) => hay.includes(w))) it.notes = li.notes;
    indexMap.set(idx, here);
    it = syncItem(it);
    items.push(it);
  });
  const uncertain = [...parsed.data.uncertain, ...extra]
    .filter((u) => indexMap.has(u.itemIndex))
    .map((u) => ({ ...u, itemIndex: indexMap.get(u.itemIndex)! }));
  return { items, uncertain, segments: items.map(() => ''), prefix: '' };
}
