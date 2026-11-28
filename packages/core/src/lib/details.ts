/*
 * Listening mode: the mic hears the whole consultation. Two jobs, both record-only (rule 1: nothing is advised, rule 3: nothing is guessed):
 * pull patient details out of what was said, and decide which sentences may become prescription cards.
 */
import type { PatientDetails } from '../types';

export const emptyDetails = (): PatientDetails => ({ conditions: [], allergies: [] });
export const hasDetails = (d?: PatientDetails) => !!d && (d.age !== undefined || d.weightKg !== undefined || d.heightCm !== undefined || d.conditions.length > 0 || d.allergies.length > 0);

/** Sentences of one utterance. "2.5" stays whole: a break needs a space or the end after the mark. */
export const sentences = (text: string) => text.split(/(?<=[.?!।;])\s+/).map((s) => s.trim()).filter(Boolean);

const QUESTION = /\?$|^(?:do|does|did|are|is|have|has|any|what|how|when|why|can|could|should|will|would|kya|kab|kaise|kitna)\b/i;
const ALLERGY = /allerg|\bnkda\b/i;

/*
 * Speech often arrives as one long line with no punctuation, so each medicine is judged by the words right before it (`lead`) and
 * its own part of the line (`body`), not by the whole utterance.
 */
const ALLERGY_LEAD = /\b(?:allergic to|allergy to|allergies to)(?:\s+\S+\s+(?:and|or))?\s*$/i;
const ALLERGY_BODY = /^\S+(?:\s+\S+)?\s+allerg/i;
const TALK_LEAD = new RegExp(
  '(?:' + [
    "\\b(?:i|we)(?: have| had| was| am|'ve)?(?: been)?(?: also| usually| already| daily)? (?:took|take|taken|taking|had|use|used|using|on)",
    '\\b(?:i|we)',
    '\\b(?:he|she)(?: is| was|\'s)?(?: already)? (?:on|taking|takes|took)',
    '\\b(?:my|his|her) \\w+ (?:is taking|was taking|takes|took)',
    '\\b(?:already|currently|previously|earlier)(?: on| taking| taken| took)?',
    '\\b(?:was|were)(?: on| taking| given| prescribed)',
    '\\b(?:known case|history|h/o|k/c/o)(?: \\S+){0,4}? (?:on|taking)',
    '\\b(?:did|do|are|have|were) you(?: take| taking| on| have| had| taken)?',
    "\\b(?:don'?t|do not|never|no need to|stop|avoid)(?: take| taking| give| giving)?",
  ].join('|') + ')(?:\\s+(?:the|a|an|one|some|tablet|tab|that|your))*\\s*$',
  'i',
);
const TALK_BODY = /\?|\b(?:yesterday|last (?:night|week|month|year)|since (?:\d|last|yesterday|morning)|\d+ (?:din|saal) se|ago|already|was too|didn'?t (?:help|work|suit)|le raha|le rahi|le rahe|leta h|leti h|khaya|liya tha|band kar)/i;

export type MentionVerdict = 'allergy' | 'talk' | null;
/** Is this mention of a medicine an instruction (null), something the patient is allergic to, or talk about it? In doubt it is not an instruction. */
export function mentionVerdict(lead: string, body: string): MentionVerdict {
  if (ALLERGY_LEAD.test(lead) || ALLERGY_BODY.test(body)) return 'allergy';
  return TALK_LEAD.test(lead) || TALK_BODY.test(body) ? 'talk' : null;
}
/** The words at the end of a part that belong to the medicine after it ("... and stop", "since 3 days i took"). */
export const trimNextLead = (part: string) => part.replace(TALK_LEAD, '').replace(ALLERGY_LEAD, '').trim();
/** A line with no medicine in it that may still finish the last card. */
export const isPlainContinuation = (line: string) => !QUESTION.test(line) && !ALLERGY.test(line) && !TALK_BODY.test(line) && !TALK_LEAD.test(line);

const CONDITIONS: [RegExp, string][] = [
  [/\bdiabet(?:es|ic)\b|\bsugar (?:patient|problem)\b|\bt2dm\b/i, 'Diabetes'],
  [/\bhypertensi(?:on|ve)\b|\bhigh (?:bp|blood pressure)\b|\bbp patient\b/i, 'High blood pressure'],
  [/\basthma(?:tic)?\b/i, 'Asthma'],
  [/\b(?:hypo|hyper)?thyroid(?:ism)?\b(?! (?:test|profile|report))/i, 'Thyroid disorder'],
  [/\bheart (?:disease|attack|failure|problem)\b|\bcardiac (?:disease|history)\b/i, 'Heart disease'],
  [/\bkidney (?:disease|failure|problem)\b|\bckd\b/i, 'Kidney disease'],
  [/\bliver (?:disease|problem)\b|\bcirrhosis\b/i, 'Liver disease'],
  [/\btuberculosis\b|\btb (?:patient|history)\b|\bhistory of tb\b/i, 'Tuberculosis'],
  [/\bepilep(?:sy|tic)\b/i, 'Epilepsy'],
  [/\bcopd\b/i, 'COPD'],
  [/\bpregnan(?:t|cy)\b/i, 'Pregnancy'],
];
const FAMILY = /\b(?:family|mother|father|brother|sister|mummy|papa|son|daughter|child|children|wife|husband|beta|beti|maa|bhai|behen|bahen|didi|nana|nani|dada|dadi|pati|patni)\b/i;
/** Said as a "no", or as part of a question to the patient: not a fact. */
const denied = (before: string) => /\b(?:no|not|never|denies|without|nahi|nahin|any|(?:do|did|are|have) you)\b[^,;]{0,40}$/i.test(before);

const NOT_ALLERGEN = new Set(['any', 'no', 'known', 'drug', 'drugs', 'the', 'an', 'a', 'has', 'have', 'having', 'of', 'some', 'his', 'her', 'is', 'your', 'my', 'other']);

function allergiesIn(s: string): string[] {
  if (/\bnkda\b|\bno (?:known )?(?:drug )?allerg(?:y|ies)\b/i.test(s)) return ['None known'];
  const out: string[] = [];
  const to = s.match(/\b(?:allergic to|allergy to|allergies to|allergies are|allergy is|allergies?:)\s+([^.;!?]+)/i);
  if (to && !denied(s.slice(0, to.index))) {
    // Word by word: names joined by "and" or commas. A word followed by an amount is a medicine being prescribed, not an allergen.
    const words = to[1].trim().split(/\s+/);
    for (let i = 0; i < words.length; i++) {
      if (/^(?:the|a|an)$/i.test(words[i])) continue;
      let name = words[i].replace(/,$/, '');
      if (!/^[\p{L}-]{3,}$/u.test(name) || NOT_ALLERGEN.has(name.toLowerCase()) || /^\d/.test(words[i + 1] ?? '')) break;
      if (/^drugs?,?$/i.test(words[i + 1] ?? '')) name += ` ${words[++i].replace(/,$/, '')}`;
      out.push(name);
      if (/^(?:and|,)$/i.test(words[i + 1] ?? '')) i++;
      else if (!words[i].endsWith(',')) break;
    }
  } else if (!to) {
    const before = s.match(/\b([a-z][a-z-]{2,})\s+allergy\b/i);
    if (before && !NOT_ALLERGEN.has(before[1].toLowerCase()) && !denied(s.slice(0, before.index))) out.push(before[1]);
  }
  return out.map((a) => a.charAt(0).toUpperCase() + a.slice(1).toLowerCase());
}

const inRange = (n: number, lo: number, hi: number) => (n >= lo && n <= hi ? n : undefined);

/** Only clearly worded facts are taken. Questions are never read as facts. */
export function extractDetails(text: string): PatientDetails {
  const out = emptyDetails();
  for (const s of sentences(text)) {
    // Without punctuation a long line can hold a question and then facts, so only a "?" or a short question skips it all.
    if (/\?$/.test(s) || (QUESTION.test(s) && s.split(/\s+/).length <= 8) || FAMILY.test(s)) continue;
    const age = s.match(/\b(\d{1,3})[\s-]*(?:years?|yrs?)[\s-]*old\b/i) ?? s.match(/\bage[d]?(?:\s+is)?\s*[:-]?\s*(\d{1,3})\b/i) ?? s.match(/\b(?:age|umar|umr)\s+(\d{1,3})\s*saal\b/i);
    if (age) out.age = inRange(Number(age[1]), 0, 120) ?? out.age;
    const wt = s.match(/\b(?:weight|weighs|wt)(?:\s+is)?\s*[:-]?\s*(\d{1,3}(?:\.\d+)?)\b/i) ?? s.match(/\b(\d{1,3}(?:\.\d+)?)\s*(?:kg|kgs|kilos?|kilograms?)\s+weight\b/i);
    if (wt) out.weightKg = inRange(Number(wt[1]), 1, 300) ?? out.weightKg;
    const cm = s.match(/\bheight(?:\s+is)?\s*[:-]?\s*(\d{2,3})\s*(?:cm|cms|centimet(?:er|re)s?)?\b/i);
    const ft = s.match(/\bheight(?:\s+is)?\s*[:-]?\s*(\d)\s*(?:feet|foot|ft|')\s*(\d{1,2})?/i);
    if (ft) out.heightCm = inRange(Math.round((Number(ft[1]) * 12 + Number(ft[2] ?? 0)) * 2.54), 40, 250) ?? out.heightCm;
    else if (cm) out.heightCm = inRange(Number(cm[1]), 40, 250) ?? out.heightCm;
    out.allergies.push(...allergiesIn(s));
    for (const [re, name] of CONDITIONS) {
      const m = s.match(re);
      if (m && !denied(s.slice(0, m.index))) out.conditions.push(name);
    }
  }
  return mergeDetails(emptyDetails(), out);
}

const union = (a: string[], b: string[]) => {
  const seen = new Map<string, string>();
  for (const x of [...a, ...b]) seen.set(x.trim().toLowerCase(), x.trim());
  seen.delete('');
  return [...seen.values()];
};

/** Newer numbers replace older ones; lists add up. A named allergy removes "None known". */
export function mergeDetails(old: PatientDetails, next: PatientDetails): PatientDetails {
  let allergies = union(old.allergies, next.allergies);
  if (allergies.length > 1) allergies = allergies.filter((a) => a !== 'None known');
  return {
    ...(next.age ?? old.age) !== undefined ? { age: next.age ?? old.age } : {},
    ...(next.weightKg ?? old.weightKg) !== undefined ? { weightKg: next.weightKg ?? old.weightKg } : {},
    ...(next.heightCm ?? old.heightCm) !== undefined ? { heightCm: next.heightCm ?? old.heightCm } : {},
    conditions: union(old.conditions, next.conditions),
    allergies,
  };
}
