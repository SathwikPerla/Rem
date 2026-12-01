/*
 * Consultation notes: a language model sorts what was said into groups. Its answer is untrusted. Rule 1 is enforced here, in code: a note
 * survives only if its quote is really in the transcript and its wording uses nothing but the words of that quote.
 */
import type { ConsultNote, Lang, NoteGroup } from '../types';
import { T } from './i18n';
import { normalize } from './normalize';

export const NOTE_GROUPS: NoteGroup[] = ['problem', 'complaints', 'currentMedicines', 'history', 'allergies', 'vitals', 'tests', 'eat', 'avoid', 'advice', 'lifestyle', 'followUp'];
export const NOTE_LABEL: Record<NoteGroup, string> = {
  problem: 'Problem, as the doctor named it', complaints: 'Complaints', currentMedicines: 'Medicines the patient already takes', history: 'Past health', allergies: 'Allergies', vitals: 'Readings', tests: 'Tests and reports',
  eat: 'Foods to eat', avoid: 'Things to avoid', advice: 'What to do and when', lifestyle: 'Habits', followUp: 'Follow-up',
};
/** Accepted lines in these groups go to the patient with the plan, in the patient's language. Every other group stays in the record. */
export const PATIENT_GROUPS: NoteGroup[] = ['eat', 'avoid', 'advice'];

export interface GroundedConsult {
  notes: ConsultNote[];
  /** Quotes where a medicine came up. The app's own parser reads them; the model never supplies a dose or a name for a card. */
  medicineQuotes: string[];
  /** Medicine lines as read from the prescription photo ("Tab Paracetamol 650 1-1-1 after food x 5 days"): offered, never added by themselves. */
  photoMedicines: string[];
}

