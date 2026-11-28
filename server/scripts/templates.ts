// `npm run templates`: validates every template and rewrites docs/WHATSAPP_TEMPLATES.md, the sheet to submit in Meta WhatsApp Manager.
import { writeFileSync } from 'node:fs';
import { env, pilotLanguages } from '../config';
import { TEMPLATES } from '../templates';
import { renderSheet } from './templateSheet';

try {
  writeFileSync('docs/WHATSAPP_TEMPLATES.md', renderSheet(TEMPLATES, pilotLanguages(), env.WHATSAPP_TEMPLATE_PREFIX));
  console.log(`Wrote docs/WHATSAPP_TEMPLATES.md for: ${pilotLanguages().join(', ')}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
