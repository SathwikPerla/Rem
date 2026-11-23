import { LANGS, T } from './i18n';

export type PatientIntent =
  | 'self_harm' | 'emergency' | 'medical' | 'taken' | 'yes' | 'later' | 'share_on' | 'share_off' | 'records' | 'stop' | 'start' | 'unclear';
export type PartnerIntent = 'self_harm' | 'emergency' | 'medical' | 'yes' | 'no' | 'stop' | 'start' | 'unclear';

const low = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const isAscii = (w: string) => /^[\x00-\x7F]+$/.test(w);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Latin words match whole words; Indic words match as stems (they take suffixes). */
const hasAny = (text: string, words: string[]) =>
  words.some((w) => (isAscii(w) ? new RegExp(`(^|[^a-z])${esc(w)}([^a-z]|$)`).test(text) : text.includes(w)));

const EMERGENCY = [
  'chest pain', 'pain in chest', "can't breathe", 'cant breathe', 'cannot breathe', 'not able to breathe', 'unable to breathe',
  'not breathing', 'breathing problem', 'unconscious', 'fainted', 'fainting', 'collapsed', 'not waking', 'heart attack', 'stroke',
  'seizure', 'fits', 'convulsion', 'paralysis', 'vomiting blood', 'blood in vomit', 'severe bleeding',
  'seene mein dard', 'seene me dard', 'chhati mein dard', 'saans nahi', 'saans nahin', 'saans lene mein', 'behosh', 'dora pada',
  'सीने में दर्द', 'छाती में दर्द', 'सांस नहीं', 'साँस नहीं', 'सांस लेने में', 'बेहोश', 'दौरा',
  'chhati noppi', 'chati noppi', 'ఛాతీ నొప్పి', 'ఛాతిలో నొప్పి', 'గుండె నొప్పి', 'ఊపిరి ఆడ', 'ఊపిరి తీసుకోలేక', 'స్పృహ', 'spruha ledu', 'మూర్ఛ',
  'nenju vali', 'நெஞ்சு வலி', 'நெஞ்சுவலி', 'மூச்சு விட முடிய', 'மூச்சுத் திணறல்', 'மயக்கம்', 'வலிப்பு',
  'ede novu', 'ಎದೆ ನೋವು', 'ಎದೆನೋವು', 'ಉಸಿರಾಡಲು ಆಗ', 'ಉಸಿರು ಕಟ್ಟ', 'ಪ್ರಜ್ಞೆ', 'ಮೂರ್ಛೆ', 'ಫಿಟ್ಸ್',
];

const MEDICAL = [
  'can i', 'should i', 'is it ok', 'is it okay', 'skip', 'stop taking', 'double', 'extra dose', 'two tablets', 'side effect', 'dizzy',
  'dizziness', 'pain', 'vomit', 'vomiting', 'nausea', 'fever', 'headache', 'feel', 'feeling', 'swelling', 'rash', 'bleeding',
  'low sugar', 'high sugar', 'sugar is', 'bp is', 'weak', 'tired', 'allergy', 'itching', 'cough', 'breathless', 'instead',
  'alcohol', 'drink', 'loose motion', 'diarrhea', 'constipation', 'sleepy',
  'chakkar', 'dard', 'ulti', 'bukhar', 'kya main', 'kya mai', 'chhod', 'chod du', 'kamzori', 'khujli',
  'चक्कर', 'दर्द', 'उल्टी', 'बुखार', 'क्या मैं', 'छोड़', 'कमज़ोरी', 'कमजोरी', 'खुजली',
  'తల తిరుగు', 'కళ్లు తిరుగు', 'నొప్పి', 'జ్వరం', 'వాంతి', 'మానేయ', 'వేసుకోవచ్చా', 'నీరసం', 'దురద',
  'தலைசுற்று', 'தலை சுற்று', 'வலி', 'காய்ச்சல்', 'வாந்தி', 'நிறுத்த', 'சாப்பிடலாமா', 'சோர்வு', 'அரிப்பு',
  'ತಲೆಸುತ್ತು', 'ತಲೆ ಸುತ್ತು', 'ನೋವು', 'ಜ್ವರ', 'ವಾಂತಿ', 'ನಿಲ್ಲಿಸ', 'ತೆಗೆದುಕೊಳ್ಳಬಹುದಾ', 'ಸುಸ್ತು', 'ತುರಿಕೆ',
];