const tokens = (s: string) => s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** Joining words a note may add. None of them can change what is claimed. */
const GLUE = new Set(['a', 'an', 'the', 'of', 'for', 'and', 'with', 'since', 'in', 'on', 'is', 'has', 'patient', 'to']);
/** English negates before the thing ("no asthma"); Hindi, Telugu, Tamil and Kannada mostly after it ("sugar nahi hai", "sugar ledu"). */
/** Advice adds the commands: "avoid", "stop", "mat khao", "vaddu", "venda", "beda". Dropping one turns "do not" into "do". */
const NEGATION = /\b(?:no|not|never|denies|without|don'?t|isn'?t|doesn'?t|avoid|stop|quit)\b/i;
// Telugu "don't" is often a verb ending: thinakandi (don't eat), tagakandi (don't drink), cheyakandi (don't do).
const INDIC_NEGATION = /\b(?:nahi|nahin|nhi|ledu|levu|kaadu|illa|illai|mat|vaddu|vadhu|venda|vendam|beda|bedi|[a-z]+akandi)\b|नहीं|नही|मत|లేదు|లేవు|కాదు|వద్దు|இல்லை|வேண்டாம்|ಇಲ್ಲ|ಬೇಡ/i;
const RELATIVE = /\b(?:family|mother|father|brother|sister|mummy|papa|son|daughter|child|children|wife|husband|beta|beti|maa|bhai|behen|bahen|didi|nana|nani|dada|dadi|pati|patni)\b|माँ|मां|पिता|पापा|అమ్మ|నాన్న|அம்மா|அப்பா|ಅಮ್ಮ|ಅಪ್ಪ/i;
/** "Em ledu, …" / "Kuch nahi, …" at the start of a line is a filler ("well, nothing much"), not a "no" about what follows. */
const LEADING_FILLER = /^\s*(?:(?:okay|ok|haan|accha|achha|inka|ante)[\s,]+)*(?:em|emi|emee|kuch)\s+(?:ledu|nahi|nahin)\s*[,.]\s*/i;
const dropFiller = (s: string) => s.replace(LEADING_FILLER, '');


/** Words read on each side of a quote, within its sentence: enough to see a "no", a relative or a question that the quote left out. */
const BEFORE = 5;
const AFTER = 2;
/** The verb that closes a Hindi clause: a "no" beyond it belongs to the next thing said. */
const CLAUSE_END = /^(?:hai|hain|hoon|hu|tha|thi|the|है|हैं|हूँ|हूं|था|थी)$/;
const ASKED = /\b(?:(?:do|did|are|have|were) you (?:have|had|take|taking|on|ever|been|get|got|suffer\w*)|any)\b/i;

interface Said { word: string; sentence: number; from: number; to: number; question: boolean }

/** The transcript's words, each knowing its sentence and whether that sentence ends with "?". */
function words(transcript: string): Said[] {
  const out: Said[] = [];
  let sentence = 0;
  for (const m of transcript.matchAll(/([\p{L}\p{M}\p{N}]+)|([?!;।]|\.(?=\s|$))/gu)) {
    if (m[1]) out.push({ word: m[1].toLowerCase(), sentence, from: m.index, to: m.index + m[1].length, question: false });
    else {
      if (m[2] === '?') for (const w of out) if (w.sentence === sentence) w.question = true;
      sentence++;
    }
  }
  return out;
}

interface Span {
  /** The quote with the words in front of it (and a negation just behind it), copied from the transcript: what the doctor is shown. */
  text: string;
  /** Where a "no" or a relative would change the meaning. */
  before: string;
  quote: string;
  after: string;
  question: boolean;
  /** From the start of the sentence before to the end of the quote: where a duration said just before may come from. */
  context: string;
}

/** Every place the quote was said. A model may cut a quote short, so each place is judged with its surroundings. */
function spans(transcript: string, said: Said[], quote: string): Span[] {
  const q = tokens(quote);
  const out: Span[] = [];
  if (!q.length) return out;
  for (let i = 0; i + q.length <= said.length; i++) {
    if (!q.every((w, k) => said[i + k].word === w)) continue;
    let start = i;
    while (start > 0 && i - start < BEFORE && said[start - 1].sentence === said[i].sentence) start--;
    const last = i + q.length - 1;
    let end = last;
    while (end + 1 < said.length && end - last < AFTER && said[end + 1].sentence === said[last].sentence && !CLAUSE_END.test(said[end].word)) end++;
    const lead = said.slice(Math.max(start, i - 3), i + Math.min(q.length, 2)).map((w) => w.word).join(' ');
    const after = transcript.slice(said[last].to, said[end].to);
    let ctx = i;
    while (ctx > 0 && said[ctx - 1].sentence >= said[i].sentence - 1) ctx--;
    out.push({
      text: transcript.slice(said[start].from, said[last].to) + (INDIC_NEGATION.test(after) ? after : ''),
      before: transcript.slice(said[start].from, said[i].from),
      quote: transcript.slice(said[i].from, said[last].to),
      after,
      question: said[i].question || ASKED.test(lead),
      context: transcript.slice(said[ctx].from, said[last].to),
    });
  }
  return out;
}

function saidInQuote(text: string, quote: string): boolean {
  const said = new Set([...tokens(quote), ...tokens(normalize(quote))]);
  const words = tokens(text);
  if (!words.length || !words.some((w) => !GLUE.has(w))) return false;
  return words.every((w) => GLUE.has(w) || said.has(w) || said.has(`${w}s`) || (w.endsWith('s') && said.has(w.slice(0, -1))));
}

/** A note may not drop a "no" or a relative: "no diabetes" is not diabetes, and a mother's asthma is not the patient's. */
function keepsMeaning(text: string, at: Span): boolean {
  const negated = NEGATION.test(`${at.before} ${at.quote}`) || INDIC_NEGATION.test(`${dropFiller(at.quote)} ${at.after}`);
  if (negated && !NEGATION.test(text) && !INDIC_NEGATION.test(text)) return false;
  return !RELATIVE.test(`${at.before} ${at.quote}`) || RELATIVE.test(text);
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 40) : []);

