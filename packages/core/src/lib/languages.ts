import type { Lang } from '../types';

/**
 * The languages Sarvam translates that Rem has no text of its own for. A patient may choose one: the prescription the doctor sends by hand
 * ("Send to patient") is written in it by machine translation. Rem sends nothing automatically in these languages (no reminders, no bot
 * replies), and never swaps in another language for them (rule 5).
 */
export const EXTRA_LANGS = ['as', 'bn', 'brx', 'doi', 'gu', 'kok', 'ks', 'mai', 'ml', 'mni', 'mr', 'ne', 'or', 'pa', 'sa', 'sat', 'sd', 'ur'] as const;
export type ExtraLang = (typeof EXTRA_LANGS)[number];
/** Any language a patient can read. `Lang` stays the five Rem has full text for. */
export type PatientLang = Lang | ExtraLang;

export const LANGUAGES: Record<PatientLang, { en: string; native: string }> = {
  en: { en: 'English', native: 'English' },
  hi: { en: 'Hindi', native: 'हिन्दी' },
  te: { en: 'Telugu', native: 'తెలుగు' },
  ta: { en: 'Tamil', native: 'தமிழ்' },
  kn: { en: 'Kannada', native: 'ಕನ್ನಡ' },
  as: { en: 'Assamese', native: 'অসমীয়া' },
  bn: { en: 'Bengali', native: 'বাংলা' },
  brx: { en: 'Bodo', native: 'बर’' },
  doi: { en: 'Dogri', native: 'डोगरी' },
  gu: { en: 'Gujarati', native: 'ગુજરાતી' },
  kok: { en: 'Konkani', native: 'कोंकणी' },
  ks: { en: 'Kashmiri', native: 'کٲشُر' },
  mai: { en: 'Maithili', native: 'मैथिली' },
  ml: { en: 'Malayalam', native: 'മലയാളം' },
  mni: { en: 'Manipuri', native: 'ꯃꯩꯇꯩꯂꯣꯟ' },
  mr: { en: 'Marathi', native: 'मराठी' },
  ne: { en: 'Nepali', native: 'नेपाली' },
  or: { en: 'Odia', native: 'ଓଡ଼ିଆ' },
  pa: { en: 'Punjabi', native: 'ਪੰਜਾਬੀ' },
  sa: { en: 'Sanskrit', native: 'संस्कृतम्' },
  sat: { en: 'Santali', native: 'ᱥᱟᱱᱛᱟᱲᱤ' },
  sd: { en: 'Sindhi', native: 'सिन्धी' },
  ur: { en: 'Urdu', native: 'اردو' },
};

export const PATIENT_LANGS = Object.keys(LANGUAGES) as PatientLang[];
export const isExtraLang = (x: unknown): x is ExtraLang => (EXTRA_LANGS as readonly unknown[]).includes(x);
export const isPatientLang = (x: unknown): x is PatientLang => (PATIENT_LANGS as readonly unknown[]).includes(x);
/** For screens and spoken prompts that only have the five: an extra language shows in English there. Never use it to choose what a patient receives. */
export const coreLang = (l: PatientLang | null | undefined): Lang => (l && !isExtraLang(l) ? l : 'en');
export const languageName = (l: PatientLang): string => LANGUAGES[l].en;
