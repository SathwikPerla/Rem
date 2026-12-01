import { medLabel, type ConsultNote, type DoseSlot, type DurationUnit, type ExtraLang, type Item } from '@rem/core';
import { env } from '../config';
import type { User, Visit } from '../generated/client';
import { readNotes } from '../healthDetails';
import { patientName, visitItems } from '../helpers';
import type { PatientRec } from '../people';
import { WORDS } from './offered';
import { TranslateError, inScript, sameNumbers, sarvamTranslate } from './sarvam';

/** Test hook: replaces the Sarvam call (tests never reach the network). */
export const translateHook: { call?: (text: string, to: ExtraLang) => Promise<string> } = {};

const cache = new Map<string, string>();
const CACHE_MAX = 1000;

/** The doctor's own words (an advice line, a routine's name) translated and checked. Refused when a number changed or the script is wrong. */
async function translateLine(text: string, lang: ExtraLang): Promise<string> {
  const id = `${lang}\n${text}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const key = env.SARVAM_API_KEY;
  if (!translateHook.call && !key) throw new TranslateError('not_configured', text);
  let out: string;
  try {
    out = translateHook.call ? await translateHook.call(text, lang) : await sarvamTranslate(text, 'en', lang, key!);
  } catch (e) {
    throw new TranslateError(e instanceof TranslateError ? e.reason : 'unavailable', text);
  }
  if (!inScript(out, lang) || !sameNumbers(text, out)) throw new TranslateError('unsafe', text);
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(id, out);
  return out;
}

/** 24-hour "20:30" as "8:30 PM": digits and AM/PM stay as they are in every language. */
const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const DURATION: Record<DurationUnit, 'days' | 'weeks' | 'months'> = { day: 'days', week: 'weeks', month: 'months' };
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
const MEAL = { morning: 'Breakfast', afternoon: 'Lunch', night: 'Dinner' } as const;

/**
 * The hand-sent prescription in a machine-translated language. Same content and order as planShareText. Medicine names, strengths, counts,
 * times and dates never pass through translation: they are set beside fixed words that were translated and checked in advance
 * (words.generated.json). Only free text is translated now. Anything that cannot be translated safely stops the whole message: it is never
 * sent partly in another language (rule 5).
 */
export async function extraShareText(p: PatientRec, visit: Visit, d: User, lang: ExtraLang): Promise<string> {
  const w = WORDS[lang];
  if (!w) throw new TranslateError('not_configured');
  const items = visitItems(visit);
  const notes = readNotes(visit.notesEnc);
  const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const block = (title: string, lines: string[], gap = '\n') => (lines.length ? `*${title}*\n${lines.join(gap)}` : '');

  const when = (e: DoseSlot) => {
    const meal = e.slot === 'morning' || e.slot === 'afternoon' || e.slot === 'night' ? MEAL[e.slot] : null;
    const food = e.food === 'before' ? w.beforeFood : e.food === 'after' ? w.afterFood : '';
    if (e.slot === 'custom') return food;
    if (meal && e.food !== 'any') return w[`${e.food as 'before' | 'after'}${meal}`];
    return [w[e.slot], food].filter(Boolean).join(', ');
  };
  const doseLine = (e: DoseSlot) => `• ${[clock(e.time), when(e), e.qty === undefined ? '' : `${w.tablets}: ${e.qty}`].filter(Boolean).join(' — ')}`;
  const duration = (it: Item) => (it.durationValue === undefined || !it.durationUnit ? [] : [`• ${w[DURATION[it.durationUnit]]}: ${it.durationValue}`]);
  const repeat = (it: Item): string[] => {
    const r = it.repeat;
    if (!r) return [];
    if (r.kind === 'alternate') return [`• ${w.alternate}`];
    if (r.kind === 'weekly') return [`• ${w.weekly}: ${r.days.map((day) => w[DAYS[day]]).join(', ')}`];
    return [`• ${w.everyHours}: ${r.hours}`, ...(it.schedule[0] ? [`• ${w.firstDose}: ${clock(it.schedule[0].time)}`] : [])];
  };

  const medicines = await Promise.all(items.filter((it) => it.type === 'medicine').map(async (it, i) => {
    const listed = it.listedOnly ? [`• ${it.listedOnly === 'as_needed' ? w.asNeeded : w.taper}`] : [];
    const doses = it.listedOnly || it.repeat?.kind === 'every_hours' ? [] : it.schedule.map(doseLine);
    return [`*${i + 1}. ${medLabel(it, 'en')}*`, ...listed, ...(it.listedOnly ? [] : repeat(it)), ...doses, ...duration(it)].join('\n');
  }));

  const routines = await Promise.all(items.filter((it) => it.type === 'routine').map(async (it) => {
    const unit = it.unit === 'minutes' || it.unit === 'hours' || it.unit === 'km' || it.unit === 'steps' ? w[it.unit] : (it.unit ?? '');
    const amount = it.dose === undefined ? '' : unit ? `${unit}: ${it.dose}` : String(it.dose);
    const times = it.schedule.map((e) => [e.slot === 'custom' ? '' : w[e.slot], clock(e.time)].filter(Boolean).join(' '));
    return [`• ${await translateLine(it.name, lang)}`, ...(amount ? [`  ${amount}`] : []), ...repeat(it).map((x) => `  ${x}`), ...(times.length ? [`  ${times.join(', ')}`] : []), ...duration(it).map((x) => `  ${x}`)].join('\n');
  }));

  // A translation the doctor already saw in the read-back is used when it is in the right script and kept every number.
  const said = (group: ConsultNote['group']) => Promise.all(notes.filter((n) => n.group === group).map(async (n) =>
    `• ${n.patientText && inScript(n.patientText, lang) && sameNumbers(n.text, n.patientText) ? n.patientText : await translateLine(cap(n.text), lang)}`));

  const followUps = await Promise.all(items.filter((it) => it.type === 'followup').map(async (it) => [
    ...(it.durationValue === undefined || !it.durationUnit ? [] : [`• ${w.comeBack} — ${w[DURATION[it.durationUnit]]}: ${it.durationValue}`]),
    ...(it.notes ? [`• ${w.bring}: ${await translateLine(it.notes, lang)}`] : []),
  ].join('\n')));

  const date = visit.date.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' });
  return [
    `*${p.clinic.displayName || p.clinic.name}*\n${d.name}\n${w.date}: ${date}`,
    `${patientName(p)},\n${w.greeting}`,
    block(w.medicines, medicines, '\n\n'),
    block(w.eat, await said('eat')),
    block(w.avoid, await said('avoid')),
    block(w.advice, [...(await said('advice')), ...routines]),
    block(w.followUp, followUps.filter(Boolean)),
  ].filter(Boolean).join('\n\n');
}