/** A line read from the photo can't be checked against the transcript, so it is held to its own reading: same words, same "no". */
function photoKeepsMeaning(text: string, reading: string): boolean {
  const negated = NEGATION.test(reading) || INDIC_NEGATION.test(reading);
  return !negated || NEGATION.test(text) || INDIC_NEGATION.test(text) || /\bavoid\b/i.test(text);
}

/**
 * Instructions to the patient are often said in Telugu or Hindi mixed with English. The model then tends to write them in English, which
 * the word check above rejects. For these groups such a line is kept anyway, worded exactly as the doctor said or wrote it (with the
 * words in front, so a "no" is never cut off), and the model's English goes along only as its "meaning": shown to the doctor as Gemini's
 * reading, never used unless the doctor chooses it. Clinical facts (problem, history, allergies …) get no such allowance.
 */
const REWORD_OK: NoteGroup[] = ['eat', 'avoid', 'advice', 'followUp'];

/**
 * Words said in an Indian language, in its script or in Latin letters ("sugar ledu", "tel wala khana mat khao", "thinakandi"): such a line
 * may be shown translated into English. A line said in English never is (a different English word would be a swap, not a translation).
 */
const INDIC_SCRIPT = /[\u0900-\u0DFF]/;
const INDIC_WORDS = new RegExp('\\b(?:' + [
  // Hindi
  'hai', 'hain', 'hoon', 'tha', 'thi', 'nahi', 'nahin', 'nhi', 'mat', 'aur', 'ka', 'ki', 'ke', 'ko', 'se', 'mein', 'karo', 'kariye', 'kijiye', 'lijiye', 'lo', 'khao', 'khaiye', 'piyo', 'piyiye', 'roz', 'subah', 'raat', 'baad', 'pehle', 'wala', 'wali', 'baar', 'din', 'hafte', 'mahine', 'dawa', 'goli', 'khana', 'paani', 'thanda', 'garam', 'zyada', 'kam', 'thoda', 'bahut', 'phir', 'milte', 'aana', 'aaiye', 'dikhana', 'chahiye', 'kuch',
  // Telugu
  'ledu', 'levu', 'undi', 'unnayi', 'ante', 'inka', 'roju', 'rojulu', 'meeru', 'mee', 'nenu', 'naa', 'chesi', 'cheyandi', 'vaddu', 'tarvatha', 'tarvata', 'taruvata', 'malli', 'randi', 'raavali', 'kavali', 'chala', 'konchem', 'ekkuva', 'takkuva', 'udayam', 'ratri', 'rathri', 'madhyahnam', 'bhojanam', 'mundu', 'okasari', 'rendu', 'moodu', 'saarlu', 'sarlu', 'vaaram', 'nela', 'kuda', 'sare', 'kaadu', 'paina', 'paine',
  // Tamil
  'illa', 'illai', 'venda', 'vendam', 'saapidunga', 'saapdunga', 'kudinga', 'seyyunga', 'naal', 'appuram', 'munnadi', 'pinnadi', 'thanni', 'romba', 'konjam',
  // Kannada
  'beda', 'bedi', 'maadi', 'tinni', 'kudiyiri', 'dina', 'aamele', 'mele', 'munche', 'swalpa', 'jaasti',
].join('|') + ')\\b|[a-z]{2,}(?:andi|indi|undi|akandi|ijiye|iyega|ulu|alu|unga|kollu)\\b', 'i');
/** Number words said without a unit, which normalize() leaves as words ("zone two", "do baar"). */
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, once: 1, twice: 2, thrice: 3, half: 0.5,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, aadha: 0.5,
  okati: 1, oka: 1, rendu: 2, moodu: 3, mudu: 3, naalugu: 4, aidu: 5, aaru: 6, eedu: 7, enimidi: 8, tommidi: 9, padi: 10, ara: 0.5,
  araganta: 0.5, aragantha: 0.5,
  onnu: 1, moonu: 3, naalu: 4, anju: 5, ondu: 1, eradu: 2, mooru: 3, nalku: 4,
};
const EN_NUMBER_WORDS = new Set(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'once', 'twice', 'thrice', 'half']);
/** Numbers in words said (any language) or, with `english`, in an English line ("Do not…" is not Hindi "do" = 2). */
const numbersIn = (s: string, english = false) => new Set([
  ...(s.match(/\d+(?:\.\d+)?/g) ?? []).map(Number),
  ...(english ? [] : (normalize(s).match(/\d+(?:\.\d+)?/g) ?? []).map(Number)),
  ...tokens(s).filter((w) => !english || EN_NUMBER_WORDS.has(w)).map((w) => NUMBER_WORDS[w]).filter((n): n is number => n !== undefined),
]);
/** A translation may not bring a number (a dose, a duration, a count) that the words said do not have: "Mujhe headache" is not "for 3 days". */
function numbersKept(text: string, said: string): boolean {
  const have = numbersIn(said);
  // "come at once" means now, not one time.
  return [...numbersIn(text.replace(/\bat once\b/gi, ' '), true)].every((n) => have.has(n));
}

