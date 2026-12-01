import { PATIENT_LANGS } from '@rem/core';
import { Router } from 'express';
import { z } from 'zod';
import { auditRequest } from '../audit';
import { clinicSettingsView, offerableLanguages, setAfterHoursAlerts, updateClinicSettings, validOpdHours, validTimezone, WEEKDAYS } from '../clinicSettings';
import { deviceCount, pushEnabled } from '../push';
import { clean } from './clinic';
import { guard } from './guard';

/** The owner's clinic settings (onboarding and Settings) and notification choices. Away mode is P2b's route (plan.ts). */
export const settingsRouter = Router();

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const windowIn = z.object({ open: hhmm, close: hhmm });
const OpdIn = z.object(Object.fromEntries(WEEKDAYS.map((d) => [d, z.array(windowIn).max(3).optional()]))).strict();

const ClinicIn = z.object({
  name: clean(120).pipe(z.string().min(1)),
  // A clinic's number is often a landline, so this is a plain phone-number shape, not the mobile-only check patients get.
  phone: z.string().trim().regex(/^\+?[\d][\d\s-]{5,17}$/),
  address: clean(300).pipe(z.string().min(1)),
  city: clean(80).optional(),
  timezone: z.string().refine(validTimezone),
  languages: z.array(z.string()).min(1).max(PATIENT_LANGS.length),
  opdHours: OpdIn,
});

settingsRouter.get('/clinic', guard('clinic.read'), (req, res) => void res.json({ clinic: clinicSettingsView(req.ctx!.clinic) }));

settingsRouter.put('/clinic', guard('clinic.update'), async (req, res) => {
  const body = ClinicIn.safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request', fields: [...new Set(body.error.issues.map((i) => String(i.path[0])))] });
  const i = body.data;
  // OPD hours are required: the bot's honest "clinic is closed" line and the urgent escalation both depend on them.
  if (!validOpdHours(i.opdHours)) return void res.status(400).json({ error: 'invalid_request', fields: ['opdHours'] });
  // Only offered languages (rule 5: never a fallback language).
  const languages = offerableLanguages(i.languages);
  if (!languages.length || languages.length !== new Set(i.languages).size) return void res.status(400).json({ error: 'invalid_request', fields: ['languages'] });
  const clinic = await updateClinicSettings(req.ctx!, { ...i, languages });
  await auditRequest(req, 'clinic.update', { targetType: 'Clinic', targetId: clinic.id });
  res.json({ clinic: clinicSettingsView(clinic) });
});

settingsRouter.get('/me/notifications', guard('me.settings.update'), async (req, res) => {
  const ctx = req.ctx!;
  res.json({ afterHoursAlerts: ctx.user.afterHoursAlerts, push: { available: pushEnabled(), devices: await deviceCount(ctx) } });
});

settingsRouter.put('/me/notifications', guard('me.settings.update'), async (req, res) => {
  const body = z.object({ afterHoursAlerts: z.boolean() }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const user = await setAfterHoursAlerts(req.ctx!, body.data.afterHoursAlerts);
  await auditRequest(req, 'notifications.update', { metadata: { afterHoursAlerts: user.afterHoursAlerts } });
  res.json({ afterHoursAlerts: user.afterHoursAlerts });
});
