import { adviceLines, fill, planLine } from '@rem/core';
import { env } from './config';
import { safeEqual, sign } from './crypto';
import type { User, Visit } from './generated/client';
import { patientLanguage, patientName, visitItems } from './helpers';
import { readNotes } from './healthDetails';
import { db } from './db';
import { sendTo } from './outbox';
import { loadPatient, type PatientRec } from './people';
import { buildPrescriptionPdf, prescriptionFile } from './prescriptionPdf';
import { S } from './strings';

const DAY = 86_400_000;

/** A private link to one visit's prescription PDF: the visit id, an expiry and a signature. Nothing about the patient is in it. */
export function rxLinkToken(visitId: string, now = Date.now()): string {
  const exp = Math.floor((now + env.RX_LINK_DAYS * DAY) / 1000).toString(36);
  return `${visitId}.${exp}.${sign(`${visitId}.${exp}`)}`;
}

/** The visit id, if the token is genuine and not expired; otherwise null. */
export function readRxLinkToken(token: string, now = Date.now()): string | null {
  const [visitId, exp, sig] = token.split('.');
  if (!visitId || !exp || !sig || !/^[a-z0-9]+$/i.test(visitId)) return null;
  if (!safeEqual(sig, sign(`${visitId}.${exp}`))) return null;
  return parseInt(exp, 36) * 1000 > now ? visitId : null;
}

export const rxLink = (visitId: string) => `${env.APP_ORIGIN.replace(/\/$/, '')}/api/p/${rxLinkToken(visitId)}`;

/**
 * The prescription as one SMS in the patient's language: who and when, the issue, the medicines with when to take them, the accepted food and
 * advice lines, the follow-up, and the link to the PDF. Only what the doctor confirmed in the read-back (rule 2).
 */
export function rxSmsText(p: PatientRec, visit: Visit, d: User): string {
  const lang = patientLanguage(p);
  const s = S[lang].rx;
  const items = visitItems(visit);
  const notes = readNotes(visit.notesEnc);
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const date = visit.date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
  const issue = notes.filter((n) => n.group === 'problem' || n.group === 'complaints').map((n) => cap(n.text));
  const meds = items.filter((it) => it.type !== 'followup').map((it, i) => `${i + 1}. ${planLine(it, lang)}`);
  const visits = items.filter((it) => it.type === 'followup').map((it) => planLine(it, lang));
  const followUp = visits.length ? visits : notes.filter((n) => n.group === 'followUp').map((n) => cap(n.text));
  return [
    `${fill(s.caption, { doctor: d.name })} (${date})`,
    `${S[lang].pdf.patient}: ${patientName(p)}`,
    ...(issue.length ? [`${s.issue}: ${issue.join('; ')}`] : []),
    ...(meds.length ? [`${s.medicines}:`, ...meds] : []),
    ...adviceLines(notes, lang),
    ...(followUp.length ? [`${s.followUp}: ${followUp.join('; ')}`] : []),
    `${s.link}: ${rxLink(visit.id)}`,
  ].join('\n');
}

/** Queues the prescription SMS for a released visit, once (the idempotency key makes a repeated release a no-op). */
export async function sendRxSms(p: PatientRec, visit: Visit, d: User) {
  await sendTo(p, 'patient', { class: 'plan', text: rxSmsText(p, visit, d), attachment: env.TWILIO_CHANNEL === 'whatsapp' ? 'twilio_wa' : 'sms', idempotencyKey: `rx-sms:${visit.id}` });
}

/** Visits whose prescription the SMS link still opens: a cancelled (undone) or never-released plan has none. */
const OPENS = new Set(['active', 'stopped', 'superseded', 'completed']);

/** The PDF behind a prescription link, or null: a bad or expired token, an undone plan, an erased patient or a locked number open nothing. */
export async function prescriptionForLink(token: string): Promise<{ visitId: string; pdf: Buffer; filename: string } | null> {
  const visitId = readRxLinkToken(token);
  if (!visitId) return null;
  const visit = await db.visit.findUnique({ where: { id: visitId }, select: { clinicPatientId: true, status: true } });
  if (!visit || !OPENS.has(visit.status)) return null;
  const p = await loadPatient(visit.clinicPatientId);
  if (!p || p.profile.contact.erasedAt || p.numberLockedAt) return null;
  const pdf = await buildPrescriptionPdf(p.id, visitId);
  return pdf ? { visitId, pdf, filename: prescriptionFile(patientLanguage(p)) } : null;
}
