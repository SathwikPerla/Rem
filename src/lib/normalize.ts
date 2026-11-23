import { NUMBER_WORDS, WORD_MAP } from '../data/wordmap';
import type { DictEntry } from '../types';
import { wordsToDigits } from './numbers';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isLatin = (s: string) => /^[\x00-\x7F]+$/.test(s);

function phraseRegex(phrase: string): RegExp {
  const body = esc(phrase.toLowerCase()).replace(/ /g, '\\s+');
  return isLatin(phrase) ? new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, 'gi') : new RegExp(body, 'g');
}

let compiled: [RegExp, string][] | null = null;
function wordRules(): [RegExp, string][] {
  if (!compiled) {
    const pairs: [string, string][] = [];
    for (const [phrases, en] of WORD_MAP) for (const p of phrases) pairs.push([p, en]);
    pairs.sort((a, b) => b[0].length - a[0].length);
    compiled = pairs.map(([p, en]) => [phraseRegex(p), ` ${en} `]);
  }
  return compiled;
}

const UNIT_AHEAD = '(?=\\s+(?:tablets?|days?|weeks?|months?|times|minutes?|after|before))';
let numberRules: [RegExp, string][] | null = null;
function numRules(): [RegExp, string][] {
  if (!numberRules) {
    numberRules = Object.entries(NUMBER_WORDS)
      .sort((a, b) => b[0].length - a[0].length)
      .map(([w, n]) => [
        isLatin(w) ? new RegExp(`(?<![a-z0-9])${esc(w)}${UNIT_AHEAD}`, 'gi') : new RegExp(`${esc(w)}${UNIT_AHEAD}`, 'g'),
        String(n),
      ]);
  }
  return numberRules;
}

/** Replace words the doctor taught ("heard" → "correct"). */
export function applyDictionary(text: string, dict: DictEntry[]): string {
  let out = text;
  for (const d of [...dict].sort((a, b) => b.heard.length - a.heard.length)) {
    if (!d.heard.trim()) continue;
    out = out.replace(phraseRegex(d.heard), () => d.correct);
  }
  return out;
}

/** Word map only: used to show the English meaning under a mixed-language transcript. */
export function toEnglish(text: string): string {
  let out = ' ' + text.toLowerCase() + ' ';
  for (const [re, en] of wordRules()) out = out.replace(re, en);
  for (const [re, n] of numRules()) out = out.replace(re, n);
  return out.replace(/\s+/g, ' ').trim();
}

export function hasNonEnglish(text: string): boolean {
  const plain = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const en = toEnglish(text).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return plain !== en;
}

