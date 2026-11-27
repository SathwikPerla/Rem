import type { Lang } from './types';
import { LANGS, T, fmtLocal } from './lib/i18n';

/**
 * WhatsApp message templates (PRODUCT_PLAN 5.6). The code is the source of truth: the text below is what is submitted to Meta
 * (`npm run templates` writes docs/WHATSAPP_TEMPLATES.md) and what the server sends. Native-speaker and lawyer review happens on
 * this file in a pull request, and any wording change means a new Meta review.
 *
 * Rules, all enforced by validateTemplate (a failure fails the build and the tests; nothing is ever clipped):
 *  - fixed text with small variables; no variable at the start or end of a body (authentication templates are fixed by Meta and exempt);
 *  - no two variables next to each other; variables never contain line breaks (medicines are joined with " · ");
 *  - body at most 1024 characters, at most 3 buttons, a button title at most 20 characters and never an emoji.
 */

export const TEMPLATE_NAMES = ['consent_request', 'plan_ready', 'dose_reminder', 'routine_reminder', 'partner_invite', 'partner_check', 'followup_reminder', 'plan_update', 'doctor_alert', 'otp'] as const;
export type TemplateName = (typeof TEMPLATE_NAMES)[number];

export interface TemplateParam {
  key: string;
  /** A realistic sample value (Meta asks for one per variable). Must itself obey the limits. */
  example: (lang: Lang) => string;
  /** Longest value the server will put in this variable. A longer value is refused, not cut. */
  maxLen: number;
}

export interface TemplateDef {
  name: TemplateName;
  category: 'UTILITY' | 'AUTHENTICATION';
  /** The languages this template exists in (doctor-facing templates are English only). */
  languages: readonly Lang[];
  /** The variable for {{1}}, {{2}}, ... in order. A key may repeat (the doctor's name appears twice in the consent text). */
  params: readonly TemplateParam[];
  body: Partial<Record<Lang, string>>;
  /** Button titles, in the order of the payloads the sender supplies. */
  buttons: Partial<Record<Lang, readonly string[]>>;
  buttonKind: 'quick_reply' | 'otp' | 'none';
}

export const BODY_MAX = 1024;
export const BUTTON_MAX = 20;
export const BUTTONS_MAX = 3;

const NAME = 80;
const name: TemplateParam = { key: 'name', example: () => 'Ramesh', maxLen: NAME };
const doctor = (key = 'doctor'): TemplateParam => ({ key, example: () => 'Sharma', maxLen: NAME });
const clinic: TemplateParam = { key: 'clinic', example: () => 'Sharma Clinic', maxLen: NAME };
const time: TemplateParam = { key: 'time', example: (l) => fmtLocal('20:30', l), maxLen: 24 };
const medicines: TemplateParam = { key: 'medicines', example: () => 'Metformin 500 mg, 1 tablet · Amlodipine 5 mg, 1 tablet', maxLen: 500 };

const agree: Record<Lang, string> = { en: 'I agree', hi: 'मैं सहमत हूँ', te: 'అంగీకరిస్తున్నాను', ta: 'ஒப்புக்கொள்கிறேன்', kn: 'ಒಪ್ಪುತ್ತೇನೆ' };
const decline: Record<Lang, string> = { en: 'No', hi: 'नहीं', te: 'వద్దు', ta: 'வேண்டாம்', kn: 'ಬೇಡ' };
const listen: Record<Lang, string> = { en: 'Listen', hi: 'सुनें', te: 'వినండి', ta: 'கேளுங்கள்', kn: 'ಕೇಳಿ' };
const viewPlan: Record<Lang, string> = { en: 'View plan', hi: 'योजना देखें', te: 'ప్రణాళిక చూడండి', ta: 'திட்டத்தைப் பார்', kn: 'ಯೋಜನೆ ನೋಡಿ' };
const view: Record<Lang, string> = { en: 'View', hi: 'देखें', te: 'చూడండి', ta: 'பார்க்க', kn: 'ನೋಡಿ' };
const yesTaken: Record<Lang, string> = { en: 'Yes, taken', hi: 'हाँ, ले ली', te: 'అవును, వేసుకున్నారు', ta: 'ஆம், எடுத்தார்', kn: 'ಹೌದು, ತೆಗೆದುಕೊಂಡರು' };
const notYet: Record<Lang, string> = { en: 'Not yet', hi: 'अभी नहीं', te: 'ఇంకా లేదు', ta: 'இன்னும் இல்லை', kn: 'ಇನ್ನೂ ಇಲ್ಲ' };

