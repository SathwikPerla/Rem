import { itemStatus, syncItem, type Item, isExtraLang } from '@rem/core';
import { z } from 'zod';
import { auditRequest } from '../audit';
import { decrypt, encrypt, waNumber } from '../crypto';
import { encryptItems } from '../helpers';
import { hasOptIn, recordDoctorOptIn } from '../connect';
import { noteIfForeign } from '../access';
import { cancelVisit, undoUntil } from '../planning';
import { findReplaced, linkKey, recordLinks, replacesView } from '../supersede';
import { loadPatient, patientInclude } from '../people';
import { planShareText } from '../plan';
import { extraShareText } from '../share/extraShare';
import { TranslateError } from '../share/sarvam';
import { lookupPatient, upsertPatient } from '../patients';
import { repo } from '../tenant';
import { clean } from './clinic';
import { Router } from 'express';
import { guard } from './guard';
import { PatientIn } from './patients';
import { DetailsIn, NotesIn, detailsToStore, notesToStore } from '../healthDetails';

export const visitsRouter = Router();

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const ItemIn = z.object({
  id: z.string().min(1).max(64),
  type: z.enum(['medicine', 'routine', 'followup']),
  name: clean(80).pipe(z.string().min(1)),
  brand: clean(40).optional(),
  heardAs: clean(80).optional(),
  dose: z.number().min(0).max(100000).optional(),
  unit: clean(12).optional(),
  schedule: z.array(z.object({ time: hhmm, slot: z.enum(['morning', 'afternoon', 'evening', 'night', 'bedtime', 'custom']), food: z.enum(['before', 'after', 'any']), qty: z.number().min(0).max(20).optional() })).max(8),
  durationValue: z.number().min(0).max(3650).optional(),
  durationUnit: z.enum(['day', 'week', 'month']).optional(),
  freq: z.number().int().min(1).max(8).optional(),
  notes: clean(200).optional(),
  uncertain: z.array(z.string().max(24)).max(8).default([]),
  nameState: z.enum(['ok', 'unknown', 'ambiguous']).default('ok'),
  candidates: z.array(z.string().max(60)).max(4).default([]),
  typed: z.boolean().optional(),
  unsupported: clean(60).optional(),
  repeat: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('weekly'), days: z.array(z.number().int().min(0).max(6)).max(7) }),
    z.object({ kind: z.literal('alternate') }),
    z.object({ kind: z.literal('every_hours'), hours: z.number().int().min(2).max(24) }),
  ]).optional(),
  listedOnly: z.enum(['as_needed', 'taper']).optional(),
  confidence: z.number().min(0).max(1).default(1),
});

const VisitIn = z.object({
  patient: PatientIn,
  items: z.array(ItemIn).min(1).max(30),
  /** In listening mode this is the whole consultation. */
  transcript: z.string().max(60000).default(''),
  details: DetailsIn.optional(),
  detailsLoaded: z.boolean().optional(),
  notes: NotesIn.optional(),
  /** The read-back text the doctor confirmed (stored encrypted with the plan). */
  readback: z.string().max(20000).optional(),
  confirmName: z.boolean().optional(),
  /** "Patient agreed to get WhatsApp messages": the doctor's recorded opt-in, needed before the first message (PRODUCT_PLAN decision 6). */
  optIn: z.boolean().optional(),
  /** The "Replaces: ..." lines the doctor saw (their `key`s). Needed when the plan replaces something; the server refuses a confirm that does not match. */
  replacesSeen: z.array(z.string().max(200)).max(60).optional(),
});

/** Rules 2 and 3 are enforced here as well: the server rebuilds every card and refuses unless all are green. */
function cleanItems(raw: z.infer<typeof ItemIn>[]) {
  const items: Item[] = raw.map((i) => syncItem({ ...(i as unknown as Item), times: [], food: 'any', flags: [] }));
  return { items, bad: items.filter((i) => itemStatus(i) !== 'green') };
}

/**
 * Before confirming (F14, rule 2): which of this clinic's current medicines the new plan replaces ("Replaces: Amlodipine 5 mg from 12 Oct").
 * Nothing is written. The same list is checked again by POST /visits.
 */
visitsRouter.post('/visits/preview', guard('visit.create'), async (req, res) => {
  const parsed = z.object({ patient: z.object({ name: z.string().max(80), phone: z.string().max(20) }), items: z.array(ItemIn).min(1).max(30) }).safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: 'invalid_request' });
  const ctx = req.ctx!;
  const known = await lookupPatient(ctx, parsed.data.patient);
  const { items } = cleanItems(parsed.data.items);
  const links = known ? await findReplaced(known.id, items) : [];
  res.json({ replaces: replacesView(links, known?.timezone ?? ctx.clinic.timezone) });
});

