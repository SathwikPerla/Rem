import { LANG_NAME, validateTemplates, type Lang, type TemplateDef } from '@rem/core';

/**
 * The submission sheet for Meta (docs/WHATSAPP_TEMPLATES.md), built from the template definitions in packages/core/src/templates.ts.
 * Throws if any template breaks a rule: a bad template fails `npm run templates` (and the tests) instead of being clipped.
 */
export function renderSheet(defs: readonly TemplateDef[], pilot: readonly Lang[], prefix: string): string {
  const issues = validateTemplates(defs, pilot);
  if (issues.length) throw new Error(`Template validation failed:\n${issues.join('\n')}`);
  const langs = (d: TemplateDef) => d.languages.filter((l) => pilot.includes(l) || d.languages.length === 1);
  const out: string[] = [];
  out.push(`# WhatsApp templates (generated: \`npm run templates\`, do not edit by hand)

The text below is generated from \`packages/core/src/templates.ts\`, which is also what the server sends. Edit that file, run \`npm run templates\`, and submit the result.
Pilot languages in this sheet: **${pilot.join(', ')}** (setting \`PILOT_LANGUAGES\`). A language that is not listed here is never sent outside the 24-hour window.

**How to submit** (WhatsApp Manager > Message templates, once per template and language). The name is \`${prefix}<name>\`. Category as shown.
Fill each variable with its sample. Buttons are **quick replies**, in the order shown (the authentication template uses a copy-code button).
**Before submitting, set \`PRIVACY_URL\` to the real privacy page and run \`npm run templates\` again: the link in the consent text below is a placeholder.** Wording changes (including the privacy link) mean a new Meta review. Native-speaker and lawyer review is done on the source file, not in Meta.

**Rules every template here passes** (checked by the tests, and by this command, which fails instead of clipping anything):
fixed text with small variables; no variable at the start or end of a body (authentication templates are fixed by Meta); no two variables next to each other;
no line breaks in variables (medicines are joined with " · "); body at most 1024 characters; at most 3 buttons; a button title at most 20 characters and never an emoji.

| Template | When it is used |
|---|---|
| \`consent_request\` | First message to a patient, and the one nudge at 24 hours. The consent text is frozen (PRODUCT_PLAN 5.6). No medicines in it: safe if the number is wrong |
| \`plan_ready\` | A confirmed plan, when the 24-hour window is closed. "View plan" opens the window and the full plan follows |
| \`dose_reminder\` | A dose reminder and its repeat |
| \`routine_reminder\` | One reminder for a routine (a walk, a diet) with a Done button. An addition to the plan's seven templates: needs the owner's sign-off |
| \`partner_invite\` | Asks an accountability partner to agree. Sent only after the patient approves the partner |
| \`partner_check\` | "Has Ramesh taken ...?" to an agreed partner |
| \`followup_reminder\` | The day before a follow-up visit, 09:00 |
| \`plan_update\` | The doctor changed or stopped something. The exact change follows inside the window |
| \`doctor_alert\` | English, to the doctor: an urgent patient message is waiting. No patient data |
| \`otp\` | English, authentication: the doctor's login code |
`);
  for (const d of defs) {
    out.push(`## \`${prefix}${d.name}\` (${d.category.toLowerCase()})\n`);
    for (const l of langs(d)) {
      const sample = d.params.map((p, i) => `{{${i + 1}}} = ${p.example(l)}`).join(' · ');
      out.push(`**${LANG_NAME[l]} (\`${l}\`)**`);
      out.push('```');
      out.push(d.body[l]!);
      out.push('```');
      out.push(`- Samples: ${sample}`);
      out.push(`- Buttons: ${d.buttonKind === 'none' ? 'none' : (d.buttons[l] ?? []).map((b) => `[${b}]`).join(' ')}`);
      out.push('');
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
