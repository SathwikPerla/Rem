import { type ExtraLang } from '@rem/core';

const URL = 'https://api.sarvam.ai/translate';

/** Sarvam's code for each language (Odia is `od-IN` there). */
export const sarvamCode = (l: ExtraLang | 'en') => (l === 'or' ? 'od-IN' : `${l}-IN`);

/** The script a translation must be written in: an answer left in English (or in another script) is refused, never sent (rule 5). */
const SCRIPT: Record<ExtraLang, RegExp> = {
  as: /\p{Script=Bengali}/u, bn: /\p{Script=Bengali}/u, brx: /\p{Script=Devanagari}/u, doi: /\p{Script=Devanagari}/u, gu: /\p{Script=Gujarati}/u,
  kok: /\p{Script=Devanagari}/u, ks: /\p{Script=Arabic}/u, mai: /\p{Script=Devanagari}/u, ml: /\p{Script=Malayalam}/u, mni: /\p{Script=Meetei_Mayek}/u,
  mr: /\p{Script=Devanagari}/u, ne: /\p{Script=Devanagari}/u, or: /\p{Script=Oriya}/u, pa: /\p{Script=Gurmukhi}/u, sa: /\p{Script=Devanagari}/u,
  sat: /\p{Script=Ol_Chiki}/u, sd: /\p{Script=Devanagari}|\p{Script=Arabic}/u, ur: /\p{Script=Arabic}/u,
};
export const inScript = (text: string, l: ExtraLang) => SCRIPT[l].test(text);

/** Every number in a line, in order of value. Native digits count as different on purpose: the request asks for 0-9. */
const numbers = (s: string) => (s.match(/\d+(?:\.\d+)?|[½¼¾]/g) ?? []).sort().join(' ');
export const sameNumbers = (a: string, b: string) => numbers(a) === numbers(b);

export class TranslateError extends Error {
  constructor(readonly reason: 'not_configured' | 'unavailable' | 'unsafe', readonly line = '') {
    super(reason);
  }
}

/** One short line, translated. Throws on any failure: the caller sends nothing rather than something half translated. */
export async function sarvamTranslate(text: string, from: ExtraLang | 'en', to: ExtraLang | 'en', key: string, timeoutMs = 6000): Promise<string> {
  let res: Response;
  try {
    res = await fetch(URL, {
      method: 'POST',
      headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: text, source_language_code: sarvamCode(from), target_language_code: sarvamCode(to), model: 'sarvam-translate:v1', mode: 'formal', numerals_format: 'international' }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new TranslateError('unavailable');
  }
  if (!res.ok) throw new TranslateError('unavailable', `HTTP ${res.status}`);
  const out = ((await res.json().catch(() => null)) as { translated_text?: unknown } | null)?.translated_text;
  if (typeof out !== 'string' || !out.trim()) throw new TranslateError('unavailable');
  return out.replace(/\s+/g, ' ').trim();
}
