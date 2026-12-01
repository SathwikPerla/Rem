import { LANGUAGES, isExtraLang, type PatientLang } from '@rem/core';

/** "Bengali · বাংলা" */
export const languageOption = (l: PatientLang) => (l === 'en' ? 'English' : `${LANGUAGES[l].en} · ${LANGUAGES[l].native}`);
export const EXTRA_GROUP = 'Computer-translated · you send it yourself';

/** The options of a language dropdown: Rem's own languages, then the machine-translated ones under their own heading. */
export function LanguageOptions({ languages, label = languageOption }: { languages: readonly PatientLang[]; label?: (l: PatientLang) => string }) {
  const option = (l: PatientLang) => <option key={l} value={l}>{label(l)}</option>;
  const extra = languages.filter(isExtraLang);
  return (
    <>
      {languages.filter((l) => !isExtraLang(l)).map(option)}
      {extra.length > 0 && <optgroup label={EXTRA_GROUP}>{extra.map(option)}</optgroup>}
    </>
  );
}
