import type { Lang } from '../types';

/**
 * Reads the patient's name, mobile number and reminder language from what was said, to fill the patient boxes before the doctor taps
 * "Start prescription". It runs in the browser on the transcript (nothing is sent anywhere), only takes what was actually said, and leaves
 * a box empty when the words are missing or say two different things (rule 3: never guess). The doctor checks the boxes and starts.
 */
export interface PatientFromTalk {
  name?: string;
  phone?: string;
  language?: Lang;
  /** 'said': a language was named ("reminders in Telugu"); 'spoken': most of the conversation was heard in it. */
  languageFrom?: 'said' | 'spoken';
}

// ───────────── phone ─────────────

const DIGIT_WORDS: Record<string, string> = {
  zero: '0', oh: '0', o: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  // Hindi / Telugu / Tamil / Kannada digits as speech services write them in Latin letters.
  shunya: '0', sunna: '0', ek: '1', okati: '1', ondu: '1', do: '2', rendu: '2', eradu: '2', teen: '3', moodu: '3', mudu: '3', moonu: '3',
  char: '4', chaar: '4', naalugu: '4', nalugu: '4', naalu: '4', nalku: '4', paanch: '5', panch: '5', aidu: '5', ainthu: '5', chhe: '6', che: '6', aaru: '6',
  saat: '7', saath: '7', edu: '7', eelu: '7', aath: '8', enimidi: '8', ettu: '8', entu: '8', nau: '9', tommidi: '9', onpathu: '9', ombattu: '9',
};
const REPEAT: Record<string, number> = { double: 2, triple: 3 };

/** "nine eight double seven ..." and "98 77-6 5432 10" both become digits; other words stay as they are. */
function spokenDigits(text: string): string {
  const out: string[] = [];
  const tokens = text.toLowerCase().split(/(\s+|[,.;:!?])/);
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const rep = REPEAT[t];
    if (rep) {
      // "double seven": find the next word and repeat its digit.
      let j = i + 1;
      while (j < tokens.length && /^\s*$/.test(tokens[j])) j++;
      const d = DIGIT_WORDS[tokens[j]] ?? (/^\d$/.test(tokens[j] ?? '') ? tokens[j] : undefined);
      if (d) { out.push(d.repeat(rep)); i = j; continue; }
    }
    out.push(DIGIT_WORDS[t] ?? t);
  }
  return out.join('');
}

function findPhones(text: string): string[] {
  const s = spokenDigits(text);
  const found = new Set<string>();
  // Ten digits starting 6-9, spaces or dashes allowed between them, an optional +91 / 91 / 0 in front, and no digit right after.
  for (const m of s.matchAll(/(?<!\d)(?:\+?91[\s-]*|0)?([6-9](?:[\s-]*\d){9})(?![\s-]*\d)/g)) found.add(m[1].replace(/\D/g, ''));
  return [...found];
}

// ───────────── name ─────────────

