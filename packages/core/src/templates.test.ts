import { describe, expect, it } from 'vitest';
import { LANGS } from './lib/i18n';
import {
  BODY_MAX, BUTTON_MAX, DEFAULT_PRIVACY_URL, TEMPLATE_NAMES, TemplateParamError, bareDoctorName, cleanParam, makeTemplates, renderTemplate, validateTemplate, validateTemplates, type TemplateDef,
} from './templates';

const defs = makeTemplates(DEFAULT_PRIVACY_URL);
const named = (n: string) => defs.find((d) => d.name === n)!;

describe('every template x language passes the validator (a failure fails the build, nothing is clipped)', () => {
  for (const d of defs) {
    for (const l of d.languages) {
      it(`${d.name} / ${l}`, () => {
        expect(validateTemplate(d, l)).toEqual([]);
      });
    }
  }
  it('the patient templates (the plan\'s seven plus routine_reminder) exist in all five languages; the doctor alert and the login code in English', () => {
    expect(defs.map((d) => d.name)).toEqual([...TEMPLATE_NAMES]);
    for (const n of ['consent_request', 'plan_ready', 'dose_reminder', 'routine_reminder', 'partner_invite', 'partner_check', 'followup_reminder', 'plan_update']) expect(named(n).languages).toEqual(LANGS);
    expect(named('doctor_alert').languages).toEqual(['en']);
    expect(named('otp').languages).toEqual(['en']);
    expect(named('otp').category).toBe('AUTHENTICATION');
    expect(validateTemplates(defs)).toEqual([]);
  });
  it('button titles are at most 20 characters, there are at most 3 buttons, and none contains an emoji', () => {
    for (const d of defs) for (const l of d.languages) {
      const b = d.buttons[l] ?? [];
      expect(b.length, `${d.name}/${l}`).toBeLessThanOrEqual(3);
      for (const t of b) {
        expect([...t].length, `${d.name}/${l}: ${t}`).toBeLessThanOrEqual(BUTTON_MAX);
        expect(/\p{Extended_Pictographic}/u.test(t), `${d.name}/${l}: ${t}`).toBe(false);
      }
    }
  });
  it('Telugu and Tamil "Remind later" fit now that the emoji is gone (they were 22 and 21 with it)', () => {
    expect([...named('dose_reminder').buttons.te![1]].length).toBeLessThanOrEqual(20);
    expect([...named('dose_reminder').buttons.ta![1]].length).toBeLessThanOrEqual(20);
  });
});

describe('the validator catches each broken rule', () => {
  const base = (over: Partial<TemplateDef> & { body?: string }): TemplateDef => ({
    name: 'dose_reminder', category: 'UTILITY', languages: ['en'], buttonKind: 'quick_reply',
    params: [{ key: 'name', example: () => 'Ramesh', maxLen: 80 }], buttons: { en: ['Taken'] }, ...over, body: { en: over.body ?? 'Hello {{1}}, take your medicine now.' },
  });
  const problems = (d: TemplateDef) => validateTemplate(d, 'en').join('\n');
  it('a variable at the start or at the end of the body', () => {
    expect(problems(base({ body: '{{1}} take your medicine now.' }))).toMatch(/start/);
    expect(problems(base({ body: 'Please take your medicine, {{1}}' }))).toMatch(/end/);
    expect(problems(base({ body: 'Please take your medicine, {{1}}   ' }))).toMatch(/end/);
  });
  it('two variables next to each other, wrong numbering, count mismatch, stray braces', () => {
    const two: TemplateDef['params'] = [{ key: 'a', example: () => 'x', maxLen: 9 }, { key: 'b', example: () => 'y', maxLen: 9 }];
    expect(problems(base({ params: two, body: 'Hello {{1}} {{2}} there.' }))).toMatch(/next to each other/);
    expect(problems(base({ params: two, body: 'Hello {{2}} and {{1}} there.' }))).toMatch(/in order/);
    expect(problems(base({ body: 'Hello {{1}} and {{2}} there.' }))).toMatch(/2 variables but 1 parameters/);
    expect(problems(base({ body: 'Hello {{1}} {name} there.' }))).toMatch(/stray braces/);
  });
  it('a body over 1024 characters', () => {
    expect(problems(base({ body: `Hello {{1}} ${'x'.repeat(BODY_MAX)} end.` }))).toMatch(/max 1024/);
  });
  it('more than 3 buttons, a long title, an emoji in a title, an empty title, duplicates, missing titles', () => {
    expect(problems(base({ buttons: { en: ['a', 'b', 'c', 'd'] } }))).toMatch(/4 buttons/);
    expect(problems(base({ buttons: { en: ['x'.repeat(21)] } }))).toMatch(/max 20/);
    expect(problems(base({ buttons: { en: ['Taken ✅'] } }))).toMatch(/emoji/);
    expect(problems(base({ buttons: { en: ['⏰ Later'] } }))).toMatch(/emoji/);
    expect(problems(base({ buttons: { en: [' '] } }))).toMatch(/empty/);
    expect(problems(base({ buttons: { en: ['Same', 'Same'] } }))).toMatch(/same title/);
    expect(problems(base({ buttons: {} }))).toMatch(/no button titles/);
    expect(problems(base({ buttonKind: 'none', buttons: { en: ['x'] } }))).toMatch(/without buttons/);
  });
  it('a sample with a line break or one that is longer than its limit', () => {
    expect(problems(base({ params: [{ key: 'name', example: () => 'a\nb', maxLen: 80 }] }))).toMatch(/line break/);
    expect(problems(base({ params: [{ key: 'name', example: () => 'x'.repeat(10), maxLen: 5 }] }))).toMatch(/longer than its limit/);
  });
  it('a language the template has no text for, and a bad name', () => {
    expect(validateTemplate(base({}), 'hi')).toEqual(['dose_reminder/hi: no body for this language']);
    expect(problems(base({ name: 'Dose Reminder' as never }))).toMatch(/lowercase/);
  });
  it('a failing set is reported with every problem, so a build fails on it', () => {
    const broken = [base({ body: '{{1}} hi' }), base({ buttons: { en: ['⏰'] } })];
    expect(validateTemplates(broken, ['en']).length).toBe(2);
  });
  it('the authentication template is exempt from the start/end rule (Meta fixes its text)', () => {
    expect(validateTemplate(named('otp'), 'en')).toEqual([]);
    expect(/^\{\{1\}\}/.test(named('otp').body.en!)).toBe(true);
  });
});

