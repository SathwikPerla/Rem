import { Router } from 'express';
import { z } from 'zod';
import { teachableWord } from '../src/engine-guards';
import { itemStatus, syncItem } from '../src/lib/item';
import { encrypt, decrypt, lookupHash, maskPhone, normalizePhone } from './crypto';
import { db } from './db';
import { requireDoctor } from './auth';
import { doctorView, flagText, isLang, itemsOf, partnerLanguage, patientPhone, patientView } from './helpers';
import { sendConsentRequest, sendPlan } from './plan';
import type { Item } from '../src/types';

export const api = Router();
api.use(requireDoctor);

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const clean = (max: number) => z.string().trim().max(max).transform((s) => s.replace(/[\u0000-\u001f\u007f]/g, ' '));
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
  confidence: z.number().min(0).max(1).default(1),
});

const VisitIn = z.object({
  patient: z.object({
    name: clean(80).pipe(z.string().min(1)),
    phone: z.string().max(20),
    language: z.string().refine(isLang),
    companion: z.object({ name: clean(80).pipe(z.string().min(1)), phone: z.string().max(20), language: z.string().refine(isLang).optional() }).optional(),
  }),
  items: z.array(ItemIn).min(1).max(30),
  transcript: z.string().max(20000).default(''),
  confirmName: z.boolean().optional(),
});

const firstWord = (s: string) => s.trim().toLowerCase().split(/\s+/)[0];

/** Rules 2 and 3 are enforced here as well: the server rebuilds every card and refuses unless all are green. */
api.post('/visits', async (req, res) => {
  const parsed = VisitIn.safeParse(req.body);
  if (!parsed.success) return void res.status(400).json({ error: 'invalid_request', details: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) });
  const { patient: pin, items: raw, transcript, confirmName } = parsed.data;
  const doctor = req.doctor!;
  const phone = normalizePhone(pin.phone);
  if (!phone) return void res.status(400).json({ error: 'invalid_phone' });
  const cphone = pin.companion ? normalizePhone(pin.companion.phone) : null;
  if (pin.companion && !cphone) return void res.status(400).json({ error: 'invalid_partner_phone' });

  const items: Item[] = raw.map((i) => syncItem({ ...(i as unknown as Item), times: [], food: 'any', flags: [] }));
  const bad = items.filter((i) => itemStatus(i) !== 'green');
  if (bad.length) return void res.status(422).json({ error: 'cards_not_clear', items: bad.map((i) => ({ id: i.id, name: i.name, flags: i.flags })) });

  const ph = lookupHash(phone);
  let patient = await db.patient.findUnique({ where: { phoneHash: ph } });
  if (patient && firstWord(patient.name) !== firstWord(pin.name) && !confirmName) {
    return void res.status(409).json({ error: 'name_mismatch', needsConfirm: true, existingName: patient.name });
  }
  const comp = pin.companion && cphone
    ? { companionOn: true, companionName: pin.companion.name, companionPhoneHash: lookupHash(cphone), companionPhoneEnc: encrypt(cphone), companionLanguage: pin.companion.language ?? null }
    : { companionOn: false };
  if (patient) patient = await db.patient.update({ where: { id: patient.id }, data: { language: pin.language, ...comp } });
  else patient = await db.patient.create({ data: { name: pin.name, phoneHash: ph, phoneEnc: encrypt(phone), language: pin.language, ...comp } });

  const visit = await db.visit.create({ data: { patientId: patient.id, doctorId: doctor.id, transcriptEnc: encrypt(transcript), items: items as unknown as object } });

  if (patient.consent === 'given') {
    await db.sharingGrant.upsert({ where: { patientId_doctorId: { patientId: patient.id, doctorId: doctor.id } }, create: { patientId: patient.id, doctorId: doctor.id }, update: {} });
    await sendPlan(patient, visit, doctor);
    return void res.status(201).json({ visitId: visit.id, patientId: patient.id, consent: 'given', planSent: true });
  }
  if (patient.consent === 'pending') {
    const held = await db.visit.count({ where: { patientId: patient.id, planSent: false } });
    if (held === 1) await sendConsentRequest(patient, doctor);
    return void res.status(201).json({ visitId: visit.id, patientId: patient.id, consent: 'pending', planSent: false });
  }
  res.status(201).json({ visitId: visit.id, patientId: patient.id, consent: 'declined', planSent: false });
});

// ---------- profile ----------

api.get('/me', (req, res) => void res.json({ doctor: doctorView(req.doctor!) }));

api.patch('/me', async (req, res) => {
  const body = z.object({
    name: clean(80).pipe(z.string().min(1)).optional(),
    clinic: clean(120).optional(),
    languageProfile: z.enum(['en-IN', 'hi-IN', 'te-IN', 'ta-IN', 'kn-IN', 'en-GB', 'en-US']).optional(),
    personalDictionary: z.array(z.object({ heard: clean(60), correct: clean(60) })).max(500).optional(),
  }).safeParse(req.body);
  if (!body.success) return void res.status(400).json({ error: 'invalid_request' });
  const d = body.data;
  if (d.personalDictionary?.some((e) => !teachableWord(e.heard) || /\d/.test(e.correct))) return void res.status(400).json({ error: 'invalid_dictionary_entry' });
  const doc = await db.doctor.update({ where: { id: req.doctor!.id }, data: { ...d, personalDictionary: d.personalDictionary as object | undefined } });
  res.json({ doctor: doctorView(doc) });
});

