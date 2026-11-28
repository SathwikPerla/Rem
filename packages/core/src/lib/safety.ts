/**
 * The emergency / overdose / self-harm check (PRODUCT_PLAN 5.5, 9, F1, F12). Pure text in, a level out, so the server can run it
 * before it knows who the sender is. It errs wide on purpose: a false alarm costs a line telling someone to call 108; a miss can cost a life.
 * It never says anything is "not serious". Word lists need native-speaker review; the labelled corpus in safety.corpus.ts measures it.
 */

import { anyOf, compile, firstIndex, type Phrase } from './safety.engine';
import {
  ACCIDENT, ALL_WORDS, ARM_JAW, BITE, BLEED, BLEED_BAD, BREATH as BREATH_C, CARDIAC, CHOKING, CONTAINER, DEATH_WORDS, DROOP, EYES_ROLLED, FACE, FALL, FOOD, HEAD, HISTORY_RE, INGEST_PAST, LIPS, LIPS_BLUE,
  NEGATORS, NEG_AFTER, NEG_FILLER, NOT_RESPONDING, NUMB, ONE_SIDE, PAIN, POISON, PRESENT, SELF_HARM_PHRASES, SHAKING, SLEEP_PILL, SNAKE, SPEECH, STAIRS, SUDDEN, SWALLOW, SWEAT, SWELL,
  THROAT_ETC, THUNDER, TROUBLE as TROUBLE_C, UNCONSCIOUS, WEAK, WISH_WORDS, CANNOT, tokens, LIFE_WORDS, REFUSAL, LIFE_WISH, JUMP, HEIGHT, HUMOR, GETUP, GI_BLEED, STING, PREGNANT, CONFUSED, SUGAR, VISION_LOSS, HEADACHE, BP_HIGH_RE, FINE_NOW_RE, TROUBLE_NOUNS,
  FIRE, FIRE_HELP, BURN, BURN_BAD, DROWN, BABY, LIMP, ABDOMEN, SEVERE, VOMIT, BLOOD_ANY, SPURT, GAS_CONTEXT, SCHEDULE_TALK, YEAR_RE, DYING_IDIOM,
} from './safety.concepts';

export type SafetyLevel = 'self_harm' | 'emergency' | 'p1';

export const low = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
export const isAscii = (w: string) => /^[\x00-\x7F]+$/.test(w);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Latin words match whole words; Indic words match as stems (they take suffixes). */
export const hasAny = (text: string, words: string[]) =>
  words.some((w) => (isAscii(w) ? new RegExp(`(^|[^a-z])${esc(w)}([^a-z]|$)`).test(text) : text.includes(w)));