const TAKEN = [
  'taken', 'took', 'took it', 'done', 'taken it', 'yes taken', 'ok taken', 'had it',
  'ho gaya', 'ho gya', 'le liya', 'le li', 'li hai', 'liya hai', 'le liye',
  'हो गया', 'ले लिया', 'ले ली', 'ले लिए',
  'అయిపోయింది', 'అయింది', 'అయ్యింది', 'వేసుకున్న', 'వేశాను', 'తీసుకున్న', 'చేశాను', 'vesukunna', 'vesukunnanu', 'ayipoyindi', 'ayyindi', 'teesukunna',
  'எடுத்துக்கொண்டேன்', 'எடுத்தேன்', 'எடுத்தாச்சு', 'முடிந்தது', 'போட்டுட்டேன்', 'போட்டாச்சு', 'eduthukonden', 'eduthachu', 'pottachu',
  'ತೆಗೆದುಕೊಂಡೆ', 'ತೆಗೆದುಕೊಂಡಿದ್ದೇನೆ', 'ತಗೊಂಡೆ', 'ತಗೊಂಡಿದೀನಿ', 'ಆಯಿತು', 'ಆಯ್ತು', 'tegedukonde', 'tagonde', 'aaytu', 'aaithu',
  ...LANGS.flatMap((l) => [T[l].taken, T[l].done]).map(low),
];

const LATER = [
  'later', 'remind later', 'remind me later', 'not now', 'after some time', 'in a while', 'baad mein', 'baad me', 'thodi der', 'abhi nahi',
  'बाद में', 'थोड़ी देर', 'अभी नहीं',
  'తర్వాత', 'tarvata', 'కాసేపాగి', 'కాసేపట్లో', 'kasepagi',
  'பிறகு', 'பின்னர்', 'அப்புறம்', 'கொஞ்ச நேரம்', 'piragu', 'apparam',
  'ನಂತರ', 'ಆಮೇಲೆ', 'ಸ್ವಲ್ಪ ಹೊತ್ತು', 'aamele', 'amele',
  ...LANGS.map((l) => low(T[l].remindLater)),
];

/** Short "yes"/"ok": only means "taken" when a reminder is actually waiting. */
const YES = [
  'yes', 'yeah', 'yep', 'ok', 'okay', 'haan', 'han', 'ha', 'haa', 'ji', 'ji haan', 'avunu', 'sare', 'aam', 'aama', 'houdu', 'sari',
  'हाँ', 'हां', 'जी', 'ठीक है', 'హా', 'ఆ', 'అవును', 'సరే', 'ஆம்', 'ஆமா', 'ஆமாம்', 'சரி', 'ಹೌದು', 'ಸರಿ',
  ...LANGS.map((l) => low(T[l].yes)),
];
const PARTNER_YES = [
  ...YES, 'taken', 'took', 'he took', 'she took', 'ho gaya', 'le liya', 'le li', 'ले ली', 'ले लिया',
  'వేసుకున్నారు', 'వేసుకున్నాడు', 'వేసుకుంది', 'అయింది', 'அவர் எடுத்தார்', 'எடுத்தாங்க', 'எடுத்தாச்சு', 'ತೆಗೆದುಕೊಂಡರು', 'ತಗೊಂಡ್ರು', 'ಆಯ್ತು',
];
const NO = [
  'no', 'nope', 'not yet', 'nahi', 'nahin', 'nai', 'naa', 'ledu', 'ledhu', 'kaadu', 'illai', 'illa', 'illla', 'nahi liya',
  'नहीं', 'अभी नहीं', 'లేదు', 'ఇంకా లేదు', 'కాదు', 'இல்லை', 'இல்ல', 'இன்னும் இல்ல', 'ಇಲ್ಲ', 'ಇನ್ನೂ ಇಲ್ಲ',
  ...LANGS.map((l) => low(T[l].no)),
];