// ---------- patients, history, dashboard ----------

async function ownPatient(doctorId: string, id: string) {
  return db.patient.findFirst({ where: { id, visits: { some: { doctorId } } } });
}
const hasGrant = async (doctorId: string, patientId: string) => !!(await db.sharingGrant.findUnique({ where: { patientId_doctorId: { patientId, doctorId } } }));

function adherenceOf(events: { status: string; tracked: boolean; scheduledTime: Date }[], at = new Date()) {
  const due = events.filter((e) => e.tracked && e.scheduledTime <= at);
  return { taken: due.filter((e) => e.status === 'taken').length, missed: due.filter((e) => e.status === 'missed').length, scheduled: due.length };
}

api.get('/patients', async (req, res) => {
  const doctorId = req.doctor!.id;
  const patients = await db.patient.findMany({ where: { visits: { some: { doctorId } } }, include: { visits: { where: { doctorId }, include: { doseEvents: true }, orderBy: { date: 'desc' } } }, orderBy: { createdAt: 'desc' } });
  res.json({
    patients: patients.map((p) => ({
      id: p.id, name: p.name, phone: maskPhone(patientPhone(p)), language: p.language, consent: p.consent,
      lastVisit: p.visits[0]?.date ?? null,
      adherence: adherenceOf(p.visits.flatMap((v) => v.doseEvents)),
    })),
  });
});

/** Rule 4: history is visible only if the patient has agreed to share it with this doctor. */
api.get('/patients/:id/history', async (req, res) => {
  const doctorId = req.doctor!.id;
  const p = await ownPatient(doctorId, req.params.id);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  if (!(await hasGrant(doctorId, p.id))) return void res.status(403).json({ error: 'not_shared', consent: p.consent });
  const visits = await db.visit.findMany({ where: { patientId: p.id }, orderBy: { date: 'desc' }, include: { doctor: true, doseEvents: true } });
  res.json({
    patient: patientView(p),
    visits: visits.map((v) => ({ id: v.id, date: v.date, doctor: v.doctor.name, items: itemsOf(v.items), adherence: adherenceOf(v.doseEvents) })),
  });
});

api.get('/patients/:id/messages', async (req, res) => {
  const doctorId = req.doctor!.id;
  const p = await ownPatient(doctorId, req.params.id);
  if (!p) return void res.status(404).json({ error: 'not_found' });
  const grant = await hasGrant(doctorId, p.id);
  const msgs = await db.message.findMany({ where: { patientId: p.id }, orderBy: { sentAt: 'asc' }, take: 200 });
  res.json({
    patient: patientView(p),
    messages: msgs.map((m) => ({
      id: m.id, to: m.to, direction: m.direction, language: m.language, audio: m.audio, buttons: m.buttons, buttonActions: m.buttonActions,
      doseEventId: m.doseEventId, status: m.status, sentAt: m.sentAt,
      text: m.textEncrypted ? (grant ? decrypt(m.text) : '[hidden: the patient has not shared their history with you]') : m.text,
    })),
  });
});

api.get('/dashboard', async (req, res) => {
  const doctorId = req.doctor!.id;
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const [missed, flags, patients] = await Promise.all([
    db.doseEvent.findMany({ where: { status: 'missed', scheduledTime: { gte: startOfDay }, visit: { doctorId } }, include: { patient: true, visit: true }, orderBy: { scheduledTime: 'desc' }, take: 100 }),
    db.flag.findMany({ where: { doctorId, resolved: false }, include: { patient: true }, orderBy: { at: 'desc' }, take: 100 }),
    db.patient.findMany({ where: { visits: { some: { doctorId } } }, include: { visits: { where: { doctorId }, include: { doseEvents: true } } } }),
  ]);
  res.json({
    missedToday: missed.map((e) => ({ id: e.id, patient: e.patient.name, patientId: e.patientId, time: e.scheduledTime, medicine: itemsOf(e.visit.items).find((i) => i.id === e.itemId)?.name ?? '' })),
    flags: flags.map((f) => ({ id: f.id, kind: f.kind, patient: f.patient.name, patientId: f.patientId, text: flagText(f), at: f.at })),
    patients: patients.map((p) => ({ id: p.id, name: p.name, consent: p.consent, adherence: adherenceOf(p.visits.flatMap((v) => v.doseEvents)), partner: p.companionOn ? { name: p.companionName, language: partnerLanguage(p) } : null })),
  });
});

api.post('/flags/:id/resolve', async (req, res) => {
  const r = await db.flag.updateMany({ where: { id: req.params.id, doctorId: req.doctor!.id }, data: { resolved: true } });
  if (!r.count) return void res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});