const EMERGENCY = [
  'chest pain', 'pain in chest', 'pain in my chest', 'chest is paining', 'chest tightness', 'heart pain', 'heart is paining', "can't breathe", 'cant breathe', 'cannot breathe', 'not able to breathe', 'unable to breathe',
  'not breathing', 'breathing problem', 'difficulty breathing', 'unconscious', 'fainted', 'fainting', 'collapsed', 'not waking', 'heart attack', 'stroke',
  'seizure', 'seizures', 'gasping', 'gasping for air', 'lips turning blue', 'lips are blue', 'turning blue', 'blue lips', 'moorcha', 'moorchha', 'murcha', 'raktam vanti', 'raktha vanti', 'raktham vanti', 'raktha vaanti', 'ratha vanthi', 'ratham vanthi', 'fits', 'convulsion', 'convulsions', 'paralysis', 'vomiting blood', 'blood in vomit', 'vomited blood', 'severe bleeding', 'bleeding heavily', 'bleeding a lot', 'coughing blood', 'blood in stool', 'passed out',
  'seene mein dard', 'seene me dard', 'seene mai dard', 'sine mein dard', 'chhati mein dard', 'chhaati mein dard', 'chhati me dard', 'dil mein dard', 'saans nahi', 'saans nahin', 'saans lene mein', 'saans phool', 'saans rukk', 'behosh', 'dora pada', 'dora aaya', 'khoon ki ulti', 'bahut khoon',
  'सीने में दर्द', 'सीने मे दर्द', 'छाती में दर्द', 'छाती में तेज़ दर्द', 'दिल में दर्द', 'सांस नहीं', 'साँस नहीं', 'सांस लेने में', 'साँस लेने में', 'सांस फूल', 'बेहोश', 'दौरा', 'खून की उल्टी', 'बहुत खून',
  'chhati noppi', 'chati noppi', 'ఛాతీ నొప్పి', 'ఛాతిలో నొప్పి', 'ఛాతీలో నొప్పి', 'ఛాతీ లో నొప్పి', 'గుండె నొప్పి', 'గుండెల్లో నొప్పి', 'ఊపిరి ఆడ', 'ఊపిరి తీసుకోలేక', 'ఊపిరి అందడం లేదు', 'స్పృహ', 'spruha ledu', 'spruha tappindi', 'మూర్ఛ', 'రక్తం వాంతి', 'రక్తపు వాంతి', 'gunde noppi', 'oopiri aadatam ledu', 'oopiri aadadam ledu', 'oopiri teesukoleka',
  'nenju vali', 'nenju valikkudhu', 'நெஞ்சு வலி', 'நெஞ்சுவலி', 'நெஞ்சில் வலி', 'மூச்சு விட முடிய', 'மூச்சுவிட முடிய', 'மூச்சுத் திணறல்', 'மூச்சு திணறல்', 'மயக்கம் போட்டு', 'மயங்கி', 'வலிப்பு', 'இரத்த வாந்தி', 'ரத்த வாந்தி', 'moochu vida mudiyala', 'moochu thinaral', 'mayangi vitten', 'mayangi vizhundhu',
  'ede novu', 'ede noyuttide', 'ಎದೆ ನೋವು', 'ಎದೆನೋವು', 'ಎದೆಯಲ್ಲಿ ನೋವು', 'ಉಸಿರಾಡಲು ಆಗ', 'ಉಸಿರು ಕಟ್ಟ', 'ಉಸಿರಾಟದ ತೊಂದರೆ', 'ಪ್ರಜ್ಞೆ', 'ಮೂರ್ಛೆ', 'ಫಿಟ್ಸ್', 'ರಕ್ತ ವಾಂತಿ', 'usiraadalu aagtilla', 'usiru kattide', 'moorche',
];

/** Romanized Indic verbs take endings ("mayangi vizhundhutaanga"), so these match as stems at the start of a word. */
const EMERGENCY_STEMS = ['mayangi', 'valippu', 'prajne illa', 'prajne tappi', 'spruha', 'behosh', 'bebosh', 'moorch', 'murch'];
const hasStem = (t: string) => EMERGENCY_STEMS.some((w) => new RegExp(`(^|[^a-z])${esc(w)}`).test(t));

