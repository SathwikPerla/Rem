/*
 * Consultation notes: a language model sorts what was said into groups. Its answer is untrusted. Rule 1 is enforced here, in code: a note
 * survives only if its quote is really in the transcript and its wording uses nothing but the words of that quote.
 */
import type { ConsultNote, NoteGroup } from '../types';
import { normalize } from './normalize';

export const NOTE_GROUPS: NoteGroup[] = ['complaints', 'currentMedicines', 'history', 'allergies', 'vitals', 'tests', 'lifestyle', 'advice', 'followUp'];
export const NOTE_LABEL: Record<NoteGroup, string> = {
  complaints: 'Complaints', currentMedicines: 'Medicines the patient already takes', history: 'Past health', allergies: 'Allergies', vitals: 'Readings said aloud', tests: 'Tests and reports', lifestyle: 'Habits', advice: "Doctor's advice", followUp: 'Follow-up',
};

export interface GroundedConsult {
  notes: ConsultNote[];
  /** Quotes where a medicine came up. The app's own parser reads them; the model never supplies a dose or a name for a card. */
  medicineQuotes: string[];
}

const tokens = (s: string) => s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** Joining words a note may add. None of them can change what is claimed. */
const GLUE = new Set(['a', 'an', 'the', 'of', 'for', 'and', 'with', 'since', 'in', 'on', 'is', 'has', 'patient', 'to']);
/** English negates before the thing ("no asthma"); Hindi, Telugu, Tamil and Kannada mostly after it ("sugar nahi hai", "sugar ledu"). */
/** Advice adds the commands: "avoid", "stop", "mat khao", "vaddu", "venda", "beda". Dropping one turns "do not" into "do". */
const NEGATION = /\b(?:no|not|never|denies|without|don'?t|isn'?t|doesn'?t|avoid|stop|quit)\b/i;
const INDIC_NEGATION = /\b(?:nahi|nahin|nhi|ledu|levu|kaadu|illa|illai|mat|vaddu|vadhu|venda|vendam|beda|bedi)\b|नहीं|नही|मत|లేదు|లేవు|కాదు|వద్దు|இல்லை|வேண்டாம்|ಇಲ್ಲ|ಬೇಡ/i;
const RELATIVE = /\b(?:family|mother|father|brother|sister|mummy|papa|son|daughter|child|children|wife|husband|beta|beti|maa|bhai|behen|bahen|didi|nana|nani|dada|dadi|pati|patni)\b|माँ|मां|पिता|पापा|అమ్మ|నాన్న|அம்மா|அப்பா|ಅಮ್ಮ|ಅಪ್ಪ/i;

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
    out.push({
      text: transcript.slice(said[start].from, said[last].to) + (INDIC_NEGATION.test(after) ? after : ''),
      before: transcript.slice(said[start].from, said[i].from),
      quote: transcript.slice(said[i].from, said[last].to),
      after,
      question: said[i].question || ASKED.test(lead),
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
  const negated = NEGATION.test(`${at.before} ${at.quote}`) || INDIC_NEGATION.test(`${at.quote} ${at.after}`);
  if (negated && !NEGATION.test(text) && !INDIC_NEGATION.test(text)) return false;
  return !RELATIVE.test(`${at.before} ${at.quote}`) || RELATIVE.test(text);
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v.slice(0, 40) : []);

export function groundConsult(raw: unknown, transcript: string): GroundedConsult {
  const said = words(transcript);
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const notes: ConsultNote[] = [];
  const seen = new Set<string>();
  for (const group of NOTE_GROUPS) {
    for (const entry of list(o[group])) {
      const e = (entry ?? {}) as Record<string, unknown>;
      const text = str(e.text, 200);
      const quote = str(e.quote, 400);
      if (!text || !quote || !saidInQuote(text, quote)) continue;
      const places = spans(transcript, said, quote);
      // Said twice in different ways ("no fever" ... "fever now") is left to the doctor's transcript: every place must agree.
      if (!places.length || !places.every((p) => !p.question && keepsMeaning(text, p))) continue;
      const key = `${group}:${tokens(text).join(' ')}`;
      if (!seen.has(key)) notes.push({ group, text, quote: places[0].text });
      seen.add(key);
    }
  }
  const medicineQuotes = list(o.medicines)
    .map((e) => str((e as Record<string, unknown> | null)?.quote, 400))
    // With the words in front, so "allergic to ..." cannot be cut off a medicine's quote.
    .flatMap((q) => (q ? spans(transcript, said, q).map((p) => p.text) : []));
  return { notes, medicineQuotes: [...new Set(medicineQuotes)] };
}