const perLang = <V>(f: (l: Lang) => V): Record<Lang, V> => Object.fromEntries(LANGS.map((l) => [l, f(l)])) as Record<Lang, V>;
const ALL = LANGS;

/** The seven patient templates plus the doctor alert and the login code. `privacyUrl` is part of the consent text, so changing it means a new Meta review. */
export function makeTemplates(privacyUrl: string): TemplateDef[] {
  return [
    {
      name: 'consent_request', category: 'UTILITY', languages: ALL, buttonKind: 'quick_reply',
      params: [doctor('doctor'), clinic, name, doctor('doctor')],
      body: {
        en: `Dr {{1}} ({{2}}) wants to send medicine reminders for {{3}} to this number using Rem. If you agree, Dr {{4}} will see whether the medicines were taken and what you reply here. Anyone using this phone will see these messages. Send STOP any time. Privacy: ${privacyUrl}`,
        hi: `डॉ. {{1}} ({{2}}) Rem के ज़रिए इस नंबर पर {{3}} के लिए दवा के रिमाइंडर भेजना चाहते हैं। अगर आप सहमत हैं, तो डॉ. {{4}} देख सकेंगे कि दवाइयाँ ली गईं या नहीं और आप यहाँ क्या जवाब देते हैं। इस फ़ोन का उपयोग करने वाला कोई भी ये संदेश देख सकेगा। कभी भी रोकने के लिए STOP भेजें। गोपनीयता: ${privacyUrl}`,
        te: `డా. {{1}} ({{2}}) Rem ద్వారా ఈ నంబర్‌కు {{3}} కోసం మందుల రిమైండర్లు పంపాలనుకుంటున్నారు. మీరు అంగీకరిస్తే, మందులు వేసుకున్నారో లేదో, మీరు ఇక్కడ ఏమి జవాబిస్తారో డా. {{4}} చూడగలరు. ఈ ఫోన్ వాడే ఎవరైనా ఈ సందేశాలను చూడగలరు. ఎప్పుడైనా ఆపడానికి STOP అని పంపండి. గోప్యత: ${privacyUrl}`,
        ta: `டாக்டர் {{1}} ({{2}}) Rem மூலம் இந்த எண்ணுக்கு {{3}} அவர்களுக்கான மருந்து நினைவூட்டல்களை அனுப்ப விரும்புகிறார். நீங்கள் ஒப்புக்கொண்டால், மருந்துகள் எடுக்கப்பட்டனவா என்பதையும் நீங்கள் இங்கே அனுப்பும் பதில்களையும் டாக்டர் {{4}} பார்ப்பார். இந்த ஃபோனைப் பயன்படுத்தும் எவரும் இந்தச் செய்திகளைப் பார்க்க முடியும். எப்போது வேண்டுமானாலும் நிறுத்த STOP என அனுப்பவும். தனியுரிமை: ${privacyUrl}`,
        kn: `ಡಾ. {{1}} ({{2}}) Rem ಮೂಲಕ ಈ ಸಂಖ್ಯೆಗೆ {{3}} ಅವರ ಔಷಧಿ ನೆನಪಿನ ಸಂದೇಶಗಳನ್ನು ಕಳುಹಿಸಲು ಬಯಸುತ್ತಾರೆ. ನೀವು ಒಪ್ಪಿದರೆ, ಔಷಧಿಗಳನ್ನು ತೆಗೆದುಕೊಂಡಿದ್ದೀರಾ ಮತ್ತು ನೀವು ಇಲ್ಲಿ ಏನು ಉತ್ತರಿಸುತ್ತೀರಿ ಎಂಬುದನ್ನು ಡಾ. {{4}} ನೋಡುತ್ತಾರೆ. ಈ ಫೋನ್ ಬಳಸುವ ಯಾರಾದರೂ ಈ ಸಂದೇಶಗಳನ್ನು ನೋಡಬಹುದು. ಯಾವಾಗ ಬೇಕಾದರೂ ನಿಲ್ಲಿಸಲು STOP ಎಂದು ಕಳುಹಿಸಿ. ಗೌಪ್ಯತೆ: ${privacyUrl}`,
      },
      buttons: perLang((l) => [agree[l], decline[l], listen[l]]),
    },
    {
      name: 'plan_ready', category: 'UTILITY', languages: ALL, buttonKind: 'quick_reply',
      params: [doctor(), clinic, name],
      body: {
        en: 'After your visit, Dr {{1}} ({{2}}) has a medicine plan ready for {{3}}. Tap View plan to read it here on WhatsApp.',
        hi: 'आपकी जाँच के बाद डॉ. {{1}} ({{2}}) ने {{3}} के लिए दवा की योजना तैयार की है। इसे यहाँ WhatsApp पर पढ़ने के लिए योजना देखें दबाएँ।',
        te: 'మీ సందర్శన తర్వాత డా. {{1}} ({{2}}) {{3}} కోసం మందుల ప్రణాళికను సిద్ధం చేశారు. దీన్ని ఇక్కడ WhatsApp లో చదవడానికి ప్రణాళిక చూడండి నొక్కండి.',
        ta: 'உங்கள் வருகைக்குப் பிறகு டாக்டர் {{1}} ({{2}}) {{3}} அவர்களுக்கான மருந்துத் திட்டத்தைத் தயார் செய்துள்ளார். இங்கே WhatsApp-ல் படிக்க திட்டத்தைப் பார் என்பதை அழுத்தவும்.',
        kn: 'ನಿಮ್ಮ ಭೇಟಿಯ ನಂತರ ಡಾ. {{1}} ({{2}}) {{3}} ಅವರಿಗಾಗಿ ಔಷಧಿ ಯೋಜನೆಯನ್ನು ಸಿದ್ಧಪಡಿಸಿದ್ದಾರೆ. ಅದನ್ನು ಇಲ್ಲಿ WhatsApp ನಲ್ಲಿ ಓದಲು ಯೋಜನೆ ನೋಡಿ ಒತ್ತಿ.',
      },
      buttons: perLang((l) => [viewPlan[l]]),
    },
    {
      name: 'dose_reminder', category: 'UTILITY', languages: ALL, buttonKind: 'quick_reply',
      params: [name, time, medicines],
      body: {
        en: `Medicine time, {{1}} ({{2}}). Please take: {{3}}. After taking, tap ${T.en.taken}.`,
        hi: `दवा का समय, {{1}} जी ({{2}})। कृपया लें: {{3}}। लेने के बाद "${T.hi.taken}" दबाएँ।`,
        te: `మందుల సమయం, {{1}} గారు ({{2}}). దయచేసి వేసుకోండి: {{3}}. వేసుకున్న తర్వాత "${T.te.taken}" నొక్కండి.`,
        ta: `மருந்து நேரம், {{1}} அவர்களே ({{2}}). தயவுசெய்து எடுத்துக்கொள்ளுங்கள்: {{3}}. எடுத்த பிறகு "${T.ta.taken}" அழுத்தவும்.`,
        kn: `ಔಷಧಿ ಸಮಯ, {{1}} ಅವರೇ ({{2}}). ದಯವಿಟ್ಟು ತೆಗೆದುಕೊಳ್ಳಿ: {{3}}. ತೆಗೆದುಕೊಂಡ ನಂತರ "${T.kn.taken}" ಒತ್ತಿ.`,
      },
      buttons: perLang((l) => [T[l].taken, T[l].remindLater]),
    },
    {
      // Not in the plan's list of seven: a routine (a walk, a diet) is not "medicine time", and its one button is Done, not Taken. Needs the owner's sign-off and a Meta review.
      name: 'routine_reminder', category: 'UTILITY', languages: ALL, buttonKind: 'quick_reply',
      params: [name, time, { key: 'routine', example: () => 'Walk 30 minutes', maxLen: 120 }],
      body: {
        en: `Rem reminder, {{1}} ({{2}}): {{3}}. After you have done it, tap ${T.en.done}.`,
        hi: `Rem की याद दिलाना, {{1}} जी ({{2}}): {{3}}। कर लेने के बाद "${T.hi.done}" दबाएँ।`,
        te: `Rem గుర్తు, {{1}} గారు ({{2}}): {{3}}. చేసిన తర్వాత "${T.te.done}" నొక్కండి.`,
        ta: `Rem நினைவூட்டல், {{1}} அவர்களே ({{2}}): {{3}}. செய்த பிறகு "${T.ta.done}" அழுத்தவும்.`,
        kn: `Rem ನೆನಪಿಸುವಿಕೆ, {{1}} ಅವರೇ ({{2}}): {{3}}. ಮಾಡಿದ ನಂತರ "${T.kn.done}" ಒತ್ತಿ.`,
      },
      buttons: perLang((l) => [T[l].done]),
    },
    {
      name: 'partner_invite', category: 'UTILITY', languages: ALL, buttonKind: 'quick_reply',
      params: [name, doctor()],
      body: {
        en: 'Hello, this is Rem. {{1}}, a patient of Dr {{2}}, has asked Rem to message you if they do not confirm a dose. You will only see the medicine name and time. Tap I agree to help, or No.',
        hi: 'नमस्ते, यह Rem है। {{1}} जी, जो डॉ. {{2}} के मरीज़ हैं, ने कहा है कि अगर वे दवा की पुष्टि न करें तो Rem आपको संदेश भेजे। आपको केवल दवा का नाम और समय दिखेगा। मदद के लिए "मैं सहमत हूँ" दबाएँ, या "नहीं"।',
        te: 'నమస్కారం, ఇది Rem. {{1}} గారు, డా. {{2}} గారి రోగి, మందు వేసుకున్నట్లు నిర్ధారించకపోతే మీకు సందేశం పంపమని Rem ను కోరారు. మీకు మందు పేరు మరియు సమయం మాత్రమే కనిపిస్తాయి. సహాయం చేయడానికి "అంగీకరిస్తున్నాను" నొక్కండి, లేదా "వద్దు".',
        ta: 'வணக்கம், இது Rem. {{1}} அவர்கள், டாக்டர் {{2}} அவர்களின் நோயாளி, மருந்தை உறுதி செய்யவில்லை என்றால் உங்களுக்குச் செய்தி அனுப்ப Rem-ஐக் கேட்டுள்ளார். உங்களுக்கு மருந்தின் பெயரும் நேரமும் மட்டுமே தெரியும். உதவ "ஒப்புக்கொள்கிறேன்" அழுத்தவும், அல்லது "வேண்டாம்".',
        kn: 'ನಮಸ್ಕಾರ, ಇದು Rem. {{1}} ಅವರು, ಡಾ. {{2}} ಅವರ ರೋಗಿ, ಔಷಧಿ ತೆಗೆದುಕೊಂಡಿದ್ದನ್ನು ದೃಢೀಕರಿಸದಿದ್ದರೆ ನಿಮಗೆ ಸಂದೇಶ ಕಳುಹಿಸಲು Rem ಅನ್ನು ಕೇಳಿದ್ದಾರೆ. ನಿಮಗೆ ಔಷಧಿಯ ಹೆಸರು ಮತ್ತು ಸಮಯ ಮಾತ್ರ ಕಾಣಿಸುತ್ತದೆ. ಸಹಾಯ ಮಾಡಲು "ಒಪ್ಪುತ್ತೇನೆ" ಒತ್ತಿ, ಅಥವಾ "ಬೇಡ".',
      },
      buttons: perLang((l) => [agree[l], decline[l]]),
    },
    {
      name: 'partner_check', category: 'UTILITY', languages: ALL, buttonKind: 'quick_reply',
      params: [name, time, medicines],
      body: {
        en: 'Rem check: has {{1}} taken the {{2}} medicines ({{3}})? Please tap an answer.',
        hi: 'Rem की जाँच: क्या {{1}} जी ने {{2}} की दवाइयाँ ({{3}}) ले ली हैं? कृपया एक जवाब दबाएँ।',
        te: 'Rem తనిఖీ: {{1}} గారు {{2}} మందులు ({{3}}) వేసుకున్నారా? దయచేసి ఒక జవాబు నొక్కండి.',
        ta: 'Rem சரிபார்ப்பு: {{1}} அவர்கள் {{2}} மருந்துகளை ({{3}}) எடுத்துக்கொண்டாரா? தயவுசெய்து ஒரு பதிலை அழுத்தவும்.',
        kn: 'Rem ಪರಿಶೀಲನೆ: {{1}} ಅವರು {{2}} ಔಷಧಿಗಳನ್ನು ({{3}}) ತೆಗೆದುಕೊಂಡಿದ್ದಾರೆಯೇ? ದಯವಿಟ್ಟು ಒಂದು ಉತ್ತರವನ್ನು ಒತ್ತಿ.',
      },
      buttons: perLang((l) => [yesTaken[l], notYet[l]]),
    },
    {
      name: 'followup_reminder', category: 'UTILITY', languages: ALL, buttonKind: 'none',
      params: [doctor(), clinic],
      body: {
        en: 'Reminder from Rem: your visit to Dr {{1}} ({{2}}) is tomorrow.',
        hi: 'Rem की ओर से याद दिलाना: कल आपकी डॉ. {{1}} ({{2}}) के पास जाँच है।',
        te: 'Rem నుండి గుర్తు: రేపు డా. {{1}} ({{2}}) వద్ద మీ సందర్శన ఉంది.',
        ta: 'Rem நினைவூட்டல்: நாளை டாக்டர் {{1}} ({{2}}) அவர்களிடம் உங்கள் வருகை உள்ளது.',
        kn: 'Rem ನೆನಪಿಸುವಿಕೆ: ನಾಳೆ ಡಾ. {{1}} ({{2}}) ಅವರ ಬಳಿ ನಿಮ್ಮ ಭೇಟಿ ಇದೆ.',
      },
      buttons: {},
    },
    {
      name: 'plan_update', category: 'UTILITY', languages: ALL, buttonKind: 'quick_reply',
      params: [doctor(), clinic],
      body: {
        en: 'Dr {{1}} ({{2}}) has made a change to your medicine reminders. Please read it before changing how you take any medicine.',
        hi: 'डॉ. {{1}} ({{2}}) ने आपके दवा रिमाइंडर में बदलाव किया है। कोई भी दवा लेने का तरीका बदलने से पहले इसे पढ़ लें।',
        te: 'డా. {{1}} ({{2}}) మీ మందుల రిమైండర్లలో మార్పు చేశారు. ఏ మందునైనా వేసుకునే విధానం మార్చే ముందు దయచేసి దీన్ని చదవండి.',
        ta: 'டாக்டர் {{1}} ({{2}}) உங்கள் மருந்து நினைவூட்டல்களில் மாற்றம் செய்துள்ளார். எந்த மருந்தையும் எடுக்கும் முறையை மாற்றுவதற்கு முன் தயவுசெய்து இதைப் படிக்கவும்.',
        kn: 'ಡಾ. {{1}} ({{2}}) ನಿಮ್ಮ ಔಷಧಿ ನೆನಪಿನ ಸಂದೇಶಗಳಲ್ಲಿ ಬದಲಾವಣೆ ಮಾಡಿದ್ದಾರೆ. ಯಾವುದೇ ಔಷಧಿ ತೆಗೆದುಕೊಳ್ಳುವ ವಿಧಾನವನ್ನು ಬದಲಾಯಿಸುವ ಮೊದಲು ದಯವಿಟ್ಟು ಇದನ್ನು ಓದಿ.',
      },
      buttons: perLang((l) => [view[l]]),
    },
    {
      name: 'doctor_alert', category: 'UTILITY', languages: ['en'], buttonKind: 'none',
      params: [clinic],
      body: { en: 'Rem: an urgent patient message is waiting at {{1}}. Open Rem.' },
      buttons: {},
    },
    {
      name: 'otp', category: 'AUTHENTICATION', languages: ['en'], buttonKind: 'otp',
      params: [{ key: 'code', example: () => '482915', maxLen: 8 }],
      body: { en: '{{1}} is your Rem verification code. For your security, do not share this code.' },
      buttons: { en: ['Copy code'] },
    },
  ];
}

