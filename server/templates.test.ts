import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRIVACY_URL, LANGS, makeTemplates, type TemplateDef } from '@rem/core';
import { pilotLanguages } from './config';
import { renderSheet } from './scripts/templateSheet';
import { TEMPLATES, assertTemplatesValid, templateSendable } from './templates';

describe('the template set as configured', () => {
  it('passes the validator in every language, so the build can never ship a clipped or broken template', () => {
    expect(() => assertTemplatesValid(LANGS)).not.toThrow();
  });
  it('PILOT_LANGUAGES chooses the languages that are generated and sent (default en,hi)', () => {
    expect(pilotLanguages({ PILOT_LANGUAGES: 'en,hi' })).toEqual(['en', 'hi']);
    expect(pilotLanguages({ PILOT_LANGUAGES: ' te , xx,kn' })).toEqual(['te', 'kn']);
    const sheet = renderSheet(TEMPLATES, ['en', 'hi'], 'rem_');
    expect(sheet).toContain('**Hindi (`hi`)**');
    expect(sheet).not.toContain('Telugu (`te`)');
    expect(sheet).toContain('**English (`en`)**'); // the doctor-facing templates are English in any pilot
    expect(renderSheet(TEMPLATES, ['en', 'hi', 'te', 'ta', 'kn'], 'rem_')).toContain('Kannada (`kn`)');
  });
  it('a language outside the pilot cannot be sent as a template, and the doctor templates are always English', () => {
    expect(templateSendable('dose_reminder', 'hi', ['en', 'hi'])).toBe(true);
    expect(templateSendable('dose_reminder', 'te', ['en', 'hi'])).toBe(false);
    expect(templateSendable('doctor_alert', 'en', ['hi'])).toBe(true);
    expect(templateSendable('doctor_alert', 'hi', ['en', 'hi'])).toBe(false);
  });
});

describe('the consent text is frozen (PRODUCT_PLAN 5.6)', () => {
  it('the English template equals the sentence in the plan, word for word', () => {
    const plan = readFileSync('docs/PRODUCT_PLAN.md', 'utf8');
    const frozen = plan.split('\n').find((l) => l.startsWith('> Dr {doctor} ({clinic}) wants to send'))!;
    expect(frozen).toBeTruthy();
    const expected = frozen.replace(/^> /, '').replace(/\*\*/g, '').replace('{link}', DEFAULT_PRIVACY_URL);
    const body = TEMPLATES.find((d) => d.name === 'consent_request')!.body.en!;
    expect(body.replace('{{1}}', '{doctor}').replace('{{2}}', '{clinic}').replace('{{3}}', '{name}').replace('{{4}}', '{doctor}')).toBe(expected);
  });
});

describe('npm run templates', () => {
  it('refuses to produce a sheet from an invalid template (it fails instead of clipping)', () => {
    const bad: TemplateDef[] = makeTemplates(DEFAULT_PRIVACY_URL).map((d) => (d.name === 'dose_reminder' ? { ...d, buttons: { ...d.buttons, en: ['Taken', 'Remind me later today please'] } } : d));
    expect(() => renderSheet(bad, ['en'], 'rem_')).toThrow(/dose_reminder\/en: button "Remind me later today please" is 28 characters \(max 20\)/);
  });
  it('docs/WHATSAPP_TEMPLATES.md is the output of the generator for the default pilot languages (run `npm run templates` after editing a template)', () => {
    const expected = renderSheet(TEMPLATES, ['en', 'hi'], 'rem_');
    expect(readFileSync('docs/WHATSAPP_TEMPLATES.md', 'utf8')).toBe(expected);
  });
  it('the sheet lists every template once per pilot language, with samples and buttons', () => {
    const sheet = renderSheet(TEMPLATES, ['en', 'hi'], 'rem_');
    for (const n of ['consent_request', 'plan_ready', 'dose_reminder', 'partner_invite', 'partner_check', 'followup_reminder', 'plan_update', 'doctor_alert', 'otp']) expect(sheet).toContain(`## \`rem_${n}\``);
    expect(sheet).toContain('- Buttons: [I agree] [No] [Listen]');
    expect(sheet).toContain('{{1}} = Sharma');
  });
});

describe('no machine-generated text reaches a patient (rule 5, PRODUCT_PLAN 11.7)', () => {
  it('the bot, the outbox, the plan and the reminder code never import the LLM or any text generator', async () => {
    const { readdirSync } = await import('node:fs');
    const files = [...readdirSync('server/bot').map((f) => `server/bot/${f}`), 'server/outbox.ts', 'server/inbound.ts', 'server/inbox.ts', 'server/plan.ts', 'server/reminders.ts', 'server/scheduler.ts'];
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/from ['"][^'"]*(anthropic|llm|openai|translat)[^'"]*['"]/i);
  });
});