/** Full normalisation for the parser: lowercase, word map, abbreviations, number words. */
export function normalize(text: string): string {
  let s = ' ' + text.toLowerCase().replace(/[‘’]/g, "'") + ' ';
  s = s.replace(/\bp\.\s?m\.?/g, 'pm').replace(/\ba\.\s?m\.?/g, 'am');
  s = expandSlashDosing(s);
  s = spokenTimes(s);
  s = s.replace(/\b(\d{1,2})\.(\d{2})\s*(am|pm)\b/g, '$1:$2 $3');
  s = s.replace(/\b(\d{1,2})\s*o'?\s*clock\b/g, '$1:00');
  s = s.replace(/\b12\s+noon\b|\bnoon\b/g, '12:00 pm').replace(/\b12\s+midnight\b|\bmidnight\b/g, '12:00 am');
  s = s.replace(/\b1\s*\/\s*2\b|½/g, 'half');
  s = s.replace(/\bfor (a|one) (day|week|month)\b/g, 'for 1 $2');
  s = toEnglish(s);
  s = s.replace(/[‘’]/g, "'");
  s = s.replace(/(\d)([a-z])/g, '$1 $2');
  s = s.replace(/\b(\d{1,2}) (am|pm)\b/g, '$1 $2');
  s = s.replace(/-/g, ' ');
  s = s.replace(/[,;!?]/g, ' ').replace(/\.(?!\d)/g, ' ');
  s = ' ' + s + ' ';
  const abbr: [RegExp, string][] = [
    [/\b(bd|bid|b d)\b/g, 'twice a day'],
    [/\b(tds|tid|t d s)\b/g, 'thrice a day'],
    [/\b(od|o d)\b/g, 'once a day'],
    [/\b(qid|qds)\b/g, '4 times a day'],
    [/\b(hs)\b/g, 'bedtime'],
    [/\bmilligrams?\b/g, 'mg'],
    [/\bmicrograms?\b/g, 'mcg'],
    [/\b(three times|3 times)( a| per)? day\b/g, 'thrice a day'],
    [/\b(two times|2 times)( a| per)? day\b/g, 'twice a day'],
    [/\b(one time|1 time)( a| per)? day\b/g, 'once a day'],
    [/\bbefore (the )?meals?\b/g, 'before food'],
    [/\bafter (the )?meals?\b/g, 'after food'],
    [/\bbefore sleep(ing)?\b|\bbed time\b|\bbefore bed\b/g, 'bedtime'],
    [/\bfollow up\b|\bfollowup\b/g, 'follow up'],
  ];
  for (const [re, r] of abbr) s = s.replace(re, r);
  s = wordsToDigits(s);
  // Spoken "one zero one" dosing, after number words became digits.
  s = s.replace(/(^|\s)([0-2])\s([0-2])\s([0-2])(?:\s([0-2]))?(?=\s|$)/g, (m, lead, a, b, c, d) => (Number(a) + Number(b) + Number(c) + Number(d ?? 0) > 0 ? lead + expandSlashDosing([a, b, c, d].filter((x) => x !== undefined).join('-')) : m));
  s = s.replace(/(?<!\b(?:once|twice|thrice|times|per|1|2|3|4)\s)\b(a|one) (week|month)\b/g, '1 $2');
  return s.replace(/\s+/g, ' ').trim();
}

const HOUR_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const MINUTE_WORDS: Record<string, string> = { "o'clock": '00', oclock: '00', fifteen: '15', thirty: '30', 'forty five': '45', 'forty-five': '45' };

/** "nine thirty pm" → "9:30 pm", "ten o'clock at night" → "10:00 at night". Must run before number words become digits. */
function spokenTimes(s: string): string {
  const hours = Object.keys(HOUR_WORDS).join('|');
  const mins = Object.keys(MINUTE_WORDS).map((m) => m.replace(/ /g, '\\s+')).join('|');
  const re = new RegExp(`\\b(${hours}|\\d{1,2})\\s+(${mins})(?=\\s*(?:am|pm|at night|in the (?:morning|evening|afternoon|night)|at bedtime|night|morning|evening|baje)\\b|\\s*$)`, 'g');
  return s.replace(re, (_, h: string, m: string) => `${HOUR_WORDS[h] ?? h}:${MINUTE_WORDS[m.replace(/\s+/g, ' ')]}`)
    .replace(new RegExp(`\\b(${hours})\\s+o'?\\s*clock\\b`, 'g'), (_, h: string) => `${HOUR_WORDS[h]}:00`);
}

/** Indian "1-0-1" dosing (morning-afternoon-night; 4 parts add evening). */
function expandSlashDosing(s: string): string {
  return s.replace(/\b([0-2](?:\.5)?|½)\s*-\s*([0-2](?:\.5)?|½)\s*-\s*([0-2](?:\.5)?|½)(?:\s*-\s*([0-2](?:\.5)?|½))?\b/g, (m, a, b, c, d) => {
    const parts: string[] = d !== undefined ? [a, b, c, d] : [a, b, c];
    const slots = d !== undefined ? ['morning', 'afternoon', 'evening', 'night'] : ['morning', 'afternoon', 'night'];
    const q = (x: string) => (x === '½' ? '0.5' : x);
    const out = parts.map((p, i) => (Number(q(p)) > 0 ? `${q(p)} tablet ${slots[i]}` : '')).filter(Boolean);
    return out.length ? ` ${out.join(' and ')} ` : m;
  });
}

/** Lowercase, strip punctuation: used for matching command phrases. */
export function plain(text: string): string {
  return text.toLowerCase().replace(/[‘’]/g, "'").replace(/[^\p{L}\p{N}\s':+]/gu, ' ').replace(/\s+/g, ' ').trim();
}
