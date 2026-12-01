/**
 * Translates server/share/words.ts into every extra language with Sarvam and writes server/share/words.generated.json.
 * Run `npm run share-words` (needs SARVAM_API_KEY); `npm run share-words -- bn gu` redoes only those languages.
 * It checks each answer (right script, no numbers added, look-alike phrases stay different) and translates the food-timing phrases back to
 * English, so a "before" that came out as "after" is reported. A language that fails a check is not written.
 */
import { loadDotEnv } from '../dbDefaults';
import { readFileSync, writeFileSync } from 'node:fs';
import { EXTRA_LANGS, LANGUAGES, isExtraLang, type ExtraLang } from '@rem/core';
import { inScript, sameNumbers, sarvamTranslate } from '../share/sarvam';
import { SHARE_WORDS, type ShareWord } from '../share/words';

loadDotEnv();
const FILE = new URL('../share/words.generated.json', import.meta.url);
const key = process.env.SARVAM_API_KEY;
if (!key) throw new Error('SARVAM_API_KEY is not set');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function tr(text: string, from: ExtraLang | 'en', to: ExtraLang | 'en'): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await sarvamTranslate(text, from, to, key!, 30_000);
    } catch (e) {
      if (attempt >= 8) throw e;
      await sleep(3000 * attempt);
    }
  }
}

/** Phrases that must never come out the same as each other. */
const DISTINCT: ShareWord[][] = [
  ['beforeBreakfast', 'afterBreakfast', 'beforeLunch', 'afterLunch', 'beforeDinner', 'afterDinner', 'beforeFood', 'afterFood'],
  ['morning', 'afternoon', 'evening', 'night'],
  ['days', 'weeks', 'months', 'tablets'],
  ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
  ['eat', 'avoid'],
];
/** What the translation back to English must (and must not) say. */
const BACK: [ShareWord, RegExp, RegExp?][] = [
  ['beforeBreakfast', /before.*(breakfast|morning meal)|(breakfast|morning meal).*before/i, /\bafter\b/i],
  ['afterBreakfast', /after.*(breakfast|morning meal)|(breakfast|morning meal).*after/i, /\bbefore\b/i],
  ['beforeLunch', /before.*(lunch|noon|midday|afternoon)/i, /\bafter\b(?!noon)/i],
  ['afterLunch', /after.*(lunch|noon|midday|afternoon)/i, /\bbefore\b/i],
  ['beforeDinner', /before.*(dinner|supper|night|evening)/i, /\bafter\b/i],
  ['afterDinner', /after.*(dinner|supper|night|evening)/i, /\bbefore\b/i],
  ['beforeFood', /before|prior|empty stomach/i, /\bafter\b/i],
  ['afterFood', /after|following|post/i, /\bbefore\b/i],
  ['days', /day/i], ['weeks', /week/i], ['months', /month/i],
  ['avoid', /avoid|not|abstain|refrain|stay away|give up|shun|forbid|prohibit/i],
];

/** Clearer English for phrases some languages blur: tried only when the plain wording fails a check. The checks stay the same. */
const OTHER_WORDING: Partial<Record<ShareWord, string[]>> = {
  beforeLunch: ['Before the midday meal', 'Before the meal at noon'],
  afterLunch: ['After the midday meal', 'After the meal at noon'],
  beforeDinner: ['Before the night meal', 'Before the meal eaten at night'],
  afterDinner: ['After the night meal', 'After the meal eaten at night'],
  beforeBreakfast: ['Before the morning meal'],
  afterBreakfast: ['After the morning meal'],
  avoid: ['Do not eat or do these things', 'Things you must not eat or do'],
  weeks: ['How many weeks'],
  months: ['How many months'],
  afternoon: ['In the early afternoon', 'At midday'],
  thursday: ['The day Thursday'],
  friday: ['The day Friday'],
};

const only = process.argv.slice(2).filter(isExtraLang);
const out: Partial<Record<ExtraLang, Record<ShareWord, string>>> = (() => {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8'));
  } catch {
    return {};
  }
})();

for (const lang of only.length ? only : EXTRA_LANGS) {
  const words = {} as Record<ShareWord, string>;
  const problems: string[] = [];
  /** What is wrong with one translation, or nothing. */
  const check = async (k: ShareWord, en: string, t: string): Promise<string[]> => {
    const found: string[] = [];
    if (!inScript(t, lang)) found.push(`${k}: not in the expected script: ${t}`);
    if (!sameNumbers(en, t)) found.push(`${k}: a number appeared: ${t}`);
    for (const group of DISTINCT) {
      const twin = group.includes(k) ? group.find((o) => o !== k && words[o] === t) : undefined;
      if (twin) found.push(`${k} and ${twin} came out the same: ${t}`);
    }
    const rule = BACK.find(([key]) => key === k);
    if (rule && !found.length) {
      const back = await tr(t, lang, 'en');
      if (!rule[1].test(back) || rule[2]?.test(back)) found.push(`${k}: "${t}" translates back as "${back}"`);
      await sleep(250);
    }
    return found;
  };
  for (const [k, en] of Object.entries(SHARE_WORDS) as [ShareWord, string][]) {
    let first: string[] = [];
    for (const wording of [en, ...(OTHER_WORDING[k] ?? [])]) {
      const t = (await tr(`${wording}`, 'en', lang)).replace(/[\s.।॥᱾᱿:꯫۔]+$/u, '');
      await sleep(250);
      const found = await check(k, wording, t);
      if (!found.length) {
        words[k] = t;
        first = [];
        break;
      }
      if (!first.length) first = found;
    }
    problems.push(...first);
  }
  if (problems.length) {
    delete out[lang];
    console.log(`${lang} ${LANGUAGES[lang].en}: NOT written\n  ${problems.join('\n  ')}`);
  } else {
    out[lang] = words;
    console.log(`${lang} ${LANGUAGES[lang].en}: ok`);
  }
  writeFileSync(FILE, `${JSON.stringify(out, null, 2)}\n`);
}