/** A placeholder for development and tests only: it is not a real address. Production must set PRIVACY_URL (the server refuses to start without it). */
export const DEFAULT_PRIVACY_URL = 'https://example.invalid/privacy';

// ---------------- validation ----------------

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|‍|️/u;
const VAR = /\{\{(\d+)\}\}/g;
const cp = (s: string) => [...s].length;

/** Every problem with one template in one language (empty = fine). */
export function validateTemplate(def: TemplateDef, lang: Lang): string[] {
  const at = `${def.name}/${lang}`;
  const issues: string[] = [];
  const fail = (m: string) => issues.push(`${at}: ${m}`);
  if (!/^[a-z0-9_]{1,60}$/.test(def.name)) fail('name must be lowercase letters, digits and underscores');
  const body = def.body[lang];
  if (body === undefined) return [`${at}: no body for this language`];

  if (cp(body) > BODY_MAX) fail(`body is ${cp(body)} characters (max ${BODY_MAX})`);
  const nums = [...body.matchAll(VAR)].map((m) => Number(m[1]));
  const expected = nums.map((_, i) => i + 1);
  if (nums.length !== def.params.length) fail(`body has ${nums.length} variables but ${def.params.length} parameters are defined`);
  else if (nums.some((n, i) => n !== expected[i])) fail('variables must be {{1}}, {{2}}, ... in order of appearance');
  if (body.replace(VAR, '').includes('{') || body.replace(VAR, '').includes('}')) fail('stray braces in the body (an unfilled placeholder?)');
  if (def.category !== 'AUTHENTICATION') {
    if (/^\s*\{\{/.test(body)) fail('a variable at the start of the body');
    if (/\}\}\s*$/.test(body)) fail('a variable at the end of the body');
  }
  if (/\}\}\s*\{\{/.test(body)) fail('two variables next to each other');
  if (/\n\s*\n\s*\n/.test(body)) fail('more than one blank line in a row');

  def.params.forEach((p, i) => {
    const ex = p.example(lang);
    if (!ex.trim()) fail(`parameter ${i + 1} (${p.key}) has no sample value`);
    if (/[\n\r\t]/.test(ex)) fail(`sample for ${p.key} contains a line break or tab`);
    if (/ {4,}/.test(ex)) fail(`sample for ${p.key} contains 4 or more spaces in a row`);
    if (cp(ex) > p.maxLen) fail(`sample for ${p.key} is longer than its limit (${p.maxLen})`);
  });

  const buttons = def.buttons[lang] ?? [];
  if (def.buttonKind === 'none' && buttons.length) fail('buttons given for a template without buttons');
  if (def.buttonKind !== 'none' && !buttons.length) fail('no button titles for this language');
  if (buttons.length > BUTTONS_MAX) fail(`${buttons.length} buttons (max ${BUTTONS_MAX})`);
  if (new Set(buttons).size !== buttons.length) fail('two buttons have the same title');
  for (const b of buttons) {
    if (!b.trim()) fail('an empty button title');
    if (cp(b) > BUTTON_MAX) fail(`button "${b}" is ${cp(b)} characters (max ${BUTTON_MAX})`);
    if (EMOJI.test(b)) fail(`button "${b}" contains an emoji`);
  }
  return issues;
}