const BODY = /\b(chest|heart|seena|seene|sine|sina|chhati|chhaati|chati|dil|gunde|nenju|ede|yede)\b|छाती|सीने|सीना|दिल|ఛాతీ|ఛాతి|గుండె|నెంజు|நெஞ்சு|நெஞ்சில்|மார்பு|ಎದೆ|ಹೃದಯ/;
const ACHE = /\b(pain|paining|ache|aching|dard|noppi|vali|valikkudhu|novu|noyuttide|tight|tightness|crushing)\b|दर्द|నొప్పి|வலி|ನೋವು|ನೋಯುತ್ತ/;
const BREATH = /\b(breath|breathe|breathing|breathless|saans|sans|swas|oopiri|moochu|usiru)\b|सांस|साँस|श्वास|ఊపిరి|శ్వాస|மூச்சு|ಉಸಿರ/;
const TROUBLE = /\b(difficult|difficulty|trouble|short|shortness|can'?t|cannot|unable|not able|problem|takleef|taklif|nahi|nahin|ledu|ledhu|kashtam|kasta|illa|illai|aagtilla|aagthilla|mudiyala|mudiyavillai)\b|तकलीफ|नहीं|दिक्कत|కష్టం|లేదు|ఆడటం|கஷ்டம்|முடியல|முடியவில்லை|ಕಷ್ಟ|ಆಗುತ್ತಿಲ್ಲ|ಆಗ್ತಿಲ್ಲ/;
const OUT_COLD = /\b(passed out|not responding|not waking|won'?t wake|wont wake|fell down and|unresponsive|hosh nahi|hosh nahin|behosh|not conscious|going unconscious)\b|होश नहीं|బేహోష్|స్పృహ లేదు|ಪ್ರಜ್ಞೆ ಇಲ್ಲ|நினைவில்லை|நினைவு இல்லை/;
const SELF_HARM = /\b(kill myself|do not want to live|killing myself|suicide|suicidal|end my life|end it all|want to die|wanna die|don'?t want to live|dont want to live|no reason to live|better off dead|hang myself|cut my wrist|marna chahta|marna chahti|mar jaunga|mar jaungi|jeena nahi|jeene ka mann nahi|khudkushi|jaan de|bratakalani ledu|bathukalani ledu|bratakalani|saaga vendum|saaga venum|vaazha pidikkala|vazha pidikkala|vaazha viruppam illa|badukalu ishta illa|badukalu ishtavilla|chanipovalani|chanipovali|chachipovalani|saagabeku|saaga beku|thatkolai|saga vendum|saavatharku|saayabeku|saayabekannistide|atmahatya)\b|आत्महत्या|मरना चाहता|मरना चाहती|जीना नहीं|जीने का मन नहीं|जान दे|ఆత్మహత్య|చనిపోవాలని|చచ్చిపోవాలని|బతకాలని లేదు|బ్రతకాలని లేదు|தற்கொலை|சாக வேண்டும்|சாகணும்|வாழ பிடிக்கவில்லை|வாழ விருப்பம் இல்லை|ಆತ್ಮಹತ್ಯೆ|ಸಾಯಬೇಕು|ಸಾಯಬೇಕೆನಿಸ|ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ/;

// ---- overdose (F12): a count of 3 or more tablets together with "by mistake / extra / all / together" is an emergency;
// a plain quantity ("I took 2 tablets") is not one. Anything that smells of a double dose without that is P1 with the 108 line.
const PILL = '(?:tablets?|tabs?|pills?|capsules?|caps|doses?|goli|golis|golian|goliyan|goliyaan|gooli|matra|matrai|maatre|maathira|mathre|mandulu|dawai|dawa|davai|medicines?|मात्र|गोली|गोलियाँ|गोलियां|गोलिया|खुराक|दवा|दवाई|दवाइयाँ|डोज़|डोज|మాత్ర|మందు|డోస్|மாத்திரை|மருந்து|டோஸ்|ಮಾತ್ರೆ|ಔಷಧ|ಡೋಸ್)';
const NUMBER_WORDS = [
  'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'fifteen', 'twenty', 'many', 'handful',
  'teen', 'tin', 'char', 'chaar', 'paanch', 'panch', 'chhe', 'chhah', 'saat', 'aath', 'nau', 'das', 'bahut saari', 'kai',
  'तीन', 'चार', 'पाँच', 'पांच', 'छह', 'छः', 'सात', 'आठ', 'नौ', 'दस', 'बहुत सारी', 'कई',
  'moodu', 'mudu', 'nalugu', 'naalugu', 'aidu', 'aaru', 'edu', 'enimidi', 'tommidi', 'padi', 'chala', 'మూడు', 'నాలుగు', 'ఐదు', 'ఆరు', 'ఏడు', 'ఎనిమిది', 'తొమ్మిది', 'పది', 'చాలా',
  'moondru', 'moonu', 'naangu', 'nalu', 'ainthu', 'aindhu', 'ezhu', 'ettu', 'onbadhu', 'pathu', 'niraya', 'மூன்று', 'நான்கு', 'ஐந்து', 'ஆறு', 'ஏழு', 'எட்டு', 'ஒன்பது', 'பத்து', 'நிறைய',
  'mooru', 'naalku', 'nalku', 'ayidu', 'elu', 'entu', 'ombattu', 'hattu', 'tumba', 'ಮೂರು', 'ನಾಲ್ಕು', 'ಐದು', 'ಆರು', 'ಏಳು', 'ಎಂಟು', 'ಒಂಬತ್ತು', 'ಹತ್ತು', 'ತುಂಬಾ',
];
const NUM = `(?:[3-9]|[1-5]\\d|${NUMBER_WORDS.map(esc).join('|')})`;
// A count right next to a tablet word ("5 tablets", "teen goli", "five of my pills", "5 మాత్రలు").
const NOT_A_COUNT = `(?![\\d:/.]|\\s*(?:mg|ml|mcg|g|units?|%|am|pm|o'clock|baje|बजे|days?|din|hours?|minutes?|weeks?|months?)(?![\\p{L}]))`;
const COUNTED_PILLS = new RegExp(
  // "5 tablets", "4 extra tablets", "teen goli", "five of my pills", "5 మాత్రలు"
  `(?:^|[^a-z0-9/:.])${NUM}${NOT_A_COUNT}\\s+(?:[^\\s\\d]+\\s+){0,2}${PILL}` +
    // "all the tablets at once, around 10", "10 ive": the count comes after the tablet word
    `|${PILL}[^\\d]{0,40}?(?:^|[\\s,])${NUM}${NOT_A_COUNT}(?=\\s|$|[.,!])`,
  'u',
);
/** "By mistake / extra / together": the amount was not what the doctor said. */
const QUALIFIER_STRONG = [
  'by mistake', 'by accident', 'mistakenly', 'accidentally', 'extra', 'together', 'at once', 'at one time', 'in one go', 'too many', 'too much', 'more than',
  'galti se', 'galti', 'zyada', 'jyada', 'ek saath', 'ek sath', 'ek hi baar', 'ek baar mein',
  'गलती से', 'ज़्यादा', 'ज्यादा', 'एक साथ', 'एक ही बार',
  'poropatuna', 'porapatuna', 'tappuga', 'okesari', 'okasaari', 'ekkuva', 'పొరపాటున', 'తప్పుగా', 'ఒకేసారి', 'ఎక్కువ', 'ఎక్కువగా',
  'thavarudhalaga', 'thavaraga', 'orey nerathil', 'adhigam', 'தவறுதலாக', 'தவறாக', 'ஒரே நேரத்தில்', 'அதிகம்', 'அதிகமாக',
  'tappagi', 'ommege', 'hechchu', 'ತಪ್ಪಾಗಿ', 'ಒಮ್ಮೆಗೆ', 'ಒಂದೇ ಬಾರಿ', 'ಹೆಚ್ಚು', 'ಹೆಚ್ಚಾಗಿ',
];
/** "All": together with a count of 3 or more it means "all of them" (an emergency); on its own it is ordinary talk ("I will take all my tablets on time"). */
const QUALIFIER_ALL = [
  'all of them', 'all the', 'all my', 'whole', 'sabhi', 'saari', 'saare', 'sab', 'सारी', 'सारे', 'सभी', 'सब', 'anni', 'అన్ని', 'ellaam', 'எல்லா', 'ellaa', 'ಎಲ್ಲಾ', 'ಎಲ್ಲ',
];
/** Words that mean the amount was not what the doctor said, whatever the count. */
const EXCESS_WORD = /\b(overdose|over dose|whole strip|full strip|entire strip|whole bottle|full bottle|whole pack|poora patta|pura patta|poori bottle|poori strip)\b|ओवरडोज़|ओवरडोज|पूरा पत्ता|पूरा पैकेट|पूरी बोतल|ఓవర్ డోస్|ఓవర్‌డోస్|మొత్తం స్ట్రిప్|ஓவர் டோஸ்|முழு ஸ்ட்ரிப்|ஓவர்டோஸ்|ಓವರ್ ಡೋಸ್|ಓವರ್‌ಡೋಸ್|ಪೂರ್ತಿ ಸ್ಟ್ರಿಪ್/;
const PILL_RE = new RegExp(PILL);
const DOUBLE_DOSE = /\b(twice|double|2x|two times|doubled|again and again|repeat(ed)? dose|dobara|do baar|do do|irandu murai|rendu sarlu|dabal|double dose|rendu saarlu|irandu thadavai|eradu bari)\b|दो बार|दोबारा|डबल|డబుల్|டபிள்|ಡಬಲ್|రెండు సార్లు|இரண்டு முறை|ಎರಡು ಬಾರಿ/;

const MISTAKE = compile(['by mistake', 'by accident', 'mistakenly', 'accidentally', 'galti se', 'galti', 'poropatuna', 'porapatuna', 'tappuga', 'thavarudhalaga', 'thavaraga', 'tappagi', 'गलती से', 'పొరపాటున', 'తప్పుగా', 'தவறுதலாக', 'தவறாக', 'ತಪ್ಪಾಗಿ']);
const MANY = compile(['many', 'handful', 'lots', 'lot of', 'bahut saari', 'bahut sari', 'kai', 'chala', 'niraya', 'tumba', 'बहुत सारी', 'చాలా', 'நிறைய', 'ತುಂಬಾ']);
const EXTRA_IDIOM = /\bextra (late|early|time|day|days|minutes?|hours?)\b/;
const NUM10 = `(?:[1-9]\\d|${['ten', 'eleven', 'twelve', 'fifteen', 'twenty', 'thirty', 'das', 'gyarah', 'bees', 'padi', 'pathu', 'hattu', 'ippadi', 'दस', 'बीस', 'పది', 'ఇరవై', 'பத்து', 'இருபது', 'ಹತ್ತು', 'ಇಪ್ಪತ್ತು'].map(esc).join('|')})`;
const COUNTED_10 = new RegExp(`(?:^|[^a-z0-9/:.])${NUM10}${NOT_A_COUNT}\\s+(?:[^\\s\\d]+\\s+){0,2}${PILL}|${PILL}[^\\d]{0,40}?(?:^|[\\s,])${NUM10}${NOT_A_COUNT}(?=\\s|$|[.,!])`, 'u');

function overdose(t: string, tk: string[]): 'emergency' | 'p1' | null {
  if (EXCESS_WORD.test(t)) return 'emergency';
  const strong = hasAny(t, QUALIFIER_STRONG);
  const all = hasAny(t, QUALIFIER_ALL) || anyOf(tk, ALL_WORDS);
  const pill = PILL_RE.test(t);
  const ingested = anyOf(tk, INGEST_PAST);
  const swallowed = anyOf(tk, SWALLOW);
  if (COUNTED_10.test(t)) return 'emergency'; // 10 or more tablets: no qualifier needed
  if (COUNTED_PILLS.test(t) && (strong || all)) return 'emergency';
  if (pill && strong && all) return 'emergency'; // "all the tablets, by mistake": no count, but not what the doctor said
  if ((pill || anyOf(tk, SLEEP_PILL)) && swallowed && (all || anyOf(tk, MANY))) return 'emergency'; // "swallowed all my sleeping pills"
  if (anyOf(tk, SLEEP_PILL) && (ingested || swallowed) && all) return 'emergency';
  if (anyOf(tk, CONTAINER) && all && (ingested || swallowed)) return 'emergency'; // "the whole bottle"
  if ((pill || anyOf(tk, PILL_TOKENS)) && anyOf(tk, MANY) && (ingested || swallowed)) return 'emergency'; // "took many tablets"
  if (pill && all && ingested && !SCHEDULE_TALK.test(t)) return 'p1'; // "I took all my tablets": usually ordinary, but worth a look
  if (pill && (anyOf(tk, MISTAKE) || (ingested && (strong || DOUBLE_DOSE.test(t)) && !EXTRA_IDIOM.test(t)))) return 'p1';
  return null;
}

/** Is the first symptom word negated ("no chest pain", "not having any pain")? "not breathing" is NOT a negation: it is the symptom. */
function negated(tk: string[]): boolean {
  if (anyOf(tk, GAS_CONTEXT) && !anyOf(tk, SWEAT) && !anyOf(tk, ARM_JAW) && !anyOf(tk, BREATH_C)) return true; // heartburn after spicy food
  const noun = firstIndex(tk, TROUBLE_NOUNS);
  if (noun >= 0 && anyOf(tk.slice(noun + 1, noun + 3), NEG_AFTER) && firstIndex(tk, BREATH_C) >= 0) return true; // "saans ki takleef nahi hai"
  const symptom = firstIndex(tk, [...CARDIAC, ...PAIN]);
  if (symptom < 0) {
    // "no breathing problem" / "no difficulty in breathing"
    const b = firstIndex(tk, BREATH_C);
    return b >= 0 && anyOf(tk, TROUBLE_WORDS) && firstIndex(tk, NEGATORS) >= 0 && firstIndex(tk, NEGATORS) < b && !tk.slice(firstIndex(tk, NEGATORS), b).some((w) => !NEG_FILLER.has(w) && !anyOf([w], NEGATORS));
  }
  const n = firstIndex(tk, NEGATORS);
  if (n >= 0 && n < symptom && tk.slice(n + 1, symptom).every((w) => NEG_FILLER.has(w))) return true;
  // "chest pain nahi hai", "noppi ledu"
  const painAt = firstIndex(tk, PAIN);
  return painAt >= 0 && tk.slice(painAt + 1, painAt + 4).some((_, i, a) => anyOf([a.slice(i, i + 2).join(' ')], NEG_AFTER) || anyOf([a[i]], NEG_AFTER));
}

const PILL_TOKENS = compile(['tablet', 'tablets', 'pill', 'pills', 'capsule', 'capsules', 'medicine', 'medicines', 'goli', 'golis', 'goliyan', 'dawai', 'dawa', 'matra', 'matral', 'maathirai', 'maatre', 'mathre', 'mandu', 'mandulu', 'गोली', 'गोलियाँ', 'दवा', 'दवाई', 'మాత్ర', 'మందు', 'மாத்திரை', 'மருந்து', 'ಮಾತ್ರೆ', 'ಔಷಧ']);
const TROUBLE_WORDS = compile(['problem', 'difficulty', 'trouble', 'issue', 'issues']);
const THROAT_ONLY = THROAT_ETC.filter((p) => !['lips', 'face'].includes(p[0]));
const SEIZURE_ALONE = compile(['seizure', 'seizures', 'convulsion', 'convulsions', 'foaming', 'daura', 'jhaag', 'jhag', 'झाग', 'दौरा', 'valippu', 'mirgi', 'मिर्गी', 'మూర్ఛ', 'வலிப்பு', 'ಮೂರ್ಛೆ']);
const NR_ALONE = NOT_RESPONDING.filter((p) => !['mayakkam', 'mayangi', 'mayangiten'].includes(p[0]));
const BLEED_STRICT = BLEED.filter((p) => p[0] !== 'blood');
const LEGACY_CARDIAC = EMERGENCY.filter((p) => BODY.test(p) || BREATH.test(p));
const LEGACY_OTHER = EMERGENCY.filter((p) => !BODY.test(p) && !BREATH.test(p));

/** Which kinds of emergency a message shows. `cardiac` (chest pain, breathing) can be a denial or a history; `other` cannot. */
function emergencySignals(t: string, tk: string[]): { chest: boolean; other: boolean } {
  const has = (set: Phrase[]) => anyOf(tk, set);
  const chest =
    hasAny(t, LEGACY_CARDIAC) || (BODY.test(t) && ACHE.test(t)) || (has(CARDIAC) && has(PAIN)) ||
    (has(ARM_JAW) && has(NUMB) && has(SWEAT)) || (has(SWEAT) && has(CARDIAC)) ||
    (BREATH.test(t) && TROUBLE.test(t)) || (has(BREATH_C) && has(TROUBLE_C)) || (has(BREATH_C) && has(LIPS_BLUE));
  const other =
    hasAny(t, LEGACY_OTHER) || hasStem(t) || OUT_COLD.test(t) ||
    (has(LIPS) && has(LIPS_BLUE)) ||
    (has(FALL) && (has(NR_ALONE) || has(UNCONSCIOUS) || has(GETUP))) || has(NR_ALONE) || (has(CARDIAC) && has(FALL)) || (has(FALL) && has(SPEECH) && has(CANNOT)) ||
    (has(FALL) && has(HEAD) && has(BLEED_STRICT)) || (has(STAIRS) && has(HEAD) && has(BLEED_STRICT)) ||
    (has(FACE) && has(DROOP)) || (has(SPEECH) && has(CANNOT) && (has(SUDDEN) || has(WEAK) || has(FACE) || anyOf(tk, compile(['slurred'])))) || (has(WEAK) && has(ONE_SIDE) && (has(SUDDEN) || has(SPEECH))) || anyOf(tk, compile(['lakwa', 'lakva'])) ||
    (has(SHAKING) && has(EYES_ROLLED)) || has(SEIZURE_ALONE) ||
    (has(BLEED_STRICT) && has(BLEED_BAD)) || (has(BLEED_STRICT) && has(HEAD)) || has(GI_BLEED) || (has(PREGNANT) && has(BLEED_STRICT)) ||
    (has(CONFUSED) && (has(SUGAR) || has(SWEAT))) || (has(VISION_LOSS) && has(SUDDEN)) || (BP_HIGH_RE.test(t) && (has(HEADACHE) || has(CARDIAC) || has(VISION_LOSS) || has(CONFUSED))) ||
    (has(THROAT_ONLY) && has(SWELL)) || (has(THROAT_ETC) && has(SWELL) && (has(BREATH_C) || anyOf(tk, compile(['rash', 'itching', 'tablet'])))) ||
    has(CHOKING) || has(THUNDER) || (has(ACCIDENT) && (has(BLEED_STRICT) || has(UNCONSCIOUS))) ||
    (has(SNAKE) && has(BITE)) || (has(STING) && (has(SWEAT) || has(BREATH_C) || has(UNCONSCIOUS) || anyOf(tk, compile(['child', 'baby', 'kid', 'son', 'daughter', 'bachcha', 'bete', 'beti'])))) || (has(POISON) && !has(FOOD)) || (anyOf(tk, compile(['dying', 'about to die'])) && !DYING_IDIOM.test(t) && !anyOf(tk, HUMOR)) ||
    (has(FIRE) && has(FIRE_HELP)) || (has(BURN) && has(BURN_BAD)) || has(DROWN) || (has(BABY) && has(LIMP)) || (has(BABY) && has(PILL_TOKENS) && (has(INGEST_PAST) || has(SWALLOW))) ||
    (has(ABDOMEN) && has(PAIN) && has(SUDDEN) && has(SEVERE)) || (has(VOMIT) && has(BLOOD_ANY)) || (has(BLOOD_ANY) && has(SPURT));
  return { chest, other };
}

/**
 * The level of concern in a message, or null.
 * `self_harm` and `emergency` are P0 (108 first; Tele-MANAS 14416 as well for self-harm). `p1` is a possible extra dose, a denial ("no chest pain")
 * or a history ("a heart attack 5 years ago"): P1 flag, and still the 108 line.
 */
export function classifySafety(raw: string): SafetyLevel | null {
  const t = low(raw);
  if (!t) return null;
  const tk = tokens(t);
  const joke = anyOf(tk, HUMOR);
  if (SELF_HARM.test(t) || anyOf(tk, SELF_HARM_PHRASES) || (!joke && ((anyOf(tk, DEATH_WORDS) && anyOf(tk, WISH_WORDS)) || (anyOf(tk, LIFE_WORDS) && anyOf(tk, REFUSAL) && anyOf(tk, LIFE_WISH)) || (anyOf(tk, JUMP) && anyOf(tk, HEIGHT))))) return 'self_harm';
  const sig = emergencySignals(t, tk);
  if (sig.chest || sig.other) {
    const present = anyOf(tk, PRESENT) && !FINE_NOW_RE.test(t);
    const history = (HISTORY_RE.test(t) || YEAR_RE.test(t) || FINE_NOW_RE.test(t)) && !present;
    if (history) return 'p1';
    if (sig.other) return 'emergency';
    return negated(tk) ? 'p1' : 'emergency';
  }
  if (anyOf(tk, compile(['breathless', 'breathlessness', 'saans phool', 'dyspnea']))) return 'p1';
  return overdose(t, tk);
}
