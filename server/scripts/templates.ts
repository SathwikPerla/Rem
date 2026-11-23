// Prints the WhatsApp templates to submit in Meta Business Manager, from the exact strings the server sends.
import { LANGS, LANG_NAME, T } from '../../src/lib/i18n';
import { env } from '../config';
import { S } from '../strings';

const P = env.WHATSAPP_TEMPLATE_PREFIX;
const rows: string[] = [];
rows.push(`# WhatsApp templates (generated: \`npm run templates\`)

Submit each template below in **WhatsApp Manager → Message templates**, once per language. Names are \`${P}<name>\`.
Category: **Utility** (OTP: **Authentication**). Variable \`{{1}}\` is the message text built by Rem in the patient's language, so the wording is always the approved Rem template text, never free AI text.

Meta does not allow a variable at the very start or end of the body, so every body is \`Rem · {{1}} · Rem\`. If Meta asks for changes, edit them there and keep the **names, languages and button texts** identical, because Rem sends by name.

| Template | When it is used | Buttons (quick replies) |
|---|---|---|
| \`${P}consent\` | first contact, outside the 24-hour window | agree / no |
| \`${P}plan\` | plan sent when the 24-hour window is closed (long plans are split into several messages) | none |
| \`${P}dose_reminder\` | every dose reminder and 15-minute repeat | Taken / Remind later |
| \`${P}partner_check\` | "Has Ramesh taken …?" | Yes / No |
| \`${P}partner_intro\` | tells the partner their role | none |
| \`${P}followup\` | follow-up reminder 1 day before | none |
| \`${P}notice\` | short replies if the window has closed | none |
| \`${P}otp\` | doctor login code (**Authentication** template, "copy code" button, language en) | copy code |

Sample body for review: \`Rem · <example text> · Rem\`.

## Button texts per language (max 20 characters, checked by the tests)
`);
rows.push('| Language | code | Taken | Remind later | Yes | No | consent: agree | consent: no |\n|---|---|---|---|---|---|---|---|');
for (const l of LANGS) rows.push(`| ${LANG_NAME[l]} | \`${l}\` | ${T[l].taken} | ${T[l].remindLater} | ${T[l].yes} | ${T[l].no} | ${S[l].agree} | ${S[l].decline} |`);
rows.push(`
## Example sample texts to paste into the "sample" field
`);
for (const l of LANGS) {
  rows.push(`**${LANG_NAME[l]} (\`${l}\`)**`);
  rows.push(`- dose_reminder: \`Rem · ${l === 'en' ? '8:30 PM: Metformin 500 mg, 1 tablet after dinner' : T[l].taken} · Rem\``);
  rows.push(`- partner_check: \`Rem · ${T[l].partnerCheck.replace('{patient}', 'Ramesh').replace('{medicine}', 'Metformin 500').replace('{time}', '8:30')} · Rem\``);
  rows.push(`- consent: \`Rem · ${S[l].consent.replace(/\{doctor\}/g, 'Dr. Sharma').replace('{clinic}', 'Sharma Clinic')} · Rem\``);
  rows.push('');
}
console.log(rows.join('\n'));