/** Validates every template in every language it exists in. */
export function validateTemplates(defs: readonly TemplateDef[], languages: readonly Lang[] = LANGS): string[] {
  return defs.flatMap((d) => d.languages.filter((l) => languages.includes(l) || d.languages.length === 1).flatMap((l) => validateTemplate(d, l)));
}

// ---------------- rendering ----------------

export class TemplateParamError extends Error {}

/** A value for a variable: line breaks become " · " (WhatsApp forbids them), long runs of spaces shrink. Too long = refused, never cut. */
export function cleanParam(p: TemplateParam, value: string): string {
  const v = value.replace(/\s*[\r\n]+\s*/g, ' · ').replace(/\t/g, ' ').replace(/ {4,}/g, '   ').trim();
  if (!v) throw new TemplateParamError(`parameter ${p.key} is empty`);
  if (cp(v) > p.maxLen) throw new TemplateParamError(`parameter ${p.key} is longer than ${p.maxLen} characters`);
  return v;
}

export interface Rendered {
  /** The ordered variable values, as sent to WhatsApp. */
  params: string[];
  /** The full text (the session version of the same message). */
  text: string;
  buttons: readonly string[];
}

/** The fixed text with its variables filled in, for sending inside the 24-hour window; the same values go to WhatsApp as the template parameters outside it. */
export function renderTemplate(def: TemplateDef, lang: Lang, values: Readonly<Record<string, string>>): Rendered {
  const body = def.body[lang];
  if (body === undefined) throw new TemplateParamError(`${def.name} has no ${lang} version`);
  const params = def.params.map((p) => {
    const v = values[p.key];
    if (v === undefined) throw new TemplateParamError(`parameter ${p.key} missing`);
    return cleanParam(p, v);
  });
  return { params, text: body.replace(VAR, (_m, n: string) => params[Number(n) - 1]), buttons: def.buttons[lang] ?? [] };
}

/** "Dr" is part of the template text, so a stored name like "Dr. Sharma" is passed as "Sharma". */
export const bareDoctorName = (n: string) => n.replace(/^\s*(dr|डॉ|డా|டாக்டர்|ಡಾ)\.?\s+/i, '').trim() || n.trim();