visitsRouter.post('/visits', guard('visit.create'), async (req, res) => {
  const parsed = VisitIn.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: 'invalid_request', details: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) });
  const { patient: pin, items: raw, transcript, readback, confirmName, optIn, replacesSeen, details, detailsLoaded, notes } = parsed.data;
  const ctx = req.ctx!;

  const { items, bad } = cleanItems(raw);
  if (bad.length) return void res.status(422).json({ error: 'cards_not_clear', items: bad.map((i) => ({ id: i.id, name: i.name, flags: i.flags })) });

  // The doctor must have seen what this plan replaces before confirming (rule 2).
  const existing = await lookupPatient(ctx, pin);
  const links = existing ? await findReplaced(existing.id, items) : [];
  const want = links.map(linkKey).sort().join('|');
  if (links.length && (replacesSeen ?? []).slice().sort().join('|') !== want) return void res.status(409).json({ error: 'replaces_unconfirmed', replaces: replacesView(links, existing!.timezone) });

  const found = await upsertPatient(ctx, { ...pin, confirmName });
  if (!found.ok) {
    if (found.error === 'name_mismatch') return void res.status(409).json({ error: 'name_mismatch', needsConfirm: true, existingName: found.existingName });
    return void res.status(found.error === 'too_many_profiles' || found.error === 'number_locked' ? 409 : 400).json({ error: found.error });
  }
  if (found.created) await auditRequest(req, 'patient.create', { targetType: 'ClinicPatient', targetId: found.patient.id });
  let patient = found.patient;

  // Held on the server for the undo window: nothing goes to the patient (or the partner) before planning.releaseDuePlans runs.
  const visit = await repo(ctx).visit.create({
    data: {
      clinicId: ctx.clinic.id, clinicPatientId: patient.id, doctorUserId: ctx.user.id, transcriptEnc: encrypt(transcript), notesEnc: notesToStore(notes ?? []), itemsEnc: encryptItems(items), readbackTextEnc: readback ? encrypt(readback) : null,
      status: 'pending_send', undoUntil: undoUntil(),
    },
  });
  await recordLinks(ctx.clinic.id, visit.id, links);
  if (details) await repo(ctx).clinicPatient.update({ where: { id: patient.id }, data: { detailsEnc: detailsToStore(patient.detailsEnc, details, !!detailsLoaded) } });
  await auditRequest(req, 'visit.confirm', { targetType: 'Visit', targetId: visit.id, metadata: { items: items.length, replaces: links.length } });

  if (optIn && !hasOptIn(patient)) {
    await recordDoctorOptIn(ctx, patient); // records who and when; the consent request itself goes out when the plan is released
    patient = (await repo(ctx).clinicPatient.findFirst({ where: { id: patient.id }, include: patientInclude }))!;
  }
  const waiting = patient.messagingConsent === 'pending' && !hasOptIn(patient);
  res.status(201).json({
    visitId: visit.id, patientId: patient.id, consent: patient.messagingConsent, planSent: false, held: true, undoUntil: visit.undoUntil,
    replaces: replacesView(links, patient.timezone), ...(waiting ? { optIn: 'missing' } : {}),
  });
});

/**
 * "Send on WhatsApp": the patient's number and the confirmed plan text, for the doctor to send from their own WhatsApp (click to chat).
 * The doctor has confirmed the read-back (rule 2) and presses send in WhatsApp themselves, so it does not wait out the undo window, which
 * holds back only what Rem sends. Otherwise the gates of an automatic send: not cancelled, a recorded opt-in, never to a number that said no.
 */
visitsRouter.get('/visits/:id/share', guard('visit.create'), async (req, res) => {
  const id = req.params.id as string;
  const visit = await repo(req.ctx!).visit.findFirst({ where: { id }, include: { doctor: true } });
  if (!visit) {
    await noteIfForeign(req, 'visit', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  if (visit.status !== 'active' && visit.status !== 'pending_send') return void res.status(409).json({ error: 'not_current' });
  const p = await loadPatient(visit.clinicPatientId);
  const contact = p?.profile.contact;
  if (!p || !contact?.phoneEnc || contact.erasedAt || p.deceasedAt) return void res.status(409).json({ error: 'no_phone' });
  if (contact.optedOutAt || p.numberLockedAt || p.messagingConsent === 'declined' || p.messagingConsent === 'withdrawn') return void res.status(409).json({ error: 'patient_said_no' });
  if (p.messagingConsent !== 'given' && !hasOptIn(p)) return void res.status(409).json({ error: 'no_consent' });
  const language = p.profile.language;
  let text: string;
  try {
    text = isExtraLang(language) ? await extraShareText(p, visit, visit.doctor, language) : planShareText(p, visit, visit.doctor);
  } catch (e) {
    if (!(e instanceof TranslateError)) throw e;
    // Nothing is sent half translated: the doctor is told which line stopped it.
    return void res.status(502).json({ error: e.reason === 'unsafe' ? 'translation_unsafe' : 'translation_unavailable', line: e.line });
  }
  await auditRequest(req, 'visit.share_link', { targetType: 'Visit', targetId: id });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ phone: waNumber(decrypt(contact.phoneEnc)), text, ...(isExtraLang(language) ? { translated: true } : {}) });
});

/**
 * The same doctor's tick as on the read-back ("Patient agreed to get WhatsApp messages"), for a prescription already confirmed without it.
 * Records who and when. Never overrides a patient who said no, stopped, or reported a wrong number.
 */
visitsRouter.post('/visits/:id/opt-in', guard('patient.connect'), async (req, res) => {
  const id = req.params.id as string;
  const visit = await repo(req.ctx!).visit.findFirst({ where: { id } });
  if (!visit) {
    await noteIfForeign(req, 'visit', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  const p = await loadPatient(visit.clinicPatientId);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  if (p.profile.contact?.optedOutAt || p.numberLockedAt || p.messagingConsent === 'declined' || p.messagingConsent === 'withdrawn') return void res.status(409).json({ error: 'patient_said_no' });
  if (!hasOptIn(p)) await recordDoctorOptIn(req.ctx!, p);
  res.json({ ok: true });
});

/** Undo: works inside the 10-second window, refused after it. Nothing is sent for a cancelled plan. */
visitsRouter.post('/visits/:id/cancel', guard('visit.cancel'), async (req, res) => {
  const id = req.params.id as string;
  const r = await cancelVisit(req.ctx!.clinic.id, id);
  if (r === 'not_found') {
    await noteIfForeign(req, 'visit', id);
    return void res.status(404).json({ error: 'not_found' });
  }
  if (r === 'too_late') return void res.status(409).json({ error: 'too_late' });
  await auditRequest(req, 'visit.cancel', { targetType: 'Visit', targetId: id });
  res.json({ ok: true });
});