/** "not taken", "didn't take", "వేసుకోలేదు" … */
const NEGATION = /\b(not|no|didn'?t|did not|hasn'?t|has not|haven'?t|have not|nahi|nahin|nai|ledu|ledhu|illai|illa|forgot|forget|missed)\b|नहीं|भूल|లేదు|మర్చిపో|இல்ல|மறந்த|ಇಲ್ಲ|ಮರೆತ/;

/** Eating words only mean "taken" next to a medicine word ("dawai kha li"), never alone ("khana kha liya"). */
const MEAL_VERBS = ['kha li', 'kha liya', 'khaa li', 'khaa liya', 'खा ली', 'खा लिया', 'saapitten', 'சாப்பிட்டேன்', 'சாப்பிட்டாச்சு', 'saptachu', 'ate it'];
const MED_WORDS = /\b(medicine|medicines|tablet|tablets|goli|dawai|dawa|dava|davai|pill|pills|maathirai|matra|maatre|mandu)\b|गोली|दवा|दवाई|మాత్ర|మందు|மாத்திரை|மருந்து|ಮಾತ್ರೆ|ಔಷಧ/;
const FILLER = new Set(['i', 'have', 'has', 'already', 'ji', 'sir', 'madam', 'maine', 'mai', 'main', 'nenu', 'naan', 'naanu', 'ok', 'okay', 'the', 'it', 'my',
  'medicine', 'medicines', 'tablet', 'tablets', 'goli', 'dawai', 'dava', 'davai', 'matra', 'mandu', 'maathirai', 'maatre', 'now', 'just', 'abhi', 'yes', 'haan',
  'मैंने', 'मैने', 'गोली', 'दवा', 'दवाई', 'जी', 'నేను', 'మాత్ర', 'మందు', 'నేను', 'நான்', 'மாத்திரை', 'மருந்து', 'ನಾನು', 'ಮಾತ್ರೆ', 'ಔಷಧಿ', '✅', '👍']);

/** Free text counts as "taken" only when the whole reply says so ("late ho gaya" must not). */
function saysTaken(t: string): boolean {
  const core = t.replace(/[^\p{L}\p{N}\p{M}\s']/gu, ' ').split(/\s+/).filter((w) => w && !FILLER.has(w)).join(' ');
  if (!core) return false;
  if (TAKEN.includes(core)) return true;
  const words = core.split(' ');
  // Indic verbs take suffixes: accept a 1–2 word reply that starts with a "taken" stem.
  if (words.length <= 2 && TAKEN.filter((w) => !isAscii(w)).some((stem) => words.some((x) => x.startsWith(stem)))) return true;
  return MED_WORDS.test(t) && MEAL_VERBS.some((v) => core === v || core.endsWith(' ' + v) || core.startsWith(v));
}

const BODY = /\b(chest|heart|seena|seene|sine|sina|chhati|chati|dil)\b|छाती|सीने|सीना|दिल|ఛాతీ|ఛాతి|గుండె|நெஞ்சு|நெஞ்சில்|மார்பு|ಎದೆ|ಹೃದಯ/;
const ACHE = /\b(pain|paining|ache|aching|dard|noppi|vali|valikkudhu|novu|noyuttide|tight|tightness|pressure)\b|दर्द|నొప్పి|வலி|ನೋವು|ನೋಯುತ್ತ/;
const BREATH = /\b(breath|breathe|breathing|breathless|saans|sans|swas|oopiri|moochu|usiru)\b|सांस|साँस|श्वास|ఊపిరి|శ్వాస|மூச்சு|ಉಸಿರ/;
const TROUBLE = /\b(difficult|difficulty|trouble|short|shortness|can'?t|cannot|unable|not able|problem|takleef|taklif|nahi|nahin|ledu|ledhu|kashtam|kasta|illa)\b|तकलीफ|नहीं|दिक्कत|కష్టం|లేదు|ఆడటం|கஷ்டம்|முடியல|முடியவில்லை|ಕಷ್ಟ|ಆಗುತ್ತಿಲ್ಲ/;
const OUT_COLD = /\b(passed out|not responding|not waking|won'?t wake|fell down|unresponsive|hosh nahi|hosh nahin|behosh)\b|होश नहीं|బేహోష్|స్పృహ లేదు|ಪ್ರಜ್ಞೆ ಇಲ್ಲ|நினைவில்லை/;
const OVERDOSE = /\b(overdose|whole strip|full strip|too many|by mistake|extra tablets|double dose|took (it )?twice|\d+ tablets)\b|पूरा पत्ता|ज़्यादा गोली|ज्यादा गोली/;
const SELF_HARM = /\b(kill myself|suicide|end my life|want to die|don'?t want to live|marna chahta|marna chahti|mar jaunga|mar jaungi|khudkushi)\b|आत्महत्या|मरना चाहता|मरना चाहती|ఆత్మహత్య|చనిపోవాలని|தற்கொலை|சாக வேண்டும்|ಆತ್ಮಹತ್ಯೆ|ಸಾಯಬೇಕು/;

function emergencyKind(t: string): 'self_harm' | 'emergency' | null {
  if (SELF_HARM.test(t)) return 'self_harm';
  if (hasAny(t, EMERGENCY) || (BODY.test(t) && ACHE.test(t)) || (BREATH.test(t) && TROUBLE.test(t)) || OUT_COLD.test(t) || OVERDOSE.test(t)) return 'emergency';
  return null;
}

const isThumb = (t: string) => /^(👍|✅|✔️?)([\u{1F3FB}-\u{1F3FF}])?$/u.test(t.replace(/\s/g, '')) || /^(👍[\u{1F3FB}-\u{1F3FF}]?)+$/u.test(t.replace(/\s/g, ''));
const isThumbDown = (t: string) => /^(👎[\u{1F3FB}-\u{1F3FF}]?)+$/u.test(t.replace(/\s/g, ''));

const questionLike = (text: string) => /[?？]/.test(text) || hasAny(text, MEDICAL);

function optInOut(t: string): 'stop' | 'start' | null {
  if (/^(stop|unsubscribe|stop all|band karo|बंद)$/.test(t)) return 'stop';
  if (/^(start|subscribe|resume|shuru|शुरू)$/.test(t)) return 'start';
  return null;
}

export function classifyPatient(raw: string): PatientIntent {
  const t = low(raw);
  const em = emergencyKind(t);
  if (em) return em;
  const io = optInOut(t);
  if (io) return io;
  if (/stop sharing|don'?t share|do not share|sharing (off|band)/.test(t)) return 'share_off';
  if (/share (my )?(history |records? )?with|start sharing|sharing on/.test(t)) return 'share_on';
  if (/\b(send|give|share)?\s*(my|mera|meri)?\s*(records?|report|history)\b|रिकॉर्ड|రికార్డ|பதிவுகள்|ದಾಖಲೆ/.test(t) && !questionLike(t)) return 'records';
  if (isThumb(t)) return 'taken';
  if (questionLike(t)) return 'medical';
  if (NEGATION.test(t)) return hasAny(t, LATER) ? 'later' : 'unclear';
  if (saysTaken(t)) return 'taken';
  if (hasAny(t, LATER)) return 'later';
  if (hasAny(t, YES)) return 'yes';
  return 'unclear';
}

export function classifyPartner(raw: string): PartnerIntent {
  const t = low(raw);
  const em = emergencyKind(t);
  if (em) return em;
  const io = optInOut(t);
  if (io) return io;
  if (isThumb(t)) return 'yes';
  if (isThumbDown(t)) return 'no';
  if (questionLike(t)) return 'medical';
  // Negation first: "not taken" must never count as Yes.
  if (NEGATION.test(t) || hasAny(t, NO)) return 'no';
  if (hasAny(t, PARTNER_YES)) return 'yes';
  return 'unclear';
}
