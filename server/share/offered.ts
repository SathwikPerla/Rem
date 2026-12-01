import { EXTRA_LANGS, isExtraLang, type ExtraLang, type PatientLang } from '@rem/core';
import { env, pilotLanguages } from '../config';
import generated from './words.generated.json';
import type { ShareWord } from './words';

export const WORDS = generated as Partial<Record<ExtraLang, Record<ShareWord, string>>>;

/** The extra languages a prescription can be sent in here: Sarvam is set up and the language's word list passed its checks. */
export const extraLanguages = (key: string | undefined = env.SARVAM_API_KEY): ExtraLang[] => (key ? EXTRA_LANGS.filter((l) => !!WORDS[l]) : []);

/** What a doctor may choose for a clinic or a patient: the languages Rem has its own text for (PILOT_LANGUAGES), then the machine-translated ones. */
export const offeredLanguages = (): PatientLang[] => [...pilotLanguages(), ...extraLanguages()];
export const isOfferedLang = (x: unknown): x is PatientLang => (offeredLanguages() as unknown[]).includes(x);
/** A saved patient or partner in a language Rem sends nothing in by itself. */
export const sentByHandOnly = (l: unknown): boolean => isExtraLang(l);
