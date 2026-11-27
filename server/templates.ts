import { DEFAULT_PRIVACY_URL, makeTemplates, renderTemplate, validateTemplates, type Lang, type Rendered, type TemplateDef, type TemplateName } from '@rem/core';
import { env, pilotLanguages } from './config';

/** The templates as configured for this deployment (the privacy link is part of the consent text). */
export const TEMPLATES: readonly TemplateDef[] = makeTemplates(env.PRIVACY_URL || DEFAULT_PRIVACY_URL);

const BY_NAME = new Map(TEMPLATES.map((t) => [t.name, t]));
export const templateDef = (name: TemplateName): TemplateDef => BY_NAME.get(name)!;

/**
 * Is there an approved template for this purpose in this language? A language outside PILOT_LANGUAGES was never submitted to Meta,
 * so outside the 24-hour window nothing is sent in it, and never in another language (rule 5).
 */
export const templateSendable = (name: TemplateName, lang: Lang, pilot: readonly Lang[] = pilotLanguages()): boolean =>
  templateDef(name).languages.includes(lang) && (pilot.includes(lang) || templateDef(name).languages.length === 1);

export const render = (name: TemplateName, lang: Lang, values: Record<string, string>): Rendered => renderTemplate(templateDef(name), lang, values);

/** Throws if any template breaks a rule: used at start-up of `npm run templates` and by the tests. Never clips. */
export function assertTemplatesValid(languages: readonly Lang[] = pilotLanguages()): void {
  const issues = validateTemplates(TEMPLATES, languages);
  if (issues.length) throw new Error(`Template validation failed:\n${issues.join('\n')}`);
}