const NAME_LEAD = [
  /\b(?:my|patient'?s?|his|her)\s+(?:full\s+)?name\s+(?:is\s+)?/gi, // my name is X, patient name X, his name is X
  /\bname\s+is\s+/gi,
  /\bi\s+am\s+|\bi'm\s+/gi, // I am X (checked against common words below)
  /\bmera\s+naam\s+|\bmeraa\s+naam\s+|\bnaam\s+/gi, // Hindi: mera naam X hai
  /\bnaa\s+peru\s+|\bna\s+peru\s+|\bperu\s+/gi, // Telugu: naa peru X
  /\ben\s+peyar\s+|\bperu\s+/gi, // Tamil
  /\bnanna\s+hesaru\s+|\bhesaru\s+/gi, // Kannada
  /मेरा\s+नाम\s+|नाम\s+/g, /నా\s+పేరు\s+|పేరు\s+/g, /என்\s+பெயர்\s+/g, /ನನ್ನ\s+ಹೆಸರು\s+/g,
];

/** Words that end a name, or show the words after the lead were not a name ("I am fine", "naam kya hai"). */
const NOT_NAME = new Set([
  'is', 'hai', 'hain', 'he', 'h', 'andi', 'undi', 'garu', 'gaaru', 'ji', 'sir', 'madam', 'maam', 'doctor', 'dr', 'and', 'from', 'age', 'aged', 'years', 'year',
  'old', 'kya', 'kaun', 'enti', 'emiti', 'enna', 'yenu', 'what', 'please', 'okay', 'ok', 'fine', 'good', 'not', 'very', 'feeling', 'having', 'here', 'also',
  'suffering', 'taking', 'sick', 'better', 'okay', 'a', 'an', 'the', 'so', 'just', 'now', 'coming', 'going', 'tired', 'unwell', 'scared', 'worried', 'sorry',
  'thank', 'thanks', 'alright', 'fit', 'healthy', 'back', 'worse', 'busy', 'sure', 'married', 'diabetic', 'allergic', 'pregnant', 'there', 'in', 'on', 'at', 'with', 'to', 'for', 'of', 'your', 'my', 'his', 'her', 'their',
  'cheppandi', 'batao', 'bataiye', 'sollunga', 'heli', 'ledu', 'nahi', 'nahin', 'illa', 'yes', 'no', 'haan', 'avunu', 'nenu', 'main', 'mai', 'naan', 'naanu',
  'है', 'क्या', 'ఏమిటి', 'గారు',
]);

const titleCase = (w: string) => (/^[a-z]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w);

function findNames(text: string): string[] {
  const found = new Map<string, string>();
  for (const lead of NAME_LEAD) {
    for (const m of text.matchAll(lead)) {
      const after = text.slice((m.index ?? 0) + m[0].length).split(/[,.;:!?\n]/)[0];
      const words: string[] = [];
      for (const w of after.trim().split(/\s+/)) {
        const bare = w.toLowerCase().replace(/[^\p{L}\p{M}']/gu, '');
        if (!bare || NOT_NAME.has(bare) || /\d/.test(w) || words.length === 3) break;
        if (bare.length < 2) break;
        words.push(titleCase(w.replace(/[^\p{L}\p{M}'.-]/gu, '')));
      }
      if (!words.length) continue;
      // "I am" is only trusted when the next word is clearly not an ordinary word: one or two words, each at least 3 letters.
      if (/^i/i.test(m[0].trim()) && (words.length > 2 || words.some((w) => w.length < 3))) continue;
      const name = words.join(' ');
      found.set(name.toLowerCase(), name);
    }
  }
  return [...found.values()];
}

// ───────────── language ─────────────

const LANG_NAMES: [Lang, RegExp][] = [
  ['hi', /\bhindi\b|हिंदी|हिन्दी/i],
  ['te', /\btelugu\b|తెలుగు/i],
  ['ta', /\btamil\b|தமிழ்/i],
  ['kn', /\bkannada\b|ಕನ್ನಡ/i],
  ['en', /\benglish\b/i],
];
const SCRIPT: [Lang, RegExp][] = [['hi', /[ऀ-ॿ]/g], ['te', /[ఀ-౿]/g], ['ta', /[஀-௿]/g], ['kn', /[ಀ-೿]/g]];
/** "reminders in Telugu", "messages in Hindi", "Telugu lo", "Hindi mein": the language asked for, even when others are mentioned. */
const ASKED = /\b(?:reminders?|messages?|whatsapp|sms)\s+(?:in|lo|mein|me)\s+(\w+)|\b(\w+)\s+(?:lo|mein|me)\s+(?:reminders?|messages?|pampandi|bhejo|bhejiye)/gi;

function languageSaid(text: string): Lang | undefined {
  for (const m of text.matchAll(ASKED)) {
    const word = (m[1] ?? m[2] ?? '').toLowerCase();
    const hit = LANG_NAMES.find(([, re]) => re.test(word));
    if (hit) return hit[0];
  }
  const named = LANG_NAMES.filter(([, re]) => re.test(text)).map(([l]) => l);
  return named.length === 1 ? named[0] : undefined;
}

/** Most of the conversation was heard in one Indian language (speech-service detection, or the script it is written in). */
function languageSpoken(text: string, heard: Partial<Record<Lang, number>> = {}): Lang | undefined {
  const counts: Partial<Record<Lang, number>> = { ...heard };
  for (const [l, re] of SCRIPT) counts[l] = (counts[l] ?? 0) + Math.ceil((text.match(re)?.length ?? 0) / 4);
  const indic = (Object.entries(counts) as [Lang, number][]).filter(([l, n]) => l !== 'en' && n > 0).sort((a, b) => b[1] - a[1]);
  const total = indic.reduce((t, [, n]) => t + n, 0);
  if (indic.length && total >= 8 && indic[0][1] >= total * 0.7) return indic[0][0];
  // Only English heard, and plenty of it.
  if (!indic.length && (counts.en ?? 0) >= 30) return 'en';
  return undefined;
}

export function patientFromTalk(transcript: string, heard?: Partial<Record<Lang, number>>): PatientFromTalk {
  const out: PatientFromTalk = {};
  const phones = findPhones(transcript);
  if (phones.length === 1) out.phone = phones[0];
  const names = findNames(transcript);
  if (names.length === 1) out.name = names[0];
  const said = languageSaid(transcript);
  const spoken = said ? undefined : languageSpoken(transcript, heard);
  if (said) Object.assign(out, { language: said, languageFrom: 'said' });
  else if (spoken) Object.assign(out, { language: spoken, languageFrom: 'spoken' });
  return out;
}
