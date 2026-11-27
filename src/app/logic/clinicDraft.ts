import { opdProblem } from './opd';
import type { ClinicDraft, Errors } from '../screens/clinicFields';

/** Checks a clinic form before it is sent. The server checks the same things again. */
export function clinicErrors(d: ClinicDraft): Errors {
  const e: Errors = {};
  if (!d.name.trim()) e.name = 'Enter the clinic name.';
  if (!/^\+?\d[\d\s-]{5,17}$/.test(d.phone.trim())) e.phone = 'Enter the clinic phone number.';
  if (!d.address.trim()) e.address = 'Enter the clinic address.';
  if (!d.languages.length) e.languages = 'Choose at least one language.';
  const hours = opdProblem(d.opdHours);
  if (hours) e.opdHours = hours;
  return e;
}