export const notEnglish = (s: string) => INDIC_SCRIPT.test(s) || INDIC_WORDS.test(s);
const AVOIDS = /\b(?:avoid|stop|don'?t|do not|no|not|never|without|unwell|unable|uncomfortable|unhappy|loss of)\b/i;

/** A meaning may not drop a "no" or a relative either; "avoid" counts as keeping a "no". */
function meaningKeeps(meaning: string, at: { before: string; quote: string; after: string } | null, reading?: string): boolean {
  const negated = at ? NEGATION.test(`${at.before} ${at.quote}`) || INDIC_NEGATION.test(`${dropFiller(at.quote)} ${at.after}`) : NEGATION.test(reading ?? '') || INDIC_NEGATION.test(dropFiller(reading ?? ''));
  if (negated && !AVOIDS.test(meaning) && !INDIC_NEGATION.test(meaning)) return false;
  return !at || !RELATIVE.test(`${at.before} ${at.quote}`) || RELATIVE.test(meaning);
}

export interface GroundOptions {
  /** A photo was sent: lines marked "photo" are allowed (and shown as read from it). Without one, a "photo" line is invented. */
  photo?: boolean;
  /** Patient language: a translation is kept for lines that go to the patient, except for English (the line itself is sent). */
  language?: string;
}

export function groundConsult(raw: unknown, transcript: string, opts: GroundOptions = {}): GroundedConsult {
  const said = words(transcript);
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const notes: ConsultNote[] = [];
  const seen = new Set<string>();
  for (const group of NOTE_GROUPS) {
    for (const entry of list(o[group])) {
      const e = (entry ?? {}) as Record<string, unknown>;
      const modelText = str(e.text, 200);
      const quote = str(e.quote, 400);
      if (!modelText || !quote) continue;
      const fromPhoto = e.source === 'photo';
      const grounded = saidInQuote(modelText, quote);
      // Said in an Indian language: seen in the words themselves, or stated by the model for a line whose words the list does not know.
      const indic = notEnglish(quote) || e.said_in === 'other';
      // The English to show: the model's line when it is a translation, or its separate "meaning". Only for words not said in English.
      const english = indic ? (grounded ? str(e.meaning, 200) : modelText) : null;
      let text: string = grounded ? modelText : '';
      let meaning: string | undefined = !indic && !grounded ? modelText : undefined;
      // English said in other words ("influenza" for "viral fever") is a swap, not a translation: only instructions keep it, as said.
      if (!grounded && !indic && !REWORD_OK.includes(group)) continue;
      let shown: string;
      let ok: (t: string) => boolean;
      if (fromPhoto) {
        if (!opts.photo) continue;
        if (!text) text = quote.slice(0, 200);
        if (!photoKeepsMeaning(text, quote)) continue;
        ok = (t) => meaningKeeps(t, null, quote) && numbersKept(t, quote);
        shown = quote;
      } else {
        const places = spans(transcript, said, quote);
        if (!places.length || places.some((p) => p.question)) continue;
        // Said twice in different ways ("no fever" ... "fever now") is left to the doctor's transcript: every place must agree.
        // Numbers may come from the quote or the sentence just before it ("teen din se … . Headache, fever hai"), never from further away.
        ok = (t) => places.every((p) => meaningKeeps(t, p) && numbersKept(t, p.context));
        // The doctor's words with what came just before them: a "no" said in front stays with the line.
        const exact = places[0].text.slice(0, 200);
        if (!text) text = exact;
        if (!places.every((p) => keepsMeaning(text, p))) {
          // A short wording that lost a "no" (often a filler like "em ledu" in front) falls back to the exact words, for instructions.
          if (text === exact || !(REWORD_OK.includes(group) || english)) continue;
          meaning = meaning ?? text;
          text = exact;
          if (!places.every((p) => keepsMeaning(text, p))) continue;
        }
        shown = places[0].text;
      }
      let translatedNote = false;
      if (english && ok(english)) {
        // Said in Telugu, Hindi, Tamil or Kannada (or mixed): the line is the English, the words said are kept beside it to check.
        text = english;
        meaning = undefined;
        translatedNote = true;
      } else if (!grounded && !REWORD_OK.includes(group)) continue; // a clinical fact whose translation lost a "no" or a relative
      if (meaning && !ok(meaning)) meaning = undefined;
      const key = `${group}:${tokens(text).join(' ')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const note: ConsultNote = { group, text, quote: shown, source: fromPhoto ? 'photo' : 'voice', ...(translatedNote ? { translated: true } : {}), ...(meaning && meaning.toLowerCase() !== text.toLowerCase() ? { meaning } : {}) };
      const translated = str(e.patientText, 300);
      if (PATIENT_GROUPS.includes(group) && translated && opts.language && opts.language !== 'en') note.patientText = translated;
      notes.push(note);
    }
  }
  const meds = list(o.medicines).map((e) => (e ?? {}) as Record<string, unknown>);
  const medicineQuotes = meds
    .filter((e) => e.source !== 'photo')
    .map((e) => str(e.quote, 400))
    // With the words in front, so "allergic to ..." cannot be cut off a medicine's quote.
    .flatMap((q) => (q ? spans(transcript, said, q).map((p) => p.text) : []));
  const photoMedicines = opts.photo ? meds.filter((e) => e.source === 'photo').map((e) => str(e.quote, 200)).filter((q): q is string => !!q) : [];
  return { notes, medicineQuotes: [...new Set(medicineQuotes)], photoMedicines: [...new Set(photoMedicines)] };
}

/**
 * The accepted advice the patient gets after the medicine lines: "Eat:", "Avoid:" then "Doctor's advice:", each line in the patient's language
 * when a checked translation exists, otherwise as the doctor accepted it. Used for the WhatsApp plan and for the read-back preview, so the
 * doctor sees exactly what is sent (rule 2).
 */
export function adviceLines(notes: ConsultNote[], lang: Lang): string[] {
  const out: string[] = [];
  for (const [group, header] of [['eat', T[lang].eatHeader], ['avoid', T[lang].avoidHeader], ['advice', T[lang].adviceHeader]] as const) {
    const lines = notes.filter((n) => n.group === group).map((n) => (lang !== 'en' && n.patientText) || n.text);
    if (lines.length) out.push(header, ...lines.map((l) => `• ${l.charAt(0).toUpperCase()}${l.slice(1)}`));
  }
  return out;
}