describe('the consent text is frozen (PRODUCT_PLAN 5.6)', () => {
  it('the buttons are I agree / No / Listen', () => {
    expect(named('consent_request').buttons.en).toEqual(['I agree', 'No', 'Listen']);
  });
  it('the plan_update text is the one in section 5.6', () => {
    expect(named('plan_update').body.en).toBe('Dr {{1}} ({{2}}) has made a change to your medicine reminders. Please read it before changing how you take any medicine.');
  });
  it('the consent text names the person and has no medicines (safe if the number is wrong)', () => {
    for (const l of LANGS) {
      const r = renderTemplate(named('consent_request'), l, { doctor: 'Sharma', clinic: 'Sharma Clinic', name: 'Ramesh' });
      expect(r.text).toContain('Ramesh');
      expect(r.text).not.toMatch(/\{\{|Metformin/);
      expect(r.params).toEqual(['Sharma', 'Sharma Clinic', 'Ramesh', 'Sharma']);
    }
  });
});

describe('rendering', () => {
  const dose = named('dose_reminder');
  it('fills the variables in order and returns the template parameters', () => {
    const r = renderTemplate(dose, 'en', { name: 'Ramesh', time: '8:30 PM', medicines: 'Metformin 500 mg, 1 tablet' });
    expect(r.params).toEqual(['Ramesh', '8:30 PM', 'Metformin 500 mg, 1 tablet']);
    expect(r.text).toBe('Medicine time, Ramesh (8:30 PM). Please take: Metformin 500 mg, 1 tablet. After taking, tap Taken.');
    expect(r.buttons).toEqual(['Taken', 'Remind later']);
  });
  it('a missing, empty or too long value is refused, never cut', () => {
    expect(() => renderTemplate(dose, 'en', { name: 'R', time: '8' })).toThrow(TemplateParamError);
    expect(() => renderTemplate(dose, 'en', { name: ' ', time: '8', medicines: 'x' })).toThrow(/empty/);
    expect(() => renderTemplate(dose, 'en', { name: 'x'.repeat(81), time: '8', medicines: 'x' })).toThrow(/longer than 80/);
  });
  it('line breaks inside a variable become " · " (WhatsApp forbids them)', () => {
    expect(cleanParam(dose.params[2], 'Metformin\nAmlodipine')).toBe('Metformin · Amlodipine');
    expect(cleanParam(dose.params[2], 'a        b')).toBe('a   b');
  });
  it('"Dr" is part of the template text, so a stored "Dr. Sharma" is passed as "Sharma"', () => {
    expect(bareDoctorName('Dr. Sharma')).toBe('Sharma');
    expect(bareDoctorName('Dr Rao')).toBe('Rao');
    expect(bareDoctorName('Sharma')).toBe('Sharma');
    expect(bareDoctorName('Dr.')).toBe('Dr.');
  });
  it('every template renders in every language it exists in (with its own sample values)', () => {
    for (const d of defs) for (const l of d.languages) {
      const values = Object.fromEntries(d.params.map((p) => [p.key, p.example(l)]));
      expect(renderTemplate(d, l, values).text, `${d.name}/${l}`).not.toMatch(/\{\{/);
    }
  });
});
